"""Extract every occurrence of target classifier strings from layout paragraphs."""
from __future__ import annotations
import hashlib, re
from typing import Any

# Line breaks inside a layout block are visual wrapping (poems, narrow columns), not sentence ends.
SENTENCE_END = "。！？!?；;…⋯"
CLOSING = "”’」』）)\"'"
PINYIN_TONES = re.compile(r"[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]")
HAN = re.compile(r"[一-鿿]")
# Sidebar cross-references such as "活动本 上册 5页 和 6页" printed next to the teacher box.
ACTIVITY_REF = re.compile(r"^活动本\s*[上下]册.*\d+\s*页", re.S)

# Blocks that are kept in ocr_pages but never searched for classifiers.
EXCLUDED_ROLES = {"teacher_note", "vocabulary", "page_number"}


def select_quantifiers(available: list[str], requested: Any = None) -> list[str]:
    """Validate an optional quantifier subset against the active dictionary."""
    active = list(dict.fromkeys(str(term).strip() for term in available if str(term).strip()))
    if requested is None:
        return active
    if not isinstance(requested, list) or not requested or any(
        not isinstance(term, str) or not term.strip() for term in requested
    ):
        raise ValueError("指定量词必须是非空的量词清单。")
    selected = {term.strip() for term in requested}
    unknown = selected.difference(active)
    if unknown:
        raise ValueError(f"指定量词未启用或不存在：{'、'.join(sorted(unknown))}")
    return [term for term in active if term in selected]


def _top(block: dict[str, Any]) -> float:
    ys = [p[1] for p in block.get("polygon") or [] if isinstance(p, (list, tuple)) and len(p) >= 2]
    return min(ys, default=0.0)


def tag_block_roles(blocks: list[dict[str, Any]], source_type: str) -> list[dict[str, Any]]:
    """Label each block so that only lesson content is searched for classifiers.

    teacher_note: teacher-edition textbooks put a 给老师的话 box at the bottom of the page; everything
    from that heading downwards is teacher commentary, not textbook language. Not applied to
    teacher guides, whose commentary is the corpus itself.
    vocabulary: 生字/写字 rows — single characters separated by spaces, or tone-marked pinyin.
    """
    note_top = None
    is_teacher_edition = source_type != "teacher_guide"
    if is_teacher_edition:
        tops = [_top(b) for b in blocks if "给老师的话" in str(b.get("text") or "")]
        note_top = min(tops) if tops else None
    for block in blocks:
        text = str(block.get("text") or "").strip()
        tokens = text.split()
        if str(block.get("category")) == "number" or (text.isdigit() and len(text) <= 3):
            role = "page_number"
        elif (note_top is not None and _top(block) >= note_top - 2) or (is_teacher_edition and ACTIVITY_REF.match(text)):
            role = "teacher_note"
        elif len(PINYIN_TONES.findall(text)) >= 3 or (
                len(tokens) >= 3 and sum(len(t) == 1 and bool(HAN.match(t)) for t in tokens) >= 0.8 * len(tokens)):
            role = "vocabulary"
        else:
            role = "content"
        block["role"] = role
    return blocks


def sentence_around(text: str, start: int, end: int) -> str:
    return sentence_with_offset(text, start, end)[0]


def sentence_with_offset(text: str, start: int, end: int) -> tuple[str, int]:
    """The sentence containing text[start:end], and where that match starts inside the sentence."""
    left = start
    while left > 0 and text[left - 1] not in SENTENCE_END:
        left -= 1
    # A closing quote right after the previous 。 belongs to the previous sentence.
    while left < start and text[left] in CLOSING:
        left += 1
    right = end
    while right < len(text) and text[right] not in SENTENCE_END:
        right += 1
    while right < len(text) and (text[right] in SENTENCE_END or text[right] in CLOSING):
        right += 1
    raw = text[left:right]
    value = raw.strip()
    if not value:
        return text.strip(), start - (len(text) - len(text.lstrip()))
    return value, start - left - (len(raw) - len(raw.lstrip()))


def block_text(block: dict[str, Any]) -> str:
    """Block text as searched: visual line breaks removed."""
    return re.sub(r"\s*\n\s*", "", str(block.get("text") or ""))


def find_occurrences(paragraphs: list[dict[str, Any]], quantifiers: list[str], document_id: str,
                     source_type: str, grade: str, page_number: int, unit_name: str,
                     ocr_run_id: str) -> list[dict[str, Any]]:
    rows=[]
    terms=sorted({str(x).strip() for x in quantifiers if str(x).strip()}, key=len, reverse=True)
    if not terms: return rows
    for block in paragraphs:
        if block.get("role") in EXCLUDED_ROLES: continue
        text=block_text(block)
        if not text: continue
        for term in terms:
            for match in re.finditer(re.escape(term), text):
                context,context_offset=sentence_with_offset(text,match.start(),match.end())
                # Keep each occurrence distinct even when the same quantifier appears twice in one paragraph.
                key_raw=f"{document_id}|{page_number}|{block.get('block_id','')}|{term}|{match.start()}|{text}"
                key=hashlib.sha256(key_raw.encode("utf-8")).hexdigest()
                rows.append({
                    "document_id":document_id,"ocr_run_id":ocr_run_id,"source_type":source_type,
                    "grade":grade,"unit_name":unit_name,"pdf_page":page_number,"classifier":term,
                    "block_id":str(block.get("block_id") or ""),"block_polygon":block.get("polygon") or [],
                    "char_offset":match.start(),"raw_context":context,"context_offset":context_offset,
                    "occurrence_key":key,"is_active":True
                })
    return rows
