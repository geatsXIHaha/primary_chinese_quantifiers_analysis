import { GRADES, gradeRank } from "@/lib/export";
import { GroupedRange, mainUnit, unitRank, PREFACE, APPENDIX, UNLABELLED } from "@/lib/units";

// Curriculum comparison (课程对照) and first appearance / recurrence (首现与复现).
// Rows are confirmed 是量词 occurrences that already carry unit_group (see assignGroups).

type Row = { source_type: string; grade: string; unit_group: string; classifier: string };
export type Slot = { grade: string; unit: string };
const key = (grade: string, unit: string) => `${grade}|${unit}`;
export const slotName = (s: Slot) => `${s.grade} ${s.unit}`;

/** The main units of one source's books in teaching order (一年级 第一单元 … 六年级 第四单元). */
export function unitSequence(grouped: Map<string, GroupedRange[]>, docs: any[], source: string): Slot[] {
  const seen = new Set<string>(); const slots: Slot[] = [];
  for (const d of docs.filter(d => d.source_type === source)) {
    for (const g of grouped.get(d.id) || []) {
      if ([PREFACE, APPENDIX, UNLABELLED].includes(g.group) || !mainUnit(g.group)) continue;
      const k = key(d.grade, g.group);
      if (!seen.has(k)) { seen.add(k); slots.push({ grade: d.grade, unit: g.group }); }
    }
  }
  return slots.sort((a, b) => gradeRank(a.grade) - gradeRank(b.grade) || unitRank(a.unit) - unitRank(b.unit));
}

export type Recurrence = {
  term: string; total: number; units: number; grades: string[]; first: string; last: string;
  recurUnits: number; afterFirst: number; coverage: string; maxGap: number | null; outside: number; pattern: string; counts: number[];
};

/** 首现与复现 for each 量词 within one source's unit sequence. */
export function recurrence(rows: Row[], seq: Slot[], terms: string[]): Recurrence[] {
  const index = new Map(seq.map((s, i) => [key(s.grade, s.unit), i]));
  return terms.map(term => {
    const mine = rows.filter(r => r.classifier === term);
    const counts = seq.map(() => 0); let outside = 0;
    for (const r of mine) { const i = index.get(key(r.grade, r.unit_group)); if (i === undefined) outside++; else counts[i]++; }
    const present = counts.flatMap((c, i) => (c ? [i] : []));
    const grades = GRADES.filter(g => present.some(i => seq[i].grade === g));
    if (!present.length) return { term, total: mine.length, units: 0, grades: [], first: "—", last: "—", recurUnits: 0, afterFirst: 0, coverage: "—", maxGap: null, outside, counts,
      pattern: mine.length ? "只出现在单元以外（前言／附录）" : "未出现" };
    const afterFirst = seq.length - present[0] - 1;
    const gaps = present.slice(1).map((p, i) => p - present[i] - 1);
    const pattern = present.length === 1 ? "只出现在一个单元" : grades.length === 1 ? "只在一个年级复现" : `跨 ${grades.length} 个年级复现`;
    return {
      term, total: mine.length, units: present.length, grades, first: slotName(seq[present[0]]), last: slotName(seq[present[present.length - 1]]),
      recurUnits: present.length - 1, afterFirst, coverage: afterFirst ? `${Math.round((present.length - 1) / afterFirst * 1000) / 10}%` : "—",
      maxGap: gaps.length ? Math.max(...gaps) : null, outside, pattern, counts,
    };
  });
}

export type CurriculumPoint = { grade: string; unit: string; term: string; rawUnit: string };

export function loadPoints(data: any[]): CurriculumPoint[] {
  return (data || []).filter((p: any) => p.curriculum_quantifiers?.classifier).map((p: any) => ({
    grade: p.grade, rawUnit: p.unit_name, unit: mainUnit(p.unit_name) || p.unit_name, term: p.curriculum_quantifiers.classifier,
  })).sort((a, b) => gradeRank(a.grade) - gradeRank(b.grade) || unitRank(a.unit) - unitRank(b.unit) || a.term.localeCompare(b.term));
}

export const CURRICULUM_HEADERS = ["年级", "应教单元", "量词", "课本：该单元", "活动本：该单元", "教师指南：该单元", "课本：该年级合计", "课本：该年级出现的单元",
  "课本首现", "首现与应教年级", "状况"];

/** 应教 vs 实际: one row per curriculum point. */
export function curriculumRows(rows: Row[], points: CurriculumPoint[], textbookSeq: Slot[]) {
  const order = new Map(textbookSeq.map((s, i) => [key(s.grade, s.unit), i]));
  const tb = rows.filter(r => r.source_type === "textbook");
  return points.map(p => {
    const inUnit = (src: string) => rows.filter(r => r.source_type === src && r.grade === p.grade && r.unit_group === p.unit && r.classifier === p.term).length;
    const inGrade = tb.filter(r => r.grade === p.grade && r.classifier === p.term);
    const units = [...new Set(inGrade.map(r => r.unit_group))].sort((a, b) => unitRank(a) - unitRank(b));
    const all = tb.filter(r => r.classifier === p.term)
      .sort((a, b) => (order.get(key(a.grade, a.unit_group)) ?? 1e6 + gradeRank(a.grade)) - (order.get(key(b.grade, b.unit_group)) ?? 1e6 + gradeRank(b.grade)));
    const first = all[0];
    const relation = !first ? "—" : first.grade === p.grade ? "同年级" : gradeRank(first.grade) < gradeRank(p.grade) ? `提前（${first.grade}已出现）` : `延后（${first.grade}才出现）`;
    const here = inUnit("textbook");
    const status = here ? "✓ 应教单元有出现" : inGrade.length ? "单元错位：本年级其他单元出现" : first ? "年级错位：本年级未出现" : "应教未出现：课本中从未出现";
    return [p.grade, p.unit, p.term, here, inUnit("activity_book"), inUnit("teacher_guide"), inGrade.length, units.join("、") || "—",
      first ? `${first.grade} ${first.unit_group}` : "—", relation, status];
  });
}

export const NOT_LISTED_HEADERS = ["年级", "量词", "课本出现次数", "课本出现的单元", "活动本次数", "教师指南次数", "课程中列于"];

/** 出现但未列入: a 量词 found in a grade's 课本 with no curriculum point for that grade. */
export function notListedRows(rows: Row[], points: CurriculumPoint[], terms: string[]) {
  const out: any[][] = [];
  for (const grade of GRADES) for (const term of terms) {
    const tb = rows.filter(r => r.source_type === "textbook" && r.grade === grade && r.classifier === term);
    if (!tb.length || points.some(p => p.grade === grade && p.term === term)) continue;
    const listed = points.filter(p => p.term === term).map(p => `${p.grade} ${p.unit}`);
    out.push([grade, term, tb.length, [...new Set(tb.map(r => r.unit_group))].sort((a, b) => unitRank(a) - unitRank(b)).join("、"),
      rows.filter(r => r.source_type === "activity_book" && r.grade === grade && r.classifier === term).length,
      rows.filter(r => r.source_type === "teacher_guide" && r.grade === grade && r.classifier === term).length,
      listed.join("、") || "（任何年级都未列入）"]);
  }
  return out;
}

/** Count of curriculum points per grade and status. */
export function curriculumSummary(currRows: any[][]) {
  const statuses = ["✓ 应教单元有出现", "单元错位：本年级其他单元出现", "年级错位：本年级未出现", "应教未出现：课本中从未出现"];
  const headers = ["年级", "应教点数", ...statuses];
  const data = GRADES.map(g => { const mine = currRows.filter(r => r[0] === g); return [g, mine.length, ...statuses.map(s => mine.filter(r => r[10] === s).length)]; })
    .filter(r => r[1]);
  data.push(["总计", currRows.length, ...statuses.map(s => currRows.filter(r => r[10] === s).length)]);
  return { headers, data };
}

export const RECURRENCE_HEADERS = ["量词", "总次数", "出现单元数", "出现年级", "首现", "末次出现", "首现后复现单元数", "首现后单元数", "复现覆盖率",
  "最长间隔（单元）", "单元以外次数", "类型"];
export const recurrenceRow = (r: Recurrence) => [r.term, r.total, r.units, r.grades.join("、") || "—", r.first, r.last, r.recurUnits, r.afterFirst, r.coverage,
  r.maxGap ?? "—", r.outside, r.pattern];
