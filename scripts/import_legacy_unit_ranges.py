"""Import the user's old textbook_unit_range CSV after documents have been registered.
CSV headers: range_id, doc_id, start_pdf_page, end_pdf_page, unit_name, created_at.
Optional source_type; otherwise pass --source-type to distinguish parallel legacy ID spaces.
"""
from __future__ import annotations
import argparse, csv, os
from pathlib import Path
from dotenv import load_dotenv
from supabase import create_client

ROOT = Path(__file__).resolve().parents[1]
for _key in ("SUPABASE_URL", "SUPABASE_SECRET_KEY"):
    os.environ.pop(_key, None)
load_dotenv(ROOT / "backend" / ".env", override=True)

def norm(v: str) -> str: return str(v or "").strip().lower().replace("_", "").replace(" ", "")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("csv_file", help="Exported textbook_unit_range CSV")
    ap.add_argument("--source-type", choices=["textbook", "activity_book", "teacher_guide"], default="textbook")
    args = ap.parse_args()
    url=os.getenv("SUPABASE_URL","").strip(); key=os.getenv("SUPABASE_SECRET_KEY","").strip()
    if not url or not key: raise SystemExit("请先填写 backend/.env 的 Supabase URL 与 secret key。")
    path=Path(args.csv_file).expanduser().resolve()
    if not path.exists(): raise SystemExit(f"找不到 CSV：{path}")
    with path.open("r",encoding="utf-8-sig",newline="") as f: rows=list(csv.DictReader(f))
    if not rows: raise SystemExit("CSV 没有数据行。")
    sb=create_client(url,key)
    docs=sb.table("documents").select("id,legacy_doc_id,source_type,title").execute().data or []
    by_legacy={(d.get("source_type"),str(d.get("legacy_doc_id") or "")):d for d in docs if d.get("legacy_doc_id")}
    by_id={str(d["id"]):d for d in docs}
    fields={norm(k):k for k in rows[0].keys()}
    def get(row,*names):
        for n in names:
            key=fields.get(norm(n))
            if key is not None: return str(row.get(key) or "").strip()
        return ""
    imported=0; missing=[]; invalid=[]
    for line,row in enumerate(rows,start=2):
        legacy_doc=get(row,"doc_id","document_id","textbook_id")
        source=get(row,"source_type","material_type") or args.source_type
        source={"课本":"textbook","活动本":"activity_book","教师指南":"teacher_guide"}.get(source,source)
        legacy_match=by_legacy.get((source,legacy_doc))
        direct_match=by_id.get(legacy_doc)
        doc=legacy_match or (direct_match if direct_match and direct_match.get("source_type")==source else None)
        if not doc:
            missing.append(f"第{line}行 doc_id={legacy_doc} ({source})"); continue
        try:
            start=int(get(row,"start_pdf_page","start_page")); end=int(get(row,"end_pdf_page","end_page"))
            unit=get(row,"unit_name","unit","unit_label")
            if start<1 or end<start or not unit: raise ValueError("页码或单元名称无效")
        except Exception as exc:
            invalid.append(f"第{line}行：{exc}"); continue
        payload={"document_id":doc["id"],"start_pdf_page":start,"end_pdf_page":end,"unit_name":unit,"legacy_range_id":get(row,"range_id","id")}
        created=get(row,"created_at")
        if created: payload["created_at"]=created
        sb.table("textbook_unit_ranges").upsert(payload,on_conflict="document_id,start_pdf_page,end_pdf_page").execute()
        imported+=1
    print(f"导入完成：{imported} 条映射。未匹配资料 {len(missing)} 条；无效记录 {len(invalid)} 条。")
    for item in (missing+invalid)[:30]: print("-",item)
    if missing: print("请先在新系统登记对应 PDF，并在上传时填写与 CSV doc_id 完全相同的‘旧系统 doc_id’。")
if __name__=="__main__":main()
