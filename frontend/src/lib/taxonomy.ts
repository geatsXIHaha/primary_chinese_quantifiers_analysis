// 《华文》教材量词语法知识 — keep in sync with backend/llm/taxonomy.py.
export const TAXONOMY: Record<string, Record<string, string[]>> = {
  名量词: {
    个体量词: [], 集合量词: ["定量词", "不定量词"], 部分量词: [], 专职量词: [],
    借用名量词: [], 临时名量: [], 度量衡量: ["市制单位量", "公制单位量", "外来单位量", "古代单位量"],
  },
  动量词: { 专用动量: [], 借用动量: [] },
  兼职量词: {},
  复合量词: { 组合类: [], 选择类: [] },
};
export const SEMANTIC_COLORS = ["形象色彩", "情态色彩", "格调色彩"];
export const NA = "不适用", TBD = "待核实";

/** Options for the next level given the levels above; [] means that level does not apply. */
export function level2Options(level1: string): string[] {
  return Object.keys(TAXONOMY[level1] || {});
}
export function level3Options(level1: string, level2: string): string[] {
  return TAXONOMY[level1]?.[level2] || [];
}

/** Returns an error message when the combination is outside the system, otherwise null. */
export function checkClassification(l1: string, l2: string, l3: string, colors: string[]): string | null {
  const open = ["", TBD];
  if (!(l1 in TAXONOMY) && !open.includes(l1) && l1 !== NA) return `一级分类“${l1}”不在本研究体系内。`;
  const subs = TAXONOMY[l1];
  if (!subs || !Object.keys(subs).length) {
    if (![...open, NA].includes(l2) || ![...open, NA].includes(l3)) return `${l1 || "未定的一级分类"}下不能选择二、三级分类。`;
  } else {
    if (!(l2 in subs) && !open.includes(l2)) return `“${l2}”不是${l1}的二级分类。`;
    const thirds = subs[l2];
    if (thirds && !thirds.length && ![...open, NA].includes(l3)) return `${l2}没有三级分类。`;
    if (thirds?.length && !thirds.includes(l3) && !open.includes(l3)) return `“${l3}”不是${l2}的三级分类。`;
    if (!thirds && ![...open, NA].includes(l3)) return "请先选择二级分类。";
  }
  const bad = colors.filter(c => !SEMANTIC_COLORS.includes(c));
  return bad.length ? `语义特色只能是 ${SEMANTIC_COLORS.join("、")}。` : null;
}
