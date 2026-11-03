"""Offline smoke test for the page-streaming OCR adapter; does not require Paddle GPU."""
from __future__ import annotations

import importlib.util
import sys
import types
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parents[1]

# Inject lightweight settings/PaddleOCR fakes so the adapter's PDF rendering,
# result normalization and page iterator can be tested without model downloads.
settings_module = types.ModuleType("settings")
settings_module.settings = types.SimpleNamespace(
    paddle_device="gpu:0",
    paddle_render_dpi=100,
    paddle_use_doc_orientation=False,
    paddle_use_doc_unwarping=False,
    paddle_use_textline_orientation=False,
    pdf_text_mode="ocr",
)
sys.modules["settings"] = settings_module

class FakeResult:
    json = {
        "res": {
            "parsing_res_list": [
                {"block_id": 7, "block_order": 1, "block_label": "text", "block_content": "一只鸟飞过天空。", "block_bbox": [1, 2, 30, 40]}
            ]
        }
    }
    markdown = {"markdown_texts": ["一只鸟飞过天空。"]}

class FakePipeline:
    def predict(self, input):
        assert input.ndim == 3 and input.shape[-1] == 3
        yield FakeResult()

class FakePPStructureV3:
    def __init__(self, **kwargs):
        assert kwargs["device"] == "gpu:0"
    def predict(self, **kwargs):
        return FakePipeline().predict(**kwargs)

paddleocr_module = types.ModuleType("paddleocr")
paddleocr_module.PPStructureV3 = FakePPStructureV3
sys.modules["paddleocr"] = paddleocr_module

spec = importlib.util.spec_from_file_location("test_paddle_layout", ROOT / "backend" / "ocr" / "paddle_layout.py")
module = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = module
spec.loader.exec_module(module)

pdf = pymupdf.open()
for text in ("测试第一页", "测试第二页"):
    page = pdf.new_page(width=300, height=420)
    page.insert_text((40, 80), text)
pdf_bytes = pdf.tobytes()
pdf.close()

results = list(module.iter_pdf_layout_pages(pdf_bytes))
assert len(results) == 2
assert [page_no for page_no, _ in results] == [1, 2]
for page_no, data in results:
    assert data["paragraphs"][0]["text"] == "一只鸟飞过天空。"
    assert data["paragraphs"][0]["polygon"] == [[1, 2], [30, 2], [30, 40], [1, 40]]
    assert data["markdown_text"] == "一只鸟飞过天空。"
print("PP_STRUCTUREV3_ADAPTER_FAKE_GPU_SMOKE_OK: 2 sequential pages")
