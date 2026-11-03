"""Import the three researcher-maintained seed workbooks into Supabase.
Expected files in seeds/: curriculum_quantifiers_seed.xlsx,
curriculum_points_seed.xlsx and dictionary_notes_28_seed.xlsx.
CSV files with the same base name are accepted as a fallback.
"""
from __future__ import annotations
import csv, os
from pathlib import Path
from dotenv import load_dotenv
from openpyxl import load_workbook
from supabase import create_client

ROOT = Path(__file__).resolve().parents[1]
BACKEND_ENV = ROOT / "backend" / ".env"
for _key in ("SUPABASE_URL", "SUPABASE_SECRET_KEY", "KIMI_API_KEY", "KIMI_URL", "KIMI_MODEL"):
    os.environ.pop(_key, None)
load_dotenv(BACKEND_ENV, override=True)
url = os.getenv("SUPABASE_URL", "").strip()
key = os.getenv("SUPABASE_SECRET_KEY", "").strip()
if not url or not key:
    raise SystemExit(f"请先复制 backend/.env.example 为 backend/.env，并填写 Supabase URL 与 secret key：{BACKEND_ENV}")
sb = create_client(url, key)


selected_seed_files: dict[str, Path] = {}


def read_rows(base: str) -> list[dict[str, str]]:
    """Read a non-empty XLSX first; if it is only the blank template header,
    fall back to the same-name CSV so a user can choose either format.
    """
    xlsx = ROOT / "seeds" / f"{base}.xlsx"
    csv_path = ROOT / "seeds" / f"{base}.csv"
    candidates = [p for p in (xlsx, csv_path) if p.exists()]
    if not candidates:
        raise SystemExit(f"找不到 seeds/{base}.xlsx 或 seeds/{base}.csv。请把你修改后的 Excel 放到 seeds 文件夹，并使用该文件名。")

    for path in candidates:
        output: list[dict[str, str]] = []
        if path.suffix.lower() == ".csv":
            with path.open("r", encoding="utf-8-sig", newline="") as f:
                output = [
                    {str(k or "").strip(): str(v or "").strip() for k, v in row.items()}
                    for row in csv.DictReader(f)
                    if any(str(v or "").strip() for v in row.values())
                ]
        else:
            wb = load_workbook(path, read_only=True, data_only=True)
            ws = wb.active
            values = list(ws.iter_rows(values_only=True))
            wb.close()
            if values:
                headers = [str(x or "").strip() for x in values[0]]
                for values_row in values[1:]:
                    if not any(x is not None and str(x).strip() for x in values_row):
                        continue
                    output.append({
                        headers[i]: str(values_row[i] if i < len(values_row) and values_row[i] is not None else "").strip()
                        for i in range(len(headers)) if headers[i]
                    })
        if output:
            selected_seed_files[base] = path
            return output

    # All found files were blank templates. Return empty rows so the main
    # validation can report a clear missing-seed message.
    selected_seed_files[base] = candidates[0]
    return []


def value(row: dict[str, str], *names: str) -> str:
    lookup = {k.strip().lower().replace("_", "").replace(" ", ""): v for k, v in row.items()}
    for name in names:
        k = name.lower().replace("_", "").replace(" ", "")
        if k in lookup: return lookup[k].strip()
    return ""

# Load the grade/unit mappings first; they are the authoritative source of the 28 target forms.
point_rows = read_rows("curriculum_points_seed")
quantifier_rows = read_rows("curriculum_quantifiers_seed")
dictionary_rows = read_rows("dictionary_notes_28_seed")

terms: set[str] = set()
for row in quantifier_rows:
    term = value(row, "量词", "classifier", "quantifier")
    if term: terms.add(term)
for row in point_rows:
    term = value(row, "量词", "classifier", "quantifier")
    if term: terms.add(term)
if not terms:
    raise SystemExit("种子文件没有读取到任何量词。请检查表头是否有‘量词’列。")
if len(terms) != 28:
    raise SystemExit(f"当前种子文件读到 {len(terms)} 个不同量词；本研究目前预期为28个。请检查三个 Excel 是否为最新版本，再重新运行。")

qmap: dict[str, str] = {}
# Keep only the 28 forms in the current researcher-maintained seed active.
# Old spellings (for example an earlier typo) remain in the database for audit,
# but no longer participate in candidate extraction or public 28-word charts.
existing_terms = sb.table("curriculum_quantifiers").select("id,classifier").execute().data or []
for existing in existing_terms:
    if existing["classifier"] not in terms and existing.get("is_active", True):
        sb.table("curriculum_quantifiers").update({"is_active": False}).eq("id", existing["id"]).execute()

for term in sorted(terms):
    sb.table("curriculum_quantifiers").upsert({"classifier": term, "is_active": True}, on_conflict="classifier").execute()
    found = sb.table("curriculum_quantifiers").select("id").eq("classifier", term).single().execute().data
    qmap[term] = found["id"]

mapping_count = 0
for row in point_rows:
    term = value(row, "量词", "classifier", "quantifier")
    grade = value(row, "年级", "年纪", "grade")
    unit = value(row, "单元", "unit", "unit_name")
    if not (term in qmap and grade and unit): continue
    sb.table("curriculum_points").upsert({
        "quantifier_id": qmap[term], "grade": grade, "unit_name": unit,
        "source_file": selected_seed_files["curriculum_points_seed"].name,
    }, on_conflict="quantifier_id,grade,unit_name").execute()
    mapping_count += 1

notes_count = 0
missing_notes: list[str] = []
for idx, row in enumerate(dictionary_rows, start=2):
    term = value(row, "量词", "classifier", "quantifier")
    raw = value(row, "注释原文", "词典注释", "原文注释", "annotation", "raw_annotation")
    page = value(row, "词典页码", "页码", "page", "page_number")
    edition = value(row, "词典版次", "版次", "edition") or "待核实版次"
    if not term or term not in qmap: continue
    if not raw:
        missing_notes.append(term); continue
    payload = {
        "quantifier_id": qmap[term],
        "dictionary_title": "《汉语量词大词典》",
        "edition": edition,
        "page_number": page,
        "raw_annotation": raw,
        "review_note": "由研究者提供的种子 Excel 导入；请核对《汉语量词大词典》原页、版次和页码后再批准。导入不会自动审核。",
        "summary_reviewed": False,
    }
    # If the researcher corrected the edition or annotation on a later seed import,
    # update the pending same-page draft rather than leaving a stale duplicate that
    # would block the all-pages dictionary review. Never replace an approved entry.
    existing = sb.table("dictionary_entries").select("id,summary_reviewed").eq(
        "quantifier_id", qmap[term]
    ).eq("dictionary_title", "《汉语量词大词典》").eq("page_number", page).limit(10).execute().data or []
    pending = next((item for item in existing if not item.get("summary_reviewed")), None)
    if pending:
        sb.table("dictionary_entries").update(payload).eq("id", pending["id"]).execute()
    elif existing:
        # Approved data is immutable through the seed importer; edit it in the review UI.
        continue
    else:
        sb.table("dictionary_entries").insert(payload).execute()
    notes_count += 1

print(f"完成：{len(qmap)} 个不同量词；{mapping_count} 条年级—单元对应；{notes_count} 条词典注释草稿。")
print("提醒：词典原文尚未自动审核，必须在网页‘词典资料审核’核对原书后批准。")
if missing_notes: print("没有注释、待补资料：" + "、".join(sorted(set(missing_notes))))
