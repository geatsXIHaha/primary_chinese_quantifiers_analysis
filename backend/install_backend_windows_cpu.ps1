$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
# Native commands (pip) do not stop the script on failure by themselves; check their exit codes.
function Invoke-Step { & $args[0] @($args | Select-Object -Skip 1); if ($LASTEXITCODE -ne 0) { throw "Command failed ($LASTEXITCODE): $args" } }

Write-Host "[1/6] Creating this project's own backend/.venv (Python 3.12, CPU only) ..."
if (!(Test-Path ".venv")) { py -3.12 -m venv .venv }
$pythonVersion = & .\.venv\Scripts\python.exe -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"
if ($pythonVersion -ne "3.12") {
    throw "backend/.venv 当前 Python 是 $pythonVersion。请只删除本项目 backend/.venv 后，确认已安装 Python 3.12，再重新运行此脚本。不会改动其他项目的环境。"
}
.\.venv\Scripts\Activate.ps1

Write-Host "[2/6] Installing core backend requirements ..."
Invoke-Step python -m pip install --upgrade pip
Invoke-Step python -m pip install -r requirements.txt

Write-Host "[3/6] Installing PaddlePaddle CPU 3.2.0 ..."
# CPU wheel from PyPI: no NVIDIA driver or CUDA needed. Do not install paddlepaddle-gpu in this venv.
# If PyPI is unreachable, append: -i https://www.paddlepaddle.org.cn/packages/stable/cpu/
Invoke-Step python -m pip install paddlepaddle==3.2.0

Write-Host "[4/6] Installing PP-StructureV3 document parsing extras ..."
Invoke-Step python -m pip install -r requirements-paddleocr.txt

Write-Host "[5/6] Checking dependency consistency ..."
Invoke-Step python -m pip check
Write-Host "[6/6] Checking the local OCR environment ..."
Invoke-Step python check_environment.py
Write-Host "Installation finished. Create backend/.env from backend/.env.example (PADDLE_DEVICE=cpu) before starting the worker."
