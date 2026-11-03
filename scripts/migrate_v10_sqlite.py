"""Migrate v10 textbook metadata and unit ranges to Supabase.
No PDF files or OCR pages are uploaded. After migration, attach local PDFs through the new web app.
"""
from __future__ import annotations
import argparse, os, sqlite3
from pathlib import Path
from dotenv import load_dotenv
from supabase import create_client
ROOT=Path(__file__).resolve().parents[1]
for key_name in ("SUPABASE_URL", "SUPABASE_SECRET_KEY"):
    os.environ.pop(key_name, None)
load_dotenv(ROOT/"backend"/".env", override=True)

def main():
    ap=argparse.ArgumentParser();ap.add_argument("sqlite_db",help="v10 data/research.sqlite3 path");args=ap.parse_args()
    url=os.getenv("SUPABASE_URL","");key=os.getenv("SUPABASE_SECRET_KEY","")
    if not url or not key:raise SystemExit("请先设置本项目 backend/.env 的 Supabase URL 与 secret key")
    local=Path(args.sqlite_db).expanduser().resolve()
    if not local.exists():raise SystemExit(f"找不到 SQLite 数据库：{local}")
    con=sqlite3.connect(local);con.row_factory=sqlite3.Row
    sb=create_client(url,key);mapping={};books=con.execute("select * from textbooks order by doc_id").fetchall()
    for b0 in books:
        b=dict(b0); legacy=str(b["doc_id"])
        payload={"source_type":"textbook","grade":b.get("grade") or "","title":b.get("title") or b.get("filename") or f"v10 textbook {legacy}","edition":"v10迁移；版次待确认","original_filename":b.get("filename") or f"v10-{legacy}.pdf","page_count":int(b.get("page_count") or 0),"local_pdf_present":False,"status":"metadata_only","legacy_doc_id":legacy}
        existing=sb.table("documents").select("id").eq("source_type","textbook").eq("legacy_doc_id",legacy).limit(1).execute().data or []
        if existing:
            new_id=existing[0]["id"];sb.table("documents").update({k:v for k,v in payload.items() if k not in {"local_pdf_present","status"}}).eq("id",new_id).execute()
        else:
            new_id=sb.table("documents").insert(payload).select("id").single().execute().data["id"]
        mapping[b["doc_id"]]=new_id
    ranges=[];range_table=None
    for candidate in ("textbook_unit_ranges","textbook_unit_range","unit_ranges"):
        try:ranges=con.execute(f"select * from {candidate}").fetchall();range_table=candidate;break
        except sqlite3.Error:continue
    imported=0
    for row0 in ranges:
        r=dict(row0);doc_key=next((k for k in ("doc_id","textbook_id","document_id") if k in r),None);start=next((k for k in ("start_pdf_page","start_page","pdf_start_page","page_start") if k in r),None);end=next((k for k in ("end_pdf_page","end_page","pdf_end_page","page_end") if k in r),None);unit=next((k for k in ("unit_name","unit","unit_label","name") if k in r),None)
        if not all((doc_key,start,end,unit)) or r[doc_key] not in mapping:continue
        sb.table("textbook_unit_ranges").upsert({"document_id":mapping[r[doc_key]],"start_pdf_page":int(r[start]),"end_pdf_page":int(r[end]),"unit_name":str(r[unit]),"legacy_range_id":str(r.get("range_id") or "")},on_conflict="document_id,start_pdf_page,end_pdf_page").execute();imported+=1
    con.close();print(f"完成迁移：{len(books)} 本课本元数据、{imported} 条单元页码映射（来源表：{range_table or '未找到'}）。")
    print("没有任何 PDF 上传到 Supabase。请通过新系统把各本 PDF 附加到运行中的本机 Worker。")
if __name__=="__main__":main()
