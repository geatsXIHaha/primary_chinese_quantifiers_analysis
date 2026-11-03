"""Import legacy document metadata only. PDF files are NOT uploaded to Supabase.
Required headers: doc_id, source_type, grade, title (or filename).
Optional: edition, original_filename, page_count.
The local PDF must later be attached through the app to backend/local_pdfs.
"""
from __future__ import annotations
import argparse, csv, os
from pathlib import Path
from dotenv import load_dotenv
from supabase import create_client
ROOT=Path(__file__).resolve().parents[1]
for _key in ("SUPABASE_URL", "SUPABASE_SECRET_KEY"):
    os.environ.pop(_key, None)
load_dotenv(ROOT/"backend"/".env",override=True)
def keynorm(x): return str(x or "").strip().lower().replace("_","").replace(" ","")
def main():
    ap=argparse.ArgumentParser();ap.add_argument("csv_file");ap.add_argument("--source-type",choices=["textbook","activity_book","teacher_guide","dictionary"],default="textbook");args=ap.parse_args()
    url=os.getenv("SUPABASE_URL","").strip();key=os.getenv("SUPABASE_SECRET_KEY","").strip()
    if not url or not key: raise SystemExit("请填写本项目 backend/.env 的 Supabase URL 与 secret key。")
    path=Path(args.csv_file).expanduser().resolve()
    with path.open("r",encoding="utf-8-sig",newline="") as f: rows=list(csv.DictReader(f))
    if not rows: raise SystemExit("CSV 没有数据行。")
    headers={keynorm(k):k for k in rows[0].keys()}
    def get(row,*names):
        for name in names:
            col=headers.get(keynorm(name))
            if col: return str(row.get(col) or "").strip()
        return ""
    sb=create_client(url,key); created=0; updated=0; errors=[]
    for line,row in enumerate(rows,start=2):
        legacy=get(row,"doc_id","legacy_doc_id")
        source=get(row,"source_type","material_type") or args.source_type
        source={"课本":"textbook","活动本":"activity_book","教师指南":"teacher_guide","词典":"dictionary"}.get(source,source)
        if not legacy or source not in {"textbook","activity_book","teacher_guide","dictionary"}:
            errors.append(f"第{line}行：doc_id 或 source_type 无效");continue
        payload={
          "legacy_doc_id":legacy,"source_type":source,"grade":get(row,"grade") or "",
          "title":get(row,"title","textbook_title") or get(row,"original_filename","filename") or f"Legacy document {legacy}",
          "edition":get(row,"edition") or "KSSR（增订版）","original_filename":get(row,"original_filename","filename") or f"legacy-{legacy}.pdf",
          "page_count":int(get(row,"page_count") or 0),"local_pdf_present":False,"status":"metadata_only",
        }
        existing=sb.table("documents").select("id").eq("source_type",source).eq("legacy_doc_id",legacy).limit(1).execute().data or []
        if existing:
            # Do not overwrite an already attached local PDF flag.
            update={k:v for k,v in payload.items() if k not in {"local_pdf_present","status"}}
            sb.table("documents").update(update).eq("id",existing[0]["id"]).execute();updated+=1
        else:
            sb.table("documents").insert(payload).execute();created+=1
    print(f"资料元数据导入完成：新建 {created}，更新 {updated}，失败 {len(errors)}。")
    print("原始 PDF 没有上传到 Supabase。请在系统页面登记/匹配旧 doc_id 后，把 PDF 附加到本机 Worker。")
    for error in errors[:30]: print("-",error)
if __name__=="__main__":main()
