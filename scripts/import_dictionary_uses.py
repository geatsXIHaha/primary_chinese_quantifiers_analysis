"""Import the v7 dictionary_uses export (per-sense AI analysis) into public.dictionary_uses.
Input: either the SQL-client export ([{"header": [...], "rows": [[...], ...]}]) or a plain list of
row objects ([{"use_id": ..., "entry_id": ..., ...}]).
v7 entry_ids do not exist in this database, so each old entry is linked to a dictionary_entries
row by matching its evidence quotes against raw_annotation. With --classifier, every row is
linked to that quantifier's dictionary entry instead. Re-running is safe: rows upsert on
legacy_use_id, so use_id must not repeat an ID from another file (e.g. use "串-1", not "28").
Apply supabase/migrations/003_dictionary_uses.sql first.
"""
from __future__ import annotations
import argparse, json, os, re
from collections import Counter, defaultdict
from pathlib import Path
from dotenv import load_dotenv
from supabase import create_client

ROOT = Path(__file__).resolve().parents[1]
for _key in ("SUPABASE_URL", "SUPABASE_SECRET_KEY"):
    os.environ.pop(_key, None)
load_dotenv(ROOT / "backend" / ".env", override=True)

FIELDS = ["use_key", "sense_label", "usage_type", "definition_summary", "grammar_pattern",
          "selectional_constraints", "included_in_core", "evidence_quote", "uncertainty_note",
          "review_status", "reviewer_note"]

# Compare text only: whitespace, punctuation and circled sense numbers differ between OCR copies.
def norm(text: str) -> str: return re.sub(r"[\W_]", "", text or "")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("json_file", help="Exported dictionary_uses JSON")
    ap.add_argument("--classifier", help="Link every row to this quantifier's dictionary entry, e.g. 串")
    args = ap.parse_args()
    url = os.getenv("SUPABASE_URL", "").strip(); key = os.getenv("SUPABASE_SECRET_KEY", "").strip()
    if not url or not key: raise SystemExit("请先填写 backend/.env 的 Supabase URL 与 secret key。")
    path = Path(args.json_file).expanduser().resolve()
    if not path.exists(): raise SystemExit(f"找不到 JSON：{path}")
    data = json.loads(path.read_text(encoding="utf-8"))
    if data and isinstance(data[0], dict) and "header" in data[0]:
        rows = [dict(zip(data[0]["header"], r)) for r in data[0]["rows"]]
    else:
        rows = data

    sb = create_client(url, key)
    quantifiers = {q["id"]: q["classifier"] for q in sb.table("curriculum_quantifiers").select("id,classifier").execute().data or []}
    entries = sb.table("dictionary_entries").select("id,quantifier_id,raw_annotation").execute().data or []
    raw_by_entry = {e["id"]: norm(e["raw_annotation"]) for e in entries}
    if args.classifier:
        target = [e["id"] for e in entries if quantifiers.get(e["quantifier_id"]) == args.classifier]
        if len(target) != 1: raise SystemExit(f"“{args.classifier}”在 dictionary_entries 中有 {len(target)} 条注释，需要正好 1 条。")

    by_legacy = defaultdict(list)
    for r in rows: by_legacy[r["entry_id"]].append(r)
    payload, linked, skipped = [], {}, []
    for legacy_entry, uses in by_legacy.items():
        if args.classifier:
            entry_id = linked[legacy_entry] = target[0]
            payload += [{"dictionary_entry_id": entry_id, "legacy_use_id": str(u["use_id"]),
                         "legacy_entry_id": str(legacy_entry), **{f: u.get(f) or "" for f in FIELDS}} for u in uses]
            continue
        votes, probed = Counter(), 0
        for u in uses:
            probe = norm(u["evidence_quote"])[:20]
            if len(probe) < 6: continue
            probed += 1
            votes.update(eid for eid, raw in raw_by_entry.items() if probe in raw)
        # Some senses are worded identically across quantifiers (e.g. 窝① and 颗❹),
        # so at least half of an entry's senses must be found in the same annotation.
        if not votes or votes.most_common(1)[0][1] * 2 < probed:
            skipped.append(legacy_entry); continue
        entry_id = votes.most_common(1)[0][0]
        linked[legacy_entry] = entry_id
        for u in uses:
            payload.append({"dictionary_entry_id": entry_id, "legacy_use_id": str(u["use_id"]),
                            "legacy_entry_id": str(legacy_entry), **{f: u.get(f) or "" for f in FIELDS}})

    for i in range(0, len(payload), 200):
        sb.table("dictionary_uses").upsert(payload[i:i + 200], on_conflict="legacy_use_id").execute()

    entry_q = {e["id"]: quantifiers.get(e["quantifier_id"], "?") for e in entries}
    print(f"导入完成：{len(payload)} 条义项，对应 {len(linked)} 个词典条目："
          + "、".join(sorted(entry_q[e] for e in linked.values())))
    missing = sorted(set(entry_q.values()) - {entry_q[e] for e in linked.values()})
    if missing and not args.classifier: print(f"Supabase 中这些量词在 JSON 里没有义项：{'、'.join(missing)}")
    if skipped: print(f"跳过 {len(skipped)} 个旧条目（不在28个教材量词的词典注释中），共 {sum(len(by_legacy[s]) for s in skipped)} 条义项。")


if __name__ == "__main__":
    main()
