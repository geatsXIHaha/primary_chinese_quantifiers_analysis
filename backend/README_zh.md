# 本地 Python 后端与 OCR

本项目的 Python 环境、requirements 和 `.env` 都独立位于 `backend/`，不会读取 v10 或父目录 `.env`。

1. 在 backend 目录运行 `install_backend_windows_cpu.ps1`（无显卡）或 `install_backend_windows_gpu.ps1`（NVIDIA GPU）。
2. 把 `.env.example` 复制为 `.env`，填写 Supabase URL、publishable key、secret key、`KIMI_API_KEY`、`KIMI_URL` 和 `KIMI_MODEL`。
3. 每次使用时，在第一个 PowerShell 终端（当前目录为 `backend`）启动本机 PDF 接收 API：
   `uvicorn main:app --host 127.0.0.1 --port 8765`
4. 第二个 PowerShell 终端（也在 `backend` 目录，并激活同一 `.venv`）启动任务 Worker：
   `python worker.py`

原始 PDF 保存在 `backend/local_pdfs/<document_id>/source.pdf`，不上传 Supabase。Supabase 只保存元数据、PDF 总页数、OCR 页数、OCR 结果和审核数据。请备份 `local_pdfs/`。

OCR 使用本地 PaddleOCR PP-StructureV3，设备由 `PADDLE_DEVICE` 控制（无显卡用 `cpu`；Windows CUDA 12.6 用 `gpu:0`）。
