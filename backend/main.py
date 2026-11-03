"""Local-only companion API for receiving PDFs into this computer's disk.
The PDF bytes never enter Supabase Storage; only file metadata and OCR results do.
Run this API separately from worker.py: uvicorn main:app --host 127.0.0.1 --port 8765
"""
from __future__ import annotations

import hashlib
import os
import re
import uuid
from pathlib import Path

import pymupdf
import requests
from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from settings import settings
from supabase import create_client

app = FastAPI(title="Classifier Research Local PDF Receiver", version="3.0.0")
origins = [x.strip() for x in settings.local_worker_cors_origins.split(",") if x.strip()]
app.add_middleware(
    CORSMiddleware, allow_origins=origins,
    allow_credentials=False, allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

@app.middleware("http")
async def local_network_access_headers(request, call_next):
    response = await call_next(request)
    if request.headers.get("access-control-request-private-network", "").lower() == "true":
        response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response

if not settings.supabase_url or not settings.supabase_secret_key:
    supabase = None
else:
    supabase = create_client(settings.supabase_url, settings.supabase_secret_key)

PDF_ROOT = Path(settings.local_pdf_dir).resolve()
PDF_ROOT.mkdir(parents=True, exist_ok=True)

def _require_editor(authorization: str | None) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="需要登录后才能上传本机 PDF。")
    if supabase is None or not settings.supabase_publishable_key:
        raise HTTPException(status_code=503, detail="本机 backend/.env 尚未设置 Supabase URL、publishable key 或 secret key。")
    token = authorization.split(" ", 1)[1].strip()
    try:
        response = requests.get(
            f"{settings.supabase_url.rstrip('/')}/auth/v1/user",
            headers={"apikey": settings.supabase_publishable_key, "Authorization": f"Bearer {token}"},
            timeout=15,
        )
        if response.status_code != 200:
            raise HTTPException(status_code=401, detail="登录凭证无效或已过期，请重新登录。")
        user_id = response.json().get("id")
        if not user_id:
            raise HTTPException(status_code=401, detail="Supabase 没有返回有效用户。")
        profile = supabase.table("profiles").select("role").eq("id", user_id).maybe_single().execute().data
        if not profile or profile.get("role") not in {"admin", "editor"}:
            raise HTTPException(status_code=403, detail="只有 Editor 或 Admin 可以将 PDF 保存到本机 OCR Worker。")
        return user_id
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"无法验证 Supabase 登录状态：{exc}") from exc

@app.get("/health")
def health():
    return {
        "ok": True, "service": "classifier-research-local-pdf-receiver",
        "pdf_storage": "local_disk_only", "local_pdf_dir": str(PDF_ROOT),
        "supabase_configured": bool(supabase and settings.supabase_publishable_key),
        "cors_origins": origins,
    }

@app.post("/documents/{document_id}/pdf")
async def receive_local_pdf(
    document_id: str, file: UploadFile = File(...),
    authorization: str | None = Header(default=None),
):
    user_id = _require_editor(authorization)
    try:
        doc_uuid = str(uuid.UUID(document_id))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="资料 ID 格式无效。") from exc
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="只接受 PDF 文件。")
    doc = supabase.table("documents").select("id,source_type").eq("id", doc_uuid).maybe_single().execute().data
    if not doc:
        raise HTTPException(status_code=404, detail="Supabase 找不到这份资料记录，请先保存资料元数据。")

    target_dir = (PDF_ROOT / doc_uuid).resolve()
    if PDF_ROOT not in target_dir.parents:
        raise HTTPException(status_code=400, detail="资料目录无效。")
    target_dir.mkdir(parents=True, exist_ok=True)
    temp_path = target_dir / "source.uploading.pdf"
    final_path = target_dir / "source.pdf"
    digest = hashlib.sha256()
    total_bytes = 0
    max_bytes = max(1, int(settings.max_local_pdf_mb)) * 1024 * 1024
    try:
        with temp_path.open("wb") as out:
            first = await file.read(8)
            if not first.startswith(b"%PDF-"):
                raise HTTPException(status_code=400, detail="所选文件不是有效的 PDF 文件。")
            out.write(first); digest.update(first); total_bytes += len(first)
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > max_bytes:
                    raise HTTPException(status_code=413, detail=f"PDF 超过本机设定的 {settings.max_local_pdf_mb} MB 限制。")
                out.write(chunk); digest.update(chunk)
        with pymupdf.open(str(temp_path)) as pdf:
            page_count = len(pdf)
            if page_count < 1:
                raise HTTPException(status_code=400, detail="PDF 没有可读取的页面。")
        os.replace(temp_path, final_path)
        safe_name = re.sub(r"[^\w.()\-一-龥 ]", "_", Path(file.filename).name)[:180]
        supabase.table("documents").update({
            "local_pdf_present": True, "local_pdf_filename": safe_name,
            "pdf_sha256": digest.hexdigest(), "page_count": page_count,
            "status": "pdf_ready",
        }).eq("id", doc_uuid).execute()
        return {"ok": True, "document_id": doc_uuid, "page_count": page_count,
                "size_bytes": total_bytes, "sha256": digest.hexdigest(),
                "storage": "local_disk_only", "message": "PDF 已保存在本机，未上传到 Supabase。"}
    except HTTPException:
        temp_path.unlink(missing_ok=True)
        raise
    except Exception as exc:
        temp_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=f"无法保存或读取 PDF：{exc}") from exc
    finally:
        await file.close()

@app.get("/documents/{document_id}/local-status")
def local_pdf_status(document_id: str, authorization: str | None = Header(default=None)):
    _require_editor(authorization)
    try:
        doc_uuid = str(uuid.UUID(document_id))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="资料 ID 格式无效。") from exc
    path = PDF_ROOT / doc_uuid / "source.pdf"
    return {"document_id": doc_uuid, "local_pdf_present": path.is_file(),
            "local_pdf_size_bytes": path.stat().st_size if path.is_file() else 0}
