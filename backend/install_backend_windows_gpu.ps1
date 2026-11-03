$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "[1/6] Checking NVIDIA driver and creating this project's own backend/.venv ..."
if (Get-Command nvidia-smi -ErrorAction SilentlyContinue) {
    nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv
} else {
    Write-Warning "未找到 nvidia-smi。请确认 NVIDIA 驱动已安装；CUDA 12.6 wheel 需要合适的 NVIDIA 驱动。"
}
if (!(Test-Path ".venv")) { py -3.11 -m venv .venv }
$pythonVersion = & .\.venv\Scripts\python.exe -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"
if ($pythonVersion -ne "3.11") {
    throw "backend/.venv 当前 Python 是 $pythonVersion。请只删除本项目 backend/.venv 后，确认已安装 Python 3.11，再重新运行此脚本。不会改动其他项目的环境。"
}
.\.venv\Scripts\Activate.ps1

Write-Host "[2/6] Installing core backend requirements ..."
python -m pip install --upgrade pip
python -m pip install -r requirements.txt

Write-Host "[3/6] Installing PaddlePaddle GPU 3.2.0 for CUDA 12.6 ..."
# This venv is isolated from v10 and does not read v10's .env or site-packages.
python -m pip install paddlepaddle-gpu==3.2.0 -i https://www.paddlepaddle.org.cn/packages/stable/cu126/

Write-Host "[4/6] Installing PP-StructureV3 document parsing extras ..."
python -m pip install -r requirements-paddleocr.txt

Write-Host "[5/6] Checking dependency consistency ..."
python -m pip check
Write-Host "[6/6] Checking the local OCR environment ..."
python check_environment.py
Write-Host "Installation finished. Create backend/.env from backend/.env.example before starting the worker."
