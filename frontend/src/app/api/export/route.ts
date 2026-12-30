import ExcelJS from "exceljs";
import { getSession } from "@/lib/auth";
import {
  GRADES, SOURCES, sourceLabel, fetchAll, confirmedQuery, filterNorm, addTable, addNotes, countMatrix, crossSourceRows,
  normSummary, NORM_AI_LABEL, DETAIL_HEADERS, detailRow, DETAIL_WIDTHS,
} from "@/lib/export";
import { loadUnitGroups, assignGroups, GroupedRange } from "@/lib/units";
import {
  unitSequence, recurrence, recurrenceRow, RECURRENCE_HEADERS, slotName, loadPoints, curriculumRows, CURRICULUM_HEADERS,
  notListedRows, NOT_LISTED_HEADERS, curriculumSummary,
} from "@/lib/analysis";

// GET /api/export?kind=…  → an .xlsx download.
//   all          完整统计工作簿 (every statistic, one sheet each)
//   report       the 量词统计 table as currently filtered (src, norm, view)
//   detail       confirmed 量词 rows with the 量词总汇 filters (src, q, doc, norm, nr)
//   norm         规范版 rows (src)
//   progress     审核进度 per document
//   curriculum   课程对照: 应教 vs 实际出现, 出现但未列入
//   recurrence   首现与复现 per source, with the unit-by-unit matrix
//   units        单元归并 (how every section was grouped)
const NORM_NAMES: Record<string, string> = { "": "全部已确认量词", yes: "规范", no: "不规范", pending: "规范待确认" };

export async function GET(request: Request) {
  const { supabase, user, role } = await getSession();
  if (!user) return new Response("请先登录", { status: 401 });
  if (!role || !["admin", "editor"].includes(role)) return new Response("没有权限", { status: 403 });

  const sp = new URL(request.url).searchParams;
  const kind = sp.get("kind") || "all";
  const src = sp.get("src") || "";
  if (src && !SOURCES.some(([s]) => s === src)) return new Response("未知资料类型", { status: 400 });
  const norm = sp.get("norm") || "";
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);

  try {
    const wb = new ExcelJS.Workbook();
    wb.creator = "量词研究系统"; wb.created = new Date();
    const { data: quantifiers } = await supabase.from("curriculum_quantifiers").select("classifier").eq("is_active", true).order("classifier");
    const terms = (quantifiers || []).map((q: any) => q.classifier as string);
    let fileName = "";
    const grouped = await loadUnitGroups(supabase);
    const load = async (build: () => any) => assignGroups(await fetchAll(build), grouped);
    const { data: docs } = await supabase.from("documents").select("id,title,grade,source_type").neq("source_type", "dictionary");
    const docList = [...(docs || [])].sort((a: any, b: any) => SOURCES.findIndex(s => s[0] === a.source_type) - SOURCES.findIndex(s => s[0] === b.source_type) || GRADES.indexOf(a.grade) - GRADES.indexOf(b.grade));
    const analysis = async (rows: any[]) => {
      const { data: pts } = await supabase.from("curriculum_points").select("grade,unit_name,curriculum_quantifiers(classifier)");
      return addAnalysis(wb, rows, terms, loadPoints(pts || []), grouped, docList);
    };

    if (kind === "report") {
      const detail = sp.get("view") === "detail";
      const rows = filterNorm(await load(confirmedQuery(supabase, src)), norm);
      addNotes(wb, [["内容", "量词出现统计"], ["资料", sourceLabel(src)], ["规范", NORM_NAMES[norm] ?? norm], ["显示", detail ? "仔细版（年级＋单元）" : "简要版（年级）"],
        ["统计规则", "只统计人工确认是量词的出现次数。规范／不规范只计规范判断已人工确认的记录。"], ["导出日期", today]]);
      const m = countMatrix(rows, terms, detail);
      addTable(wb, detail ? "按年级单元" : "按年级", m.headers, m.data, { totalRow: true });
      fileName = `量词统计_${sourceLabel(src)}_${NORM_NAMES[norm] ?? norm}_${detail ? "仔细版" : "简要版"}`;
    } else if (kind === "detail") {
      const q = sp.get("q"), doc = sp.get("doc"), aiNorm = sp.get("ainorm"), nr = sp.get("nr");
      let rows = await load(() => {
        let query = confirmedQuery(supabase, src)();
        if (q) query = query.eq("classifier", q);
        if (doc) query = query.eq("document_id", doc);
        return query;
      });
      if (aiNorm === "waiting") rows = rows.filter(r => ["needs_dictionary_review", "dictionary_annotation_missing"].includes(r.dictionary_norm_status));
      else if (aiNorm === "none") rows = rows.filter(r => !r.dictionary_norm_status || r.dictionary_norm_status === "not_run");
      else if (aiNorm) rows = rows.filter(r => r.dictionary_norm_status === aiNorm);
      if (nr === "pending") rows = rows.filter(r => !r.norm_reviewed);
      if (nr === "done") rows = rows.filter(r => r.norm_reviewed);
      rows = filterNorm(rows, norm);
      addNotes(wb, [["内容", "已确认量词明细"], ["资料", sourceLabel(src)], ["量词", q || "全部"], ["AI 规范建议筛选", aiNorm === "waiting" ? "待词典审核／无注释" : aiNorm === "none" ? "未对照" : aiNorm ? NORM_AI_LABEL[aiNorm] || aiNorm : "全部"],
        ["人工规范筛选", nr === "pending" ? "待确认规范" : nr === "done" ? "已确认规范" : NORM_NAMES[norm] || "全部"], ["记录数", String(rows.length)], ["导出日期", today]]);
      addTable(wb, "明细", DETAIL_HEADERS, rows.map(detailRow), { widths: DETAIL_WIDTHS });
      fileName = `量词明细_${sourceLabel(src)}${q ? "_" + q : ""}`;
    } else if (kind === "norm") {
      const rows = filterNorm(await load(confirmedQuery(supabase, src)), "yes");
      addNotes(wb, [["内容", "规范版：人工确认是量词，且规范判断人工确认为规范（TRUE）的记录"], ["资料", sourceLabel(src)], ["记录数", String(rows.length)], ["导出日期", today]]);
      addTable(wb, "规范版", DETAIL_HEADERS, rows.map(detailRow), { widths: DETAIL_WIDTHS });
      const m = countMatrix(rows, terms, false); addTable(wb, "规范版_按年级", m.headers, m.data, { totalRow: true });
      fileName = `规范版_${sourceLabel(src)}`;
    } else if (kind === "progress") {
      await addProgress(wb, supabase);
      fileName = "审核进度";
    } else if (kind === "curriculum" || kind === "recurrence" || kind === "units") {
      const rows = await load(confirmedQuery(supabase));
      const sheets = await analysis(rows);
      for (const name of wb.worksheets.map(w => w.name)) if (!sheets[kind].includes(name)) wb.removeWorksheet(wb.getWorksheet(name)!.id);
      fileName = { curriculum: "课程对照", recurrence: "首现与复现", units: "单元归并" }[kind];
    } else if (kind === "all") {
      const rows = await load(confirmedQuery(supabase));
      addNotes(wb, [
        ["内容", "量词研究完整统计工作簿"], ["导出日期", today],
        ["统计规则", "除“审核进度”外，所有工作表只统计人工确认是量词（is_reviewed 且 is_quantifier_final）的有效记录。"],
        ["规范／不规范", "只计规范判断已人工确认的记录；其余为“规范待确认”。AI 规范建议列为第五步 Kimi 的建议，未经人工确认。"],
        ["年级_*", "年级 × 量词 出现次数。合计＝该行出现次数；量词种数＝该行出现过的不同量词数目。"],
        ["单元_*", "年级＋单元 × 量词 出现次数（单元依教材页码顺序）。"],
        ["资料对照", "每个年级＋单元＋量词，在课本、活动本、教师指南中各出现几次，用于检查排版性（各资料是否教到同样的量词）。"],
        ["规范_按年级／规范_按量词", "规范判断的人工结果与 AI 建议分布。"],
        ["单元归并", "识字、语文乐园、深广、写作指引、学习评估等归入其前面的主单元；名称注明单元者（如 深广（单元一））归入该单元；前言及书末自习文章／深广（一）等另列。所有“单元”统计均按归并后的单元。"],
        ["课程对照", "课程（教材量词表）列明的每个应教点：课本、活动本、教师指南在该单元是否出现；以及课本中出现但该年级课程未列入的量词。"],
        ["首现复现_*", "每个量词在该资料中首次出现的年级单元、之后复现的单元数、复现覆盖率（首现后有出现的单元／首现后的单元总数）及最长间隔。复现矩阵_* 为量词 × 单元次数表。"],
        ["明细", "全部已确认量词记录，可用 Excel 筛选或数据透视表自行分析。"],
      ]);
      const all = countMatrix(rows, terms, false); addTable(wb, "年级_全部资料", all.headers, all.data, { totalRow: true });
      for (const [s, label] of SOURCES) { const m = countMatrix(rows.filter(r => r.source_type === s), terms, false); addTable(wb, `年级_${label}`, m.headers, m.data, { totalRow: true }); }
      for (const [s, label] of SOURCES) { const m = countMatrix(rows.filter(r => r.source_type === s), terms, true); addTable(wb, `单元_${label}`, m.headers, m.data, { totalRow: true }); }
      for (const [n, label] of [["yes", "规范"], ["no", "不规范"]]) { const m = countMatrix(filterNorm(rows, n), terms, false); addTable(wb, `年级_${label}`, m.headers, m.data, { totalRow: true }); }
      addTable(wb, "资料对照", ["年级", "单元", "量词", "课本", "活动本", "教师指南", "状况"], crossSourceRows(rows));
      // Grade-level comparison of the three books: one row per grade + 量词.
      const byGrade = crossSourceRows(rows.map(r => ({ ...r, unit_group: "（全年级）" }))).map(r => [r[0], ...r.slice(2)]);
      addTable(wb, "资料对照_年级", ["年级", "量词", "课本", "活动本", "教师指南", "状况"], byGrade);
      const g = normSummary(rows, r => r.grade, GRADES, "年级"); addTable(wb, "规范_按年级", g.headers, g.data, { totalRow: true });
      const t = normSummary(rows, r => r.classifier, terms, "量词"); addTable(wb, "规范_按量词", t.headers, t.data, { totalRow: true });
      const s = normSummary(rows, r => sourceLabel(r.source_type), SOURCES.map(x => x[1]), "资料"); addTable(wb, "规范_按资料", s.headers, s.data, { totalRow: true });
      await analysis(rows);
      await addProgress(wb, supabase);
      addTable(wb, "明细", DETAIL_HEADERS, rows.map(detailRow), { widths: DETAIL_WIDTHS });
      fileName = "量词研究_完整统计";
    } else {
      return new Response("未知导出类型", { status: 400 });
    }

    const buffer = await wb.xlsx.writeBuffer();
    const name = `${fileName}_${today}.xlsx`;
    return new Response(buffer as ArrayBuffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="export.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e: any) {
    return new Response(`导出失败：${e?.message || e}`, { status: 500 });
  }
}

/** 审核进度: candidates per document and how many have been confirmed either way. */
async function addProgress(wb: ExcelJS.Workbook, supabase: any) {
  const [{ data: docs }, rows] = await Promise.all([
    supabase.from("documents").select("id,title,grade,source_type").neq("source_type", "dictionary"),
    fetchAll(() => supabase.from("occurrence_candidates").select("document_id,is_reviewed,is_quantifier_final,is_quantifier_ai,norm_reviewed").eq("is_active", true).order("id")),
  ]);
  const data = (docs || []).map((d: any) => {
    const mine = rows.filter(r => r.document_id === d.id);
    const yes = mine.filter(r => r.is_reviewed && r.is_quantifier_final === true).length;
    const no = mine.filter(r => r.is_reviewed && r.is_quantifier_final === false).length;
    return { grade: d.grade, src: d.source_type, row: [d.title, sourceLabel(d.source_type), d.grade, mine.length, yes, no, mine.length - yes - no,
      mine.filter(r => !r.is_reviewed && r.is_quantifier_ai === true).length, mine.filter(r => !r.is_reviewed && r.is_quantifier_ai === null).length,
      mine.filter(r => r.is_reviewed && r.is_quantifier_final === true && r.norm_reviewed).length] };
  }).sort((a: any, b: any) => SOURCES.findIndex(s => s[0] === a.src) - SOURCES.findIndex(s => s[0] === b.src) || GRADES.indexOf(a.grade) - GRADES.indexOf(b.grade))
    .map((x: any) => x.row);
  addTable(wb, "审核进度", ["资料名称", "资料", "年级", "候选总数", "确认是量词", "确认不是量词", "未审核", "未审核中 AI 判为量词", "未审核中 AI 未分析", "规范已确认"], data);
}

/** Adds 单元归并, 课程对照 and 首现复现 sheets; returns which sheets belong to which export. */
function addAnalysis(wb: ExcelJS.Workbook, rows: any[], terms: string[], points: ReturnType<typeof loadPoints>, grouped: Map<string, GroupedRange[]>, docs: any[]) {
  const unitRows = docs.flatMap((d: any) => (grouped.get(d.id) || []).map(g => [sourceLabel(d.source_type), d.grade, d.title, g.unit_name, `${g.start_pdf_page}-${g.end_pdf_page}`, g.group, g.rule]));
  addTable(wb, "单元归并", ["资料", "年级", "资料名称", "原单元名", "PDF 页", "归入单元", "规则"], unitRows);

  const textbookSeq = unitSequence(grouped, docs, "textbook");
  const curr = curriculumRows(rows, points, textbookSeq);
  const sum = curriculumSummary(curr);
  addTable(wb, "课程对照_摘要", sum.headers, sum.data, { totalRow: true });
  addTable(wb, "课程对照_应教点", CURRICULUM_HEADERS, curr);
  addTable(wb, "课程对照_未列入", NOT_LISTED_HEADERS, notListedRows(rows, points, terms));

  const recurrenceSheets: string[] = [];
  for (const [s, label] of SOURCES) {
    const mine = rows.filter(r => r.source_type === s);
    if (!mine.length) continue;
    const seq = unitSequence(grouped, docs, s);
    const rec = recurrence(mine, seq, terms);
    addTable(wb, `首现复现_${label}`, RECURRENCE_HEADERS, rec.map(recurrenceRow));
    const ws = addTable(wb, `复现矩阵_${label}`, ["量词", ...seq.map(slotName), "合计"], rec.map(r => [r.term, ...r.counts.map(c => c || ""), r.total]));
    ws.getRow(1).height = 60; ws.getRow(1).alignment = { textRotation: 90, vertical: "bottom", horizontal: "center" };
    for (let c = 2; c <= seq.length + 1; c++) ws.getColumn(c).width = 4;
    recurrenceSheets.push(`首现复现_${label}`, `复现矩阵_${label}`);
  }
  return { units: ["单元归并"], curriculum: ["课程对照_摘要", "课程对照_应教点", "课程对照_未列入"], recurrence: recurrenceSheets } as Record<string, string[]>;
}
