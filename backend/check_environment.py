from __future__ import annotations
import importlib.metadata as md
import sys

print("Python:", sys.version)
for name in ("fastapi", "supabase", "openai", "pymupdf", "paddlepaddle", "paddlepaddle-gpu", "paddleocr"):
    try:
        print(f"{name}: {md.version(name)}")
    except md.PackageNotFoundError:
        print(f"{name}: NOT INSTALLED")

try:
    import paddle
    print("Paddle version:", paddle.__version__)
    print("CUDA support:", paddle.is_compiled_with_cuda())
    if paddle.is_compiled_with_cuda():
        try:
            print("GPU device count:", paddle.device.cuda.device_count())
            paddle.device.set_device("gpu:0")
        except Exception as exc:
            print("GPU initialization warning:", exc)
    from paddleocr import PPStructureV3
    print("PPStructureV3 import: OK")
except Exception as exc:
    raise SystemExit(f"PaddleOCR environment check failed: {exc}")
