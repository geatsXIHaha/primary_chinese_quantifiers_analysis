// 单元归并: every section of a book (识字, 语文乐园, 深广, 写作指引, 学习评估 …) is grouped under a main unit,
// so 课本, 活动本 and 教师指南 can be compared unit by unit.
//
// Rules, applied per document in page order:
//   1. A main unit (第X单元 / 单元X) is its own group, with the name normalised to 第X单元.
//   2. A section that names its unit, e.g. 深广（单元一）, joins that unit wherever it is printed.
//   3. 前言 is kept apart (PREFACE); back-matter such as 自习文章 and 深广（一） goes to APPENDIX.
//   4. Any other section joins the main unit before it, or the first unit if it comes before every unit.

export const PREFACE = "前言（不计入单元）";
export const APPENDIX = "附录（不属任何单元）";
export const UNLABELLED = "单元未标注";
const CN = "一二三四五六七八九";

export function cnNum(s: string): number {
  if (/^\d+$/.test(s)) return Number(s);
  if (!s.includes("十")) return CN.indexOf(s) + 1;
  const [a, b] = s.split("十");
  return (a ? CN.indexOf(a) + 1 : 1) * 10 + (b ? CN.indexOf(b) + 1 : 0);
}
export function numCn(n: number): string {
  if (n < 10) return CN[n - 1];
  const tens = Math.floor(n / 10), ones = n % 10;
  return (tens > 1 ? CN[tens - 1] : "") + "十" + (ones ? CN[ones - 1] : "");
}
export const unitLabel = (n: number) => `第${numCn(n)}单元`;

const NUM = "[一二三四五六七八九十\\d]+";
const MAIN = new RegExp(`^(?:第(${NUM})单元|单元(${NUM}))$`);
const LINKED = new RegExp(`[（(]单元(${NUM})[）)]`);
const BACK_MATTER = new RegExp(`自习文章|阅读小先锋|^深广[（(]${NUM}[）)]$`);

/** 第X单元 for a main unit name (第三单元, 单元三, 单元 三), else null. */
export function mainUnit(name: string | null | undefined): string | null {
  const m = (name || "").replace(/\s/g, "").match(MAIN);
  if (!m) return null;
  const n = cnNum(m[1] || m[2]);
  return n > 0 ? unitLabel(n) : null;
}

/** Sort key for a group: unit number; 前言 first; 附录 and 未标注 last. */
export function unitRank(group: string): number {
  if (group === PREFACE) return 0;
  const m = group.match(MAIN);
  if (m) return cnNum(m[1] || m[2]);
  return group === APPENDIX ? 900 : 950;
}

export type Range = { document_id: string; unit_name: string; start_pdf_page: number; end_pdf_page: number };
export type GroupedRange = Range & { group: string; rule: string };

/** Applies the rules above to one document's ranges. */
export function groupRanges(ranges: Range[]): GroupedRange[] {
  const sorted = [...ranges].sort((a, b) => a.start_pdf_page - b.start_pdf_page);
  const firstMain = sorted.map(r => mainUnit(r.unit_name)).find(Boolean) || UNLABELLED;
  let current: string | null = null;
  return sorted.map(r => {
    const name = r.unit_name.replace(/\s/g, "");
    const main = mainUnit(name);
    if (main) { current = main; return { ...r, group: main, rule: "主单元" }; }
    const linked = name.match(LINKED);
    if (linked) return { ...r, group: unitLabel(cnNum(linked[1])), rule: "名称注明单元" };
    if (name.includes("前言")) return { ...r, group: PREFACE, rule: "前言" };
    if (BACK_MATTER.test(name)) return { ...r, group: APPENDIX, rule: "书末附录" };
    if (current) return { ...r, group: current, rule: "归入前一单元" };
    return { ...r, group: firstMain, rule: "归入第一个单元" };
  });
}

/** Loads every document's ranges and groups them. */
export async function loadUnitGroups(supabase: any) {
  const { data, error } = await supabase.from("textbook_unit_ranges").select("document_id,unit_name,start_pdf_page,end_pdf_page").limit(5000);
  if (error) throw new Error(error.message);
  const byDoc = new Map<string, Range[]>();
  for (const r of data || []) { if (!byDoc.has(r.document_id)) byDoc.set(r.document_id, []); byDoc.get(r.document_id)!.push(r); }
  const grouped = new Map<string, GroupedRange[]>();
  for (const [doc, ranges] of byDoc) grouped.set(doc, groupRanges(ranges));
  return grouped;
}

/** Sets row.unit_group on occurrence rows (needs document_id, pdf_page, unit_name). */
export function assignGroups<T extends { document_id: string; pdf_page: number; unit_name: string | null }>(rows: T[], grouped: Map<string, GroupedRange[]>) {
  for (const r of rows as (T & { unit_group: string })[]) {
    const hit = grouped.get(r.document_id)?.find(g => r.pdf_page >= g.start_pdf_page && r.pdf_page <= g.end_pdf_page);
    r.unit_group = hit?.group ?? mainUnit(r.unit_name) ?? (r.unit_name ? r.unit_name : UNLABELLED);
  }
  return rows as (T & { unit_group: string })[];
}
