from __future__ import annotations

import json
import re
import time
import traceback
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from datetime import datetime, timezone
from typing import Any

from supabase import create_client

from settings import settings
from ocr.paddle_layout import iter_pdf_layout_pages
from ocr.candidate_extractor import find_occurrences, select_quantifiers, tag_block_roles
from llm.tasks import classify_batch, compare_one, summarize_dictionary
from llm.taxonomy import normalise_classification

supabase = (
    create_client(settings.supabase_url, settings.supabase_secret_key)
    if settings.supabase_url and settings.supabase_secret_key else None
)


def update_job(job_id: str, **values: Any) -> None:
    if supabase is not None:
        supabase.table("jobs").update(values).eq("id", job_id).execute()


class JobCancelled(Exception):
    """The job was stopped from the web UI (status set to cancelled)."""


def job_is_cancelled(job_id: str | None) -> bool:
    if not job_id or supabase is None:
        return False
    rows = supabase.table("jobs").select("status").eq("id", job_id).execute().data or []
    return not rows or rows[0]["status"] == "cancelled"


def report_progress(job_id: str | None, **values: Any) -> None:
    """Update progress, and stop the job if it was cancelled in the meantime."""
    if not job_id:
        return
    if job_is_cancelled(job_id):
        raise JobCancelled()
    update_job(job_id, **values)


def _unit_for_page(ranges: list[dict], page: int) -> str:
    matches = [r for r in ranges if int(r["start_pdf_page"]) <= page <= int(r["end_pdf_page"])]
    if not matches:
        return "单元未标注"
    # If page mappings overlap, prefer the narrowest range.
    return sorted(matches, key=lambda x: (int(x["end_pdf_page"]) - int(x["start_pdf_page"])))[0]["unit_name"]


def _dictionary_sections(blocks: list[dict], terms: list[str]) -> list[tuple[str, str]]:
    if not terms:
        return []
    heading_re = re.compile(r"^\s*(%s)(?=\s|[^\u4e00-\u9fff]|$)" % "|".join(re.escape(t) for t in sorted(terms, key=len, reverse=True)))
    sections: list[tuple[str, str]] = []
    current_term: str | None = None
    current_text: list[str] = []
    for block in blocks:
        text = str(block.get("text") or "").strip()
        if not text:
            continue
        match = heading_re.match(text)
        if match:
            if current_term and current_text:
                sections.append((current_term, "\n".join(current_text).strip()))
            current_term = match.group(1)
            current_text = [text]
        elif current_term:
            current_text.append(text)
    if current_term and current_text:
        sections.append((current_term, "\n".join(current_text).strip()))
    return sections


def _save_dictionary_page(doc: dict, page_no: int, blocks: list[dict], term_to_id: dict[str, str]) -> int:
    inserted = 0
    for term, raw in _dictionary_sections(blocks, list(term_to_id)):
        existing = supabase.table("dictionary_entries").select("id,raw_annotation,summary_reviewed").eq(
            "quantifier_id", term_to_id[term]
        ).eq("dictionary_title", "《汉语量词大词典》").eq("page_number", str(page_no)).limit(10).execute().data or []
        if existing:
            # Reuse same quantifier/page records from the seed workbook. If the seed
            # edition was left as pending, fill in the uploaded PDF's edition without
            # replacing its annotation or any researcher-approved summary.
            pending = next((item for item in existing if not item.get("summary_reviewed")), None)
            if pending and (not pending.get("edition") or "待核实" in str(pending.get("edition"))):
                supabase.table("dictionary_entries").update({
                    "edition": doc.get("edition") or pending.get("edition") or "待核实",
                    "source_document_id": doc["id"],
                }).eq("id", pending["id"]).execute()
            continue
        supabase.table("dictionary_entries").insert({
            "quantifier_id": term_to_id[term],
            "dictionary_title": "《汉语量词大词典》",
            "edition": doc.get("edition") or "待核实",
            "page_number": str(page_no),
            "source_document_id": doc["id"],
            "raw_annotation": raw,
        }).execute()
        inserted += 1
    return inserted


def process_ocr_document(payload: dict, job_id: str | None = None) -> dict:
    document_id = payload["document_id"]
    doc = supabase.table("documents").select("*").eq("id", document_id).single().execute().data
    if not doc:
        raise RuntimeError("找不到要执行 OCR 的资料记录。")

    source_type = doc["source_type"]
    ranges: list[dict] = []
    if source_type != "dictionary":
        ranges = supabase.table("textbook_unit_ranges").select("*").eq("document_id", document_id).execute().data or []
        if not ranges:
            raise RuntimeError("这份课本／活动本／教师指南尚未设置 PDF 页码—单元映射。请先完成映射再启动 OCR。")

    active_terms = [r["classifier"] for r in (
        supabase.table("curriculum_quantifiers").select("classifier").eq("is_active", True).execute().data or []
    )]
    requested_terms = payload.get("classifiers")
    terms = select_quantifiers(active_terms, requested_terms)
    if not terms:
        raise RuntimeError("尚未导入启用中的教材量词，请先导入量词清单。")

    local_pdf_path = Path(settings.local_pdf_dir) / str(document_id) / "source.pdf"
    if not local_pdf_path.is_file():
        supabase.table("documents").update({"status": "pdf_missing_local"}).eq("id", document_id).execute()
        raise RuntimeError("本机找不到这份 PDF。请在资料页面重新附加本机 PDF；原始 PDF 不储存在 Supabase。")

    supabase.table("documents").update({"status": "ocr_running", "ocr_page_count": 0}).eq("id", document_id).execute()
    run = supabase.table("ocr_runs").insert({
        "document_id": document_id,
        "provider": "local_paddle_pp_structurev3",
        "model_name": "PP-StructureV3",
        "status": "running",
    }).select("id").single().execute().data
    run_id = run["id"]

    try:
        import pymupdf
        with pymupdf.open(str(local_pdf_path)) as pdf_meta:
            pdf_total_pages = len(pdf_meta)
        supabase.table("documents").update({"page_count": pdf_total_pages}).eq("id", document_id).execute()
        pages_processed = 0
        occurrences_seen = 0
        dictionary_entries_added = 0
        total_pages = None
        quantifier_rows = supabase.table("curriculum_quantifiers").select("id,classifier").eq("is_active", True).execute().data or []
        term_to_id = {r["classifier"]: r["id"] for r in quantifier_rows if r["classifier"] in terms}

        start_page = int(payload.get("start_page") or 1)
        end_page = min(pdf_total_pages, int(payload.get("end_page") or pdf_total_pages))
        partial = start_page > 1 or end_page < pdf_total_pages
        for page_no, page_data in iter_pdf_layout_pages(local_pdf_path, start_page, end_page):
            blocks = tag_block_roles(page_data.get("paragraphs") or [], source_type)
            total_pages = int(page_data.get("total_pages") or total_pages or 0)
            unit_name = _unit_for_page(ranges, page_no) if source_type != "dictionary" else ""
            page_record = {
                "document_id": document_id,
                "ocr_run_id": run_id,
                "page_number": page_no,
                "plain_text": "\n".join(b.get("text", "") for b in blocks),
                "markdown_text": page_data.get("markdown_text", ""),
                "layout_json": {
                    "paragraphs": blocks,
                    "text_source": page_data.get("text_source", ""),
                    "paddle_result": page_data.get("layout_json", {}),
                    "dpi": page_data.get("dpi"),
                    "page_width": page_data.get("page_width"),
                    "page_height": page_data.get("page_height"),
                },
                "unit_name": unit_name,
            }
            page = supabase.table("ocr_pages").upsert(
                page_record, on_conflict="ocr_run_id,page_number"
            ).select("id").single().execute().data
            if not page or not page.get("id"):
                raise RuntimeError(f"无法保存 OCR 第 {page_no} 页记录。")

            if source_type == "dictionary":
                dictionary_entries_added += _save_dictionary_page(doc, page_no, blocks, term_to_id)
            else:
                occurrences = find_occurrences(
                    blocks, terms, document_id, source_type, doc.get("grade") or "", page_no, unit_name, run_id
                )
                for item in occurrences:
                    item["ocr_page_id"] = page["id"]
                if occurrences:
                    # Upsert only OCR-source columns. AI drafts and human-final columns are untouched.
                    supabase.table("occurrence_candidates").upsert(
                        occurrences, on_conflict="occurrence_key"
                    ).execute()
                    occurrences_seen += len(occurrences)

            pages_processed += 1
            # Persist progress after every page. If a long OCR task is interrupted,
            # the dashboard still shows how many pages were completed in this run.
            supabase.table("documents").update({
                "ocr_page_count": pages_processed,
                "page_count": pdf_total_pages,
            }).eq("id", document_id).execute()
            if job_id:
                # Checked after every page, so 停止 takes effect within one page.
                span = end_page - start_page + 1
                pct = min(95, max(1, int(pages_processed / span * 95)))
                source = "PDF 文字层" if page_data.get("text_source") == "pdf_text_layer" else "PaddleOCR"
                report_progress(job_id, progress=pct, message=f"读取第 {page_no} 页（{source}）：{pages_processed}/{span} 页，已找到 {occurrences_seen} 个候选")
        if pages_processed == 0:
            raise RuntimeError("OCR 未返回任何页面，请检查 PDF 是否可读取。")

        if source_type != "dictionary":
            # Keep unmatched old OCR candidates for review/audit, but make them inactive.
            # Manually-entered rows (ocr_run_id IS NULL) are not touched.
            # A page-range run only supersedes candidates on the pages it re-read.
            stale = supabase.table("occurrence_candidates").update({"is_active": False}).eq(
                "document_id", document_id
            ).eq("is_active", True).neq("ocr_run_id", run_id)
            if requested_terms is not None:
                stale = stale.in_("classifier", terms)
            if partial:
                stale = stale.gte("pdf_page", start_page).lte("pdf_page", end_page)
            stale.execute()

        supabase.table("ocr_runs").update({
            "status": "succeeded", "finished_at": datetime.now(timezone.utc).isoformat()
        }).eq("id", run_id).execute()
        supabase.table("documents").update({
            "status": "ocr_partial" if partial else "ocr_complete", "page_count": pdf_total_pages, "ocr_page_count": pages_processed
        }).eq("id", document_id).execute()
        result = {
            "pages": pages_processed,
            "pdf_total_pages": pdf_total_pages,
            "candidate_occurrences_seen": occurrences_seen,
            "dictionary_entries_added": dictionary_entries_added,
            "ocr_run_id": run_id,
            "ocr_provider": "local_paddle_pp_structurev3",
        }
        if job_id:
            update_job(job_id, progress=99, message="OCR 完成，正在保存最终状态")
        return result
    except Exception as exc:
        finished = datetime.now(timezone.utc).isoformat()
        # A write can also fail because 清除读取结果 deleted this run mid-page; that is a stop, not a failure.
        if isinstance(exc, JobCancelled) or job_is_cancelled(job_id):
            still_there = supabase.table("ocr_runs").update({
                "status": "cancelled", "finished_at": finished,
            }).eq("id", run_id).execute().data
            if still_there:
                supabase.table("documents").update({"status": "ocr_cancelled"}).eq("id", document_id).execute()
            raise JobCancelled() from exc
        supabase.table("ocr_runs").update({
            "status": "failed", "error_message": str(exc), "finished_at": finished,
        }).eq("id", run_id).execute()
        supabase.table("documents").update({"status": "ocr_failed"}).eq("id", document_id).execute()
        raise


LLM_BATCH_SIZE = 8


def _dictionary_senses() -> dict[str, list[str]]:
    """Dictionary sense summaries per classifier (from dictionary_uses), given to the LLM as evidence."""
    rows = supabase.table("dictionary_uses").select(
        "sense_label,usage_type,definition_summary,included_in_core,"
        "dictionary_entries(curriculum_quantifiers(classifier))").execute().data or []
    senses: dict[str, list[str]] = {}
    for row in rows:
        classifier = ((row.get("dictionary_entries") or {}).get("curriculum_quantifiers") or {}).get("classifier")
        if classifier and row.get("definition_summary"):
            label = row["sense_label"] if row.get("sense_label") not in ("", "待核实") else ""
            senses.setdefault(classifier, []).append(
                f"{label}{row['definition_summary']}（{row['usage_type']}；{row['included_in_core']}）")
    return senses


def _classify_safely(batch: list[dict], senses: dict[str, list[str]] | None = None) -> tuple[dict[str, dict], dict[str, str]]:
    """Classify a batch; on failure retry once, then split into single items so that one
    unanswerable item cannot block the rest. Returns (results by id, errors by id)."""
    expected = {r["id"] for r in batch}
    error = ""
    for _ in range(2):
        try:
            results = classify_batch(batch, senses)
            returned = [r.get("id") for r in results]
            if len(returned) == len(set(returned)) and set(returned) == expected:
                return {r["id"]: r for r in results}, {}
            error = f"LLM 返回的实例 ID 不完整或重复（应为 {len(expected)} 条，实际 {len(returned)} 条）"
        except Exception as exc:  # network errors, truncated or invalid JSON, server errors
            error = f"{type(exc).__name__}: {exc}"
    if len(batch) == 1:
        return {}, {batch[0]["id"]: error}
    results, errors = {}, {}
    for row in batch:
        ok, failed = _classify_safely([row], senses)
        results.update(ok); errors.update(failed)
    return results, errors


def _save_classification(result: dict) -> None:
    level1, level2, level3, colors, notes = normalise_classification(
        result["level1"], result["level2"], result["level3"], result["semantic_colors"])
    warning = "；".join([w for w in [result["warning"], *notes] if w])
    supabase.table("occurrence_candidates").update({
        "llm_status": "completed",
        "is_quantifier_ai": result["is_quantifier"],
        "quantifier_reason_ai": result["reason"],
        "headword_ai": result["headword"],
        "collocation_ai": result["collocation"],
        "sentence_ai": result["sentence"],
        "semantic_domain_ai": result["semantic_domain"],
        "semantic_subdomain_ai": result["semantic_subdomain"],
        "semantic_detail_ai": result["semantic_detail"],
        "quantifier_level1_ai": level1,
        "quantifier_level2_ai": level2,
        "quantifier_level3_ai": level3,
        "semantic_color_ai": colors,
        "construction_type_ai": result["construction_type"],
        "llm_warning": warning,
        "llm_model": settings.kimi_model,
    }).eq("id", result["id"]).execute()


def process_classification(payload: dict, job_id: str | None = None) -> dict:
    """AI draft for every active candidate not yet analysed (or every one with force).
    Rows that still fail after retries get llm_status=error and are picked up by the next run."""
    force = bool(payload.get("force"))
    limit = int(payload.get("limit") or 0)
    # Collect all target ids first: gives a true total for progress and never revisits a row twice.
    ids: list[str] = []
    while True:
        query = supabase.table("occurrence_candidates").select("id").eq("is_active", True)
        if not force:
            query = query.in_("llm_status", ["not_run", "error"])
        if payload.get("document_id"):
            query = query.eq("document_id", payload["document_id"])
        if payload.get("source_type"):
            query = query.eq("source_type", payload["source_type"])
        page = query.order("created_at").order("id").range(len(ids), len(ids) + 999).execute().data or []
        ids += [r["id"] for r in page]
        if len(page) < 1000:
            break
    if limit:
        ids = ids[:limit]
    total, done, failed = len(ids), 0, 0
    senses = _dictionary_senses()
    if job_id:
        report_progress(job_id, progress=1, message=f"共 {total} 条候选待 LLM 分析")
    chunk = LLM_BATCH_SIZE * max(1, settings.llm_concurrency)
    with ThreadPoolExecutor(max_workers=max(1, settings.llm_concurrency)) as pool:
        for start in range(0, total, chunk):
            chunk_ids = ids[start:start + chunk]
            rows = supabase.table("occurrence_candidates").select("*").in_("id", chunk_ids).execute().data or []
            batches = [rows[i:i + LLM_BATCH_SIZE] for i in range(0, len(rows), LLM_BATCH_SIZE)]
            # LLM calls run in parallel; database writes stay on this thread.
            for results, errors in pool.map(lambda batch: _classify_safely(batch, senses), batches):
                for result in results.values():
                    _save_classification(result)
                for row_id, message in errors.items():
                    supabase.table("occurrence_candidates").update({
                        "llm_status": "error", "llm_warning": f"LLM 分析失败，下次运行会重试：{message[:300]}",
                    }).eq("id", row_id).execute()
                done += len(results); failed += len(errors)
            if job_id:
                report_progress(job_id, progress=min(95, max(1, int((done + failed) / max(total, 1) * 95))),
                                message=f"LLM 已分析 {done}/{total} 条" + (f"，{failed} 条失败（下次运行会重试）" if failed else ""))
    return {"classified": done, "failed": failed, "total": total, "force": force}


def _entry_approved(entry: dict) -> bool:
    """An entry is usable once every analysed sense is approved, or (older workflow) its
    whole-entry concise summary was approved."""
    if entry["senses"]:
        return all(s.get("review_status") == "approved" for s in entry["senses"])
    return bool(entry.get("summary_reviewed") and (entry.get("concise_summary_final") or "").strip())


def process_norm_comparison(payload: dict, job_id: str | None = None) -> dict:
    base = supabase.table("occurrence_candidates").select("*").eq("is_active", True).eq(
        "is_reviewed", True
    ).eq("is_quantifier_final", True).eq("norm_reviewed", False)
    if payload.get("document_id"):
        base = base.eq("document_id", payload["document_id"])
    if payload.get("source_type"):
        base = base.eq("source_type", payload["source_type"])

    quantifiers = supabase.table("curriculum_quantifiers").select("id,classifier").execute().data or []
    quantifier_map = {q["id"]: q["classifier"] for q in quantifiers}
    entries = supabase.table("dictionary_entries").select("*").eq(
        "dictionary_title", "《汉语量词大词典》"
    ).execute().data or []
    # Each entry's analysed senses (dictionary_uses) are the main evidence for the comparison.
    senses_by_entry: dict[str, list[dict]] = {}
    for use in supabase.table("dictionary_uses").select("*").execute().data or []:
        senses_by_entry.setdefault(use["dictionary_entry_id"], []).append(use)
    by_term: dict[str, list[dict]] = {}
    for entry in entries:
        entry["senses"] = senses_by_entry.get(entry["id"], [])
        term = quantifier_map.get(entry["quantifier_id"])
        if term:
            by_term.setdefault(term, []).append(entry)

    max_records = int(payload.get("limit", 10000))
    rows: list[dict] = []
    while len(rows) < max_records:
        page = base.order("created_at").order("id").range(len(rows), len(rows) + 999).execute().data or []
        rows += page
        if len(page) < 1000:
            break
    rows = rows[:max_records]
    total = len(rows)
    compared = missing = waiting = already_done = failed = 0
    to_compare: list[tuple[dict, list[dict]]] = []
    for occurrence in rows:
        status = str(occurrence.get("dictionary_norm_status") or "not_run")
        if not payload.get("force") and status in {
            "supported", "explicit_mismatch", "conditional", "not_specified"
        }:
            already_done += 1
            continue
        candidates = by_term.get(occurrence["classifier"], [])
        nonempty = [e for e in candidates if (e.get("raw_annotation") or "").strip() or e["senses"]]
        if not nonempty:
            supabase.table("occurrence_candidates").update({
                "dictionary_norm_status": "dictionary_annotation_missing",
                "dictionary_norm_ai": None,
                "dictionary_norm_reason_ai": "尚未找到《汉语量词大词典》中该词的已导入资料；请核对原书，不能据此判定不规范。",
            }).eq("id", occurrence["id"]).execute()
            missing += 1
            continue
        approved = [e for e in nonempty if _entry_approved(e)]
        if not approved or len(approved) != len(nonempty):
            supabase.table("occurrence_candidates").update({
                "dictionary_norm_status": "needs_dictionary_review",
                "dictionary_norm_ai": None,
                "dictionary_norm_reason_ai": "已找到该量词的词典资料，但仍有义项（dictionary_uses）未审核；请在“教材量词 → 编辑”批准全部义项后重新对照。",
            }).eq("id", occurrence["id"]).execute()
            waiting += 1
            continue
        to_compare.append((occurrence, approved))

    def compare_safely(item: tuple[dict, list[dict]]) -> dict | Exception:
        try:
            return compare_one(*item)
        except Exception as exc:  # network errors, invalid JSON: the row stays 未对照 and the next run retries it
            return exc

    def progress_message() -> str:
        text = f"已对照 {compared}/{len(to_compare)} 条"
        if already_done or missing or waiting:
            text += f"（另有 {already_done} 条已有结果跳过，{missing + waiting} 条待词典资料）"
        return text + (f"，{failed} 条失败（下次运行会重试）" if failed else "")

    if job_id:
        report_progress(job_id, progress=1, message=progress_message())
    workers = max(1, settings.llm_concurrency)
    chunk = workers * 5
    # LLM calls run in parallel; database writes stay on this thread.
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for start in range(0, len(to_compare), chunk):
            part = to_compare[start:start + chunk]
            for (occurrence, approved), result in zip(part, pool.map(compare_safely, part)):
                if isinstance(result, Exception):
                    failed += 1
                    continue
                norm_bool = True if result["result"] == "supported" else False if result["result"] == "explicit_mismatch" else None
                supabase.table("occurrence_candidates").update({
                    "dictionary_entry_id": approved[0]["id"],
                    "dictionary_entry_ids": [e["id"] for e in approved],
                    "dictionary_norm_ai": norm_bool,
                    "dictionary_norm_status": result["result"],
                    "dictionary_norm_reason_ai": result["reason"],
                    "dictionary_norm_conditions_ai": result["conditions"],
                    "dictionary_evidence_text": result["evidence_text"],
                    "dictionary_evidence_page": result["evidence_page"],
                }).eq("id", occurrence["id"]).execute()
                compared += 1
            if job_id:
                done = compared + failed
                report_progress(job_id, progress=min(95, max(1, int(done / max(len(to_compare), 1) * 95))), message=progress_message())
    return {
        "compared": compared,
        "dictionary_annotation_missing": missing,
        "waiting_dictionary_review": waiting,
        "already_has_ai_result": already_done,
        "failed": failed,
        "total": total,
    }


def process_dictionary_summaries(payload: dict, job_id: str | None = None) -> dict:
    query = supabase.table("dictionary_entries").select("*").eq("summary_reviewed", False)
    if not payload.get("force"):
        query = query.eq("concise_summary_ai", "")
    if payload.get("quantifier_id"):
        query = query.eq("quantifier_id", payload["quantifier_id"])
    entries = query.order("created_at").limit(int(payload.get("limit", 1000))).execute().data or []
    done = 0
    for entry in entries:
        if not (entry.get("raw_annotation") or "").strip():
            continue
        quantifier = supabase.table("curriculum_quantifiers").select("classifier").eq(
            "id", entry["quantifier_id"]
        ).single().execute().data
        result = summarize_dictionary(entry["raw_annotation"], quantifier["classifier"])
        supabase.table("dictionary_entries").update({
            "concise_summary_ai": result["concise_summary"],
            "examples_ai_json": result["verified_examples"],
            "usage_rules_ai_json": {
                "uses": result["uses"],
                "conditions": result["usage_conditions"],
                "review_flags": result["review_flags"],
            },
        }).eq("id", entry["id"]).execute()
        done += 1
        if job_id:
            report_progress(job_id, progress=min(95, int(done / max(len(entries), 1) * 95)), message=f"词典摘要已整理 {done}/{len(entries)} 条")
    return {"summarized": done, "force": bool(payload.get("force"))}


def dispatch(job: dict) -> dict:
    kind = job["job_type"]
    payload = job.get("payload") or {}
    job_id = job.get("id")
    if kind == "ocr_document":
        return process_ocr_document(payload, job_id)
    if kind == "classify_candidates":
        return process_classification(payload, job_id)
    if kind == "compare_dictionary":
        return process_norm_comparison(payload, job_id)
    if kind == "summarize_dictionary":
        return process_dictionary_summaries(payload, job_id)
    raise ValueError(f"未知任务类型：{kind}")


def main() -> None:
    global supabase
    if not settings.supabase_url or not settings.supabase_secret_key:
        raise SystemExit("请先配置 backend/.env 的 SUPABASE_URL 与 SUPABASE_SECRET_KEY")
    if supabase is None:
        supabase = create_client(settings.supabase_url, settings.supabase_secret_key)
    print(f"Research worker started. PDF text mode: {settings.pdf_text_mode}; PP-StructureV3 OCR on {settings.paddle_device}.")
    while True:
        try:
            claimed = supabase.rpc("claim_next_job", {}).execute().data or []
            if not claimed:
                time.sleep(settings.worker_poll_seconds)
                continue
            job = claimed[0]
            print(f"Running job {job['id']} ({job['job_type']})")
            try:
                result = dispatch(job)
                if job_is_cancelled(job["id"]):
                    raise JobCancelled()
                update_job(
                    job["id"], status="succeeded", progress=100,
                    message=json.dumps(result, ensure_ascii=False),
                    finished_at=datetime.now(timezone.utc).isoformat(),
                )
            except JobCancelled:
                print(f"Job {job['id']} was stopped from the web UI.")
                update_job(job["id"], finished_at=datetime.now(timezone.utc).isoformat())
            except Exception as exc:
                if job_is_cancelled(job["id"]):
                    print(f"Job {job['id']} was stopped from the web UI.")
                    continue
                traceback.print_exc()
                update_job(
                    job["id"], status="failed", error_message=str(exc),
                    finished_at=datetime.now(timezone.utc).isoformat(),
                )
        except Exception:
            traceback.print_exc()
            time.sleep(max(5, settings.worker_poll_seconds))


if __name__ == "__main__":
    main()
