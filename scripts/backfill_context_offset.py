"""Fill occurrence_candidates.context_offset for candidates read before that column existed.
Recomputes each occurrence's position from the saved page blocks (ocr_pages.layout_json), so the
LLM and the review page know which of several identical characters in a sentence is meant.
Apply supabase/migrations/004_context_offset.sql first. Safe to re-run.
"""
from __future__ import annotations
import os, sys
from pathlib import Path
from dotenv import load_dotenv
from supabase import create_client

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
for _key in ("SUPABASE_URL", "SUPABASE_SECRET_KEY"):
    os.environ.pop(_key, None)
load_dotenv(ROOT / "backend" / ".env", override=True)
from ocr.candidate_extractor import block_text, sentence_with_offset  # noqa: E402


def main():
    sb = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"])
    rows = []
    while True:
        page = sb.table("occurrence_candidates").select(
            "id,classifier,raw_context,char_offset,block_id,ocr_page_id,context_offset"
        ).is_("context_offset", "null").order("id").range(len(rows), len(rows) + 999).execute().data or []
        rows += page
        if len(page) < 1000:
            break
    blocks_by_page: dict[str, dict[str, str]] = {}
    updates, unresolved = [], 0
    for row in rows:
        offset = None
        if row["ocr_page_id"]:
            if row["ocr_page_id"] not in blocks_by_page:
                layout = sb.table("ocr_pages").select("layout_json").eq("id", row["ocr_page_id"]).single().execute().data
                blocks_by_page[row["ocr_page_id"]] = {
                    str(b.get("block_id")): block_text(b) for b in (layout["layout_json"].get("paragraphs") or [])}
            text = blocks_by_page[row["ocr_page_id"]].get(str(row["block_id"]))
            if text:
                start = row["char_offset"]
                context, found = sentence_with_offset(text, start, start + len(row["classifier"]))
                if context == row["raw_context"]:
                    offset = found
        if offset is None and row["raw_context"].count(row["classifier"]) == 1:
            offset = row["raw_context"].index(row["classifier"])
        if offset is None:
            unresolved += 1
            continue
        updates.append((row["id"], offset))
    for i, (row_id, offset) in enumerate(updates, 1):
        sb.table("occurrence_candidates").update({"context_offset": offset}).eq("id", row_id).execute()
        if i % 200 == 0:
            print(f"  {i}/{len(updates)}")
    print(f"完成：{len(updates)} 条已写入位置；{unresolved} 条无法确定（手动添加且句中有重复字），审核页会高亮全部同字。")


if __name__ == "__main__":
    main()
