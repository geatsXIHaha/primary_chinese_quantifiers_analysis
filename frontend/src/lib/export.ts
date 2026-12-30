import ExcelJS from "exceljs";
import { unitRank, UNLABELLED } from "@/lib/units";

// Shared helpers for the Excel (.xlsx) downloads served by /api/export.

export const GRADES = ["一年级", "二年级", "三年级", "四年级", "五年级", "六年级"];
export const SOURCES: [string, string][] = [["textbook", "课本"], ["activity_book", "活动本"], ["teacher_guide", "教师指南"]];
export const sourceLabel = (s: string) => SOURCES.find(x => x[0] === s)?.[1] || s || "全部资料";
export const NORM_AI_LABEL: Record<string, string> = {
  supported: "符合", conditional: "有条件符合", explicit_mismatch: "明确不符", not_specified: "词典未说明",
  needs_dictionary_review: "待词典审核", dictionary_annotation_missing: "无词典注释", not_run: "未对照",
};
export const normAiLabel = (s: string | null) => NORM_AI_LABEL[s || "not_run"] || s || "未对照";
export const normFinalLabel = (r: any) => !r.norm_reviewed ? "规范待确认" : r.dictionary_norm_final ? "规范" : "不规范";
export const gradeRank = (g: string) => { const i = GRADES.indexOf(g); return i < 0 ? 99 : i; };

/** Reads every row of a query in pages of 1000 (Supabase's per-request limit). */
export async function fetchAll(build: () => any): Promise<any[]> {
  const rows: any[] = [];
  while (true) {
    const { data, error } = await build().range(rows.length, rows.length + 999);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if ((data || []).length < 1000) return rows;
  }
}

export const DETAIL_COLUMNS = "id,source_type,grade,unit_name,pdf_page,printed_page,classifier,headword_final,collocation_final,sentence_final,raw_context,"
  + "quantifier_level1_final,quantifier_level2_final,quantifier_level3_final,semantic_domain_final,semantic_subdomain_final,semantic_detail_final,"
  + "semantic_color_final,construction_type_final,quantifier_reason_final,review_note,reviewed_at,dictionary_norm_status,dictionary_norm_reason_ai,"
  + "dictionary_norm_conditions_ai,dictionary_evidence_text,dictionary_evidence_page,norm_reviewed,dictionary_norm_final,norm_reviewed_at,norm_review_note,"
  + "llm_warning,document_id";

/** Every occurrence the researcher confirmed as 是量词 (optionally one source). */
export function confirmedQuery(supabase: any, src?: string, columns = DETAIL_COLUMNS) {
  return () => {
    let q = supabase.from("occurrence_candidates").select(columns)
      .eq("is_active", true).eq("is_reviewed", true).eq("is_quantifier_final", true);
    if (src) q = q.eq("source_type", src);
    return q.order("grade").order("pdf_page").order("id");
  };
}

export function filterNorm(rows: any[], norm?: string) {
  if (norm === "yes") return rows.filter(r => r.norm_reviewed && r.dictionary_norm_final === true);
  if (norm === "no") return rows.filter(r => r.norm_reviewed && r.dictionary_norm_final === false);
  if (norm === "pending") return rows.filter(r => !r.norm_reviewed);
  return rows;
}

// ---------- workbook building ----------

const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEF7" } };
const TOTAL_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F4F6" } };

/** Adds a sheet with a bold frozen header row, autofilter and sensible widths. */
export function addTable(wb: ExcelJS.Workbook, name: string, headers: string[], rows: any[][], opts: { widths?: Record<string, number>; totalRow?: boolean } = {}) {
  const ws = wb.addWorksheet(name.slice(0, 31));
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  const header = ws.getRow(1);
  header.font = { bold: true }; header.fill = HEADER_FILL; header.alignment = { vertical: "middle", wrapText: true };
  ws.views = [{ state: "frozen", ySplit: 1, xSplit: Math.min(2, headers.length - 1) }];
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
  headers.forEach((h, i) => {
    const longest = Math.max(h.length * 2, ...rows.slice(0, 300).map(r => String(r[i] ?? "").length * 1.6));
    ws.getColumn(i + 1).width = opts.widths?.[h] ?? Math.min(60, Math.max(6, Math.ceil(longest) + 2));
  });
  if (opts.totalRow && rows.length) { const last = ws.getRow(rows.length + 1); last.font = { bold: true }; last.fill = TOTAL_FILL; }
  return ws;
}

export function addNotes(wb: ExcelJS.Workbook, lines: [string, string][]) {
  const ws = wb.addWorksheet("说明");
  lines.forEach(([k, v]) => ws.addRow([k, v]));
  ws.getColumn(1).width = 18; ws.getColumn(2).width = 90; ws.getColumn(1).font = { bold: true };
  ws.getColumn(2).alignment = { wrapText: true, vertical: "top" };
  return ws;
}

/** Grade × 量词 (or grade + unit × 量词) count matrix, with 合计, 量词种数 and a 总计 row. */
export function countMatrix(rows: any[], terms: string[], detail: boolean): { headers: string[]; data: any[][] } {
  type Line = { grade: string; unit: string; counts: Map<string, number>; total: number };
  const lines = new Map<string, Line>();
  for (const r of rows) {
    const unit = r.unit_group || r.unit_name || UNLABELLED;
    const key = detail ? `${r.grade}|${unit}` : r.grade;
    let line = lines.get(key);
    if (!line) lines.set(key, line = { grade: r.grade, unit, counts: new Map(), total: 0 });
    line.counts.set(r.classifier, (line.counts.get(r.classifier) || 0) + 1);
    line.total += 1;
  }
  const ordered = [...lines.values()].sort((a, b) => gradeRank(a.grade) - gradeRank(b.grade) || unitRank(a.unit) - unitRank(b.unit) || a.unit.localeCompare(b.unit));
  const headers = ["年级", ...(detail ? ["单元"] : []), ...terms, "合计", "量词种数"];
  const data = ordered.map(l => [l.grade, ...(detail ? [l.unit] : []), ...terms.map(t => l.counts.get(t) || 0), l.total, [...l.counts.values()].filter(Boolean).length]);
  const col = new Map(terms.map(t => [t, rows.filter(r => r.classifier === t).length]));
  if (rows.length) data.push(["总计", ...(detail ? [""] : []), ...terms.map(t => col.get(t) || 0), rows.length, terms.filter(t => col.get(t)).length]);
  return { headers, data };
}

/** Long format for 排版性: one row per grade + unit + 量词, with counts in each book side by side. */
export function crossSourceRows(rows: any[]): any[][] {
  const map = new Map<string, { grade: string; unit: string; term: string; c: Record<string, number> }>();
  for (const r of rows) {
    const unit = r.unit_group || r.unit_name || UNLABELLED;
    const key = `${r.grade}|${unit}|${r.classifier}`;
    let e = map.get(key);
    if (!e) map.set(key, e = { grade: r.grade, unit, term: r.classifier, c: {} });
    e.c[r.source_type] = (e.c[r.source_type] || 0) + 1;
  }
  return [...map.values()]
    .sort((a, b) => gradeRank(a.grade) - gradeRank(b.grade) || unitRank(a.unit) - unitRank(b.unit) || a.unit.localeCompare(b.unit) || a.term.localeCompare(b.term))
    .map(e => {
      const [t, a, g] = SOURCES.map(([s]) => e.c[s] || 0);
      const missing = SOURCES.filter(([s]) => !e.c[s]).map(([, l]) => l);
      return [e.grade, e.unit, e.term, t, a, g, missing.length ? "缺：" + missing.join("、") : "三者都有"];
    });
}

/** 规范 summary per key (grade or 量词). */
export function normSummary(rows: any[], keyOf: (r: any) => string, keys: string[], label: string) {
  const aiKeys = ["supported", "conditional", "explicit_mismatch", "not_specified", "needs_dictionary_review", "dictionary_annotation_missing", "not_run"];
  const headers = [label, "已确认量词", "规范（人工）", "不规范（人工）", "规范待确认", "规范比例（已确认规范判断中）", ...aiKeys.map(k => `AI：${NORM_AI_LABEL[k]}`)];
  const line = (subset: any[], name: string) => {
    const yes = subset.filter(r => r.norm_reviewed && r.dictionary_norm_final === true).length;
    const no = subset.filter(r => r.norm_reviewed && r.dictionary_norm_final === false).length;
    return [name, subset.length, yes, no, subset.length - yes - no, yes + no ? `${Math.round(yes / (yes + no) * 1000) / 10}%` : "—",
      ...aiKeys.map(k => subset.filter(r => (r.dictionary_norm_status || "not_run") === k).length)];
  };
  const data = keys.map(k => line(rows.filter(r => keyOf(r) === k), k)).filter(r => r[1]);
  if (rows.length) data.push(line(rows, "总计"));
  return { headers, data };
}

export const DETAIL_HEADERS = ["资料", "年级", "单元（归并）", "原单元名", "PDF 页", "印刷页", "量词", "中心语", "搭配", "句子", "OCR 原文",
  "量词分类一", "量词分类二", "量词分类三", "语义领域", "语义次领域", "语义细项", "语义色彩", "结构类型", "判断理由", "审核备注", "审核时间",
  "AI 规范建议", "AI 规范理由", "AI 适用条件", "词典证据", "词典页码", "人工规范", "规范确认时间", "规范备注", "LLM 提醒", "记录 ID"];

export function detailRow(r: any) {
  return [sourceLabel(r.source_type), r.grade, r.unit_group || "", r.unit_name, r.pdf_page, r.printed_page, r.classifier, r.headword_final, r.collocation_final,
    r.sentence_final, r.raw_context, r.quantifier_level1_final, r.quantifier_level2_final, r.quantifier_level3_final, r.semantic_domain_final,
    r.semantic_subdomain_final, r.semantic_detail_final, (r.semantic_color_final || []).join("、"), r.construction_type_final, r.quantifier_reason_final,
    r.review_note, (r.reviewed_at || "").slice(0, 19).replace("T", " "), normAiLabel(r.dictionary_norm_status), r.dictionary_norm_reason_ai,
    r.dictionary_norm_conditions_ai, r.dictionary_evidence_text, r.dictionary_evidence_page, normFinalLabel(r),
    (r.norm_reviewed_at || "").slice(0, 19).replace("T", " "), r.norm_review_note, r.llm_warning, r.id];
}
export const DETAIL_WIDTHS: Record<string, number> = { "句子": 50, "OCR 原文": 50, "AI 规范理由": 50, "词典证据": 50, "判断理由": 40, "记录 ID": 38 };
