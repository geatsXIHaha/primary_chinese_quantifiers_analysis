"""Register the six textbook documents (Standard 1-6) as metadata only, before their PDFs exist.
legacy_doc_id 1-6 lets import_legacy_unit_ranges.py link page ranges to them.
Attach each PDF later in the web UI: 资料 → 为已登记资料附加／重新附加本机 PDF.
Re-running is safe: existing rows (same source_type + legacy_doc_id) are updated, not duplicated.
"""
from __future__ import annotations
import os
from pathlib import Path
from dotenv import load_dotenv
from supabase import create_client

ROOT = Path(__file__).resolve().parents[1]
for _key in ("SUPABASE_URL", "SUPABASE_SECRET_KEY"):
    os.environ.pop(_key, None)
load_dotenv(ROOT / "backend" / ".env", override=True)

GRADES = ["一年级", "二年级", "三年级", "四年级", "五年级", "六年级"]


def main():
    url = os.getenv("SUPABASE_URL", "").strip(); key = os.getenv("SUPABASE_SECRET_KEY", "").strip()
    if not url or not key: raise SystemExit("请先填写 backend/.env 的 Supabase URL 与 secret key。")
    sb = create_client(url, key)
    known = {r["grade"] for r in sb.table("curriculum_points").select("grade").execute().data or []}
    unknown = known - set(GRADES)
    if unknown: print(f"注意：curriculum_points 里有不在 {GRADES} 中的年级写法：{sorted(unknown)}")
    for legacy_id, grade in enumerate(GRADES, start=1):
        payload = {"source_type": "textbook", "grade": grade, "title": f"{grade}华文课本",
                   "edition": "KSSR（增订版）", "legacy_doc_id": str(legacy_id)}
        existing = sb.table("documents").select("id").eq("source_type", "textbook").eq(
            "legacy_doc_id", str(legacy_id)).execute().data or []
        if existing:
            sb.table("documents").update(payload).eq("id", existing[0]["id"]).execute()
            print(f"已更新：{grade}（旧ID {legacy_id}）")
        else:
            sb.table("documents").insert({**payload, "original_filename": "", "local_pdf_present": False,
                                          "status": "metadata_only"}).execute()
            print(f"已登记：{grade}（旧ID {legacy_id}）")


if __name__ == "__main__":
    main()
