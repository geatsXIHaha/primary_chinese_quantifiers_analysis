"""Local PP-StructureV3 layout OCR adapter.

PDFs are rendered and inferred one page at a time. This keeps memory bounded for
large (e.g. 2,000-page) research PDFs and preserves per-page Markdown/layout JSON.
"""
from __future__ import annotations

import json
import logging
import re
from functools import lru_cache
from typing import Any, Iterator
from pathlib import Path

import numpy as np
import pymupdf
from settings import settings

logger = logging.getLogger(__name__)


@lru_cache(maxsize=1)
def _pipeline():
    try:
        from paddleocr import PPStructureV3
    except Exception as exc:  # pragma: no cover - depends on local Paddle install
        raise RuntimeError(
            "无法导入 PPStructureV3。请先在本项目 backend/.venv 中运行 "
            "install_backend_windows_cpu.ps1（无显卡）或 install_backend_windows_gpu.ps1（NVIDIA GPU）。"
        ) from exc

    return PPStructureV3(
        device=settings.paddle_device,
        use_doc_orientation_classify=settings.paddle_use_doc_orientation,
        use_doc_unwarping=settings.paddle_use_doc_unwarping,
        use_textline_orientation=settings.paddle_use_textline_orientation,
    )


def _to_jsonable(value: Any) -> Any:
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, dict):
        return {str(k): _to_jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_to_jsonable(v) for v in value]
    if hasattr(value, "tolist"):
        try:
            return value.tolist()
        except Exception:
            pass
    if hasattr(value, "item"):
        try:
            return value.item()
        except Exception:
            pass
    return str(value)


def _extract_result_dict(result: Any) -> dict[str, Any]:
    raw = getattr(result, "json", None)
    if callable(raw):
        raw = raw()
    if raw is None:
        raw = {}
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError:
            raw = {"raw_text": raw}
    if not isinstance(raw, dict):
        raw = {"raw_result": _to_jsonable(raw)}
    raw = _to_jsonable(raw)
    nested = raw.get("res") if isinstance(raw.get("res"), dict) else raw
    return nested


def _extract_markdown(result: Any, data: dict[str, Any]) -> str:
    markdown = getattr(result, "markdown", None)
    if callable(markdown):
        markdown = markdown()
    if markdown is None:
        markdown = data.get("markdown") or data.get("markdown_text") or ""
    markdown = _to_jsonable(markdown)
    if isinstance(markdown, str):
        return markdown
    if isinstance(markdown, dict):
        pieces = markdown.get("markdown_texts") or markdown.get("markdown_text") or []
        if isinstance(pieces, str):
            return pieces
        if isinstance(pieces, list):
            return "\n\n".join(str(x) for x in pieces if x)
    return ""


def _bbox_to_polygon(bbox: Any) -> Any:
    if not isinstance(bbox, (list, tuple)):
        return []
    if len(bbox) == 4 and all(isinstance(v, (int, float)) for v in bbox):
        x1, y1, x2, y2 = bbox
        return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]
    return _to_jsonable(bbox)


def _normalise_blocks(data: dict[str, Any]) -> list[dict[str, Any]]:
    blocks: list[dict[str, Any]] = []
    parsed = data.get("parsing_res_list") or data.get("layout_parsing_result") or []
    if isinstance(parsed, dict):
        parsed = parsed.get("parsing_res_list") or parsed.get("blocks") or []

    for idx, item in enumerate(parsed if isinstance(parsed, list) else []):
        if not isinstance(item, dict):
            continue
        nested_res = item.get("res") if isinstance(item.get("res"), dict) else {}
        text = str(
            item.get("block_content") or item.get("text") or item.get("content")
            or nested_res.get("text", "")
        ).strip()
        label = str(item.get("block_label") or item.get("label") or "text")
        if not text and label.lower() in {"table", "表格"}:
            text = str(item.get("html") or item.get("table_html") or "").strip()
        if not text:
            continue
        bbox = item.get("block_bbox") or item.get("bbox") or []
        order = item.get("block_order", item.get("order", idx))
        blocks.append({
            "block_id": str(item.get("block_id", idx)),
            "block_order": int(order) if str(order).lstrip("-").isdigit() else idx,
            "category": label,
            "text": text,
            "polygon": _bbox_to_polygon(bbox),
        })

    if blocks:
        blocks.sort(key=lambda x: (x["block_order"], x["block_id"]))
        return blocks

    # Fallback: use OCR text and polygon coordinates if the layout parser did not
    # expose parsing_res_list for a particular page/model combination.
    overall = data.get("overall_ocr_res") or {}
    texts = overall.get("rec_texts") or []
    polys = overall.get("dt_polys") or overall.get("rec_polys") or []
    rows = []
    for idx, text in enumerate(texts):
        text = str(text or "").strip()
        if not text:
            continue
        poly = polys[idx] if idx < len(polys) else []
        ys = [p[1] for p in poly if isinstance(p, (list, tuple)) and len(p) >= 2] if isinstance(poly, list) else []
        xs = [p[0] for p in poly if isinstance(p, (list, tuple)) and len(p) >= 2] if isinstance(poly, list) else []
        rows.append((min(ys, default=0), min(xs, default=0), idx, text, poly))
    rows.sort(key=lambda x: (round(x[0] / 18) if x[0] else 0, x[1], x[2]))
    for order, (_, _, idx, text, poly) in enumerate(rows):
        blocks.append({
            "block_id": str(idx), "block_order": order, "category": "ocr_text",
            "text": text, "polygon": _to_jsonable(poly),
        })
    return blocks


def _run_one_page(pipeline: Any, image: np.ndarray) -> tuple[list[dict[str, Any]], str, dict[str, Any]]:
    # PP-StructureV3 returns an iterable of per-input results. A single NumPy
    # image is passed for each PDF page, so only one result is expected.
    predictions = list(pipeline.predict(input=image))
    if not predictions:
        return [], "", {}
    result = predictions[0]
    data = _extract_result_dict(result)
    blocks = _normalise_blocks(data)
    markdown_text = _extract_markdown(result, data)
    if not markdown_text and blocks:
        markdown_text = "\n\n".join(b["text"] for b in blocks)
    return blocks, markdown_text, data


MIN_TEXT_LAYER_HAN = 10


def _text_layer_blocks(page: Any) -> list[dict[str, Any]]:
    """Blocks from the PDF's own text layer, in reading order; empty if the page is image-only.

    Publisher PDFs usually embed the exact text, which beats OCR on accuracy and speed.
    Coordinates are PDF points (not rendered pixels).
    """
    raw = page.get_text("blocks", sort=True)
    han = sum(len(re.findall(r"[一-鿿]", b[4])) for b in raw if b[6] == 0)
    if han < MIN_TEXT_LAYER_HAN:
        return []
    blocks = []
    for order, (x1, y1, x2, y2, text, block_no, block_type) in enumerate(raw):
        text = str(text).strip()
        if block_type != 0 or not text:
            continue
        blocks.append({
            "block_id": f"t{block_no}", "block_order": order, "category": "pdf_text",
            "text": text, "polygon": _bbox_to_polygon([x1, y1, x2, y2]),
        })
    return blocks


MAX_RENDER_SIDE = 2600
MIN_RENDER_SIDE = 1600


def _render_zoom(page: Any, zoom: float) -> float:
    """Zoom for OCR rendering, so oversized or scanned pages don't make PaddleOCR crawl.

    A scanned page is one embedded image; rendering it above that image's own pixel size only
    upsamples it (no extra detail) while OCR time grows with the pixel count.
    """
    long_side = max(page.rect.width, page.rect.height)
    zoom = min(zoom, MAX_RENDER_SIDE / long_side)
    images = page.get_images()
    if len(images) == 1:
        native = max(images[0][2], images[0][3]) / long_side
        zoom = min(zoom, max(native, MIN_RENDER_SIDE / long_side))
    return zoom


def iter_pdf_layout_pages(pdf_source: bytes | str | Path, start_page: int | None = None,
                          end_page: int | None = None) -> Iterator[tuple[int, dict[str, Any]]]:
    """Yield (1-based PDF page number, page payload) while retaining only one page at a time.

    With PDF_TEXT_MODE=auto, pages that carry a real text layer are read from it directly and
    only image-only pages are sent to PP-StructureV3. PDF_TEXT_MODE=ocr always runs OCR.
    """
    if isinstance(pdf_source, (str, Path)):
        pdf_path = Path(pdf_source)
        if not pdf_path.is_file() or pdf_path.stat().st_size == 0:
            raise ValueError("PDF 文件不存在或内容为空。")
        pdf = pymupdf.open(str(pdf_path))
    else:
        if not pdf_source:
            raise ValueError("PDF 文件内容为空。")
        pdf = pymupdf.open(stream=pdf_source, filetype="pdf")
    dpi = max(100, min(int(settings.paddle_render_dpi), 300))
    zoom = dpi / 72.0
    try:
        total = len(pdf)
        if total == 0:
            raise RuntimeError("PDF 没有可读取的页面。")
        first = max(1, int(start_page or 1))
        last = min(total, int(end_page or total))
        if first > last:
            raise ValueError(f"页码范围无效：{first}–{last}（PDF 共 {total} 页）。")
        for page_index in range(first - 1, last):
            page = pdf.load_page(page_index)
            page_no = page_index + 1
            blocks = _text_layer_blocks(page) if settings.pdf_text_mode == "auto" else []
            if blocks:
                logger.info("PDF text layer page %s/%s: %s blocks", page_no, total, len(blocks))
                yield page_no, {
                    "paragraphs": blocks,
                    "markdown_text": "\n\n".join(b["text"] for b in blocks),
                    "layout_json": {"text_source": "pdf_text_layer"},
                    "text_source": "pdf_text_layer",
                    "page_width": page.rect.width,
                    "page_height": page.rect.height,
                    "dpi": 72,
                    "total_pages": total,
                }
                continue
            page_zoom = _render_zoom(page, zoom)
            pix = page.get_pixmap(
                matrix=pymupdf.Matrix(page_zoom, page_zoom),
                alpha=False,
                colorspace=pymupdf.csRGB,
            )
            # A writable copy: PaddleOCR edits the image in place when it does not need to resize it.
            image = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n).copy()
            if image.shape[-1] == 4:
                image = image[:, :, :3]
            blocks, markdown_text, layout_json = _run_one_page(_pipeline(), image)
            logger.info("PP-StructureV3 page %s/%s: %s blocks", page_no, total, len(blocks))
            yield page_no, {
                "paragraphs": blocks,
                "markdown_text": markdown_text,
                "layout_json": layout_json,
                "text_source": "paddle_ocr",
                "page_width": pix.width,
                "page_height": pix.height,
                "dpi": round(page_zoom * 72),
                "total_pages": total,
            }
    finally:
        pdf.close()


def analyze_pdf_layout(pdf_source: bytes | str | Path) -> dict[str, Any]:
    """Convenience collector for small documents; large jobs should use the iterator."""
    pages: dict[str, dict[str, Any]] = {}
    total = 0
    for page_number, payload in iter_pdf_layout_pages(pdf_source):
        total = int(payload.get("total_pages") or total)
        pages[str(page_number)] = payload
    return {"provider": "local_paddle_pp_structurev3", "model_name": "PP-StructureV3", "total_pages": total, "pages": pages}


def paragraphs_by_page(result: dict[str, Any]) -> dict[int, list[dict[str, Any]]]:
    output: dict[int, list[dict[str, Any]]] = {}
    for key, value in (result.get("pages") or {}).items():
        try:
            page_number = int(key)
        except (TypeError, ValueError):
            continue
        output[page_number] = list(value.get("paragraphs") or [])
    return output


def page_metadata(result: dict[str, Any], page_number: int) -> dict[str, Any]:
    return (result.get("pages") or {}).get(str(page_number), {})
