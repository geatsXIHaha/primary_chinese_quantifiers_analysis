import { GRADES, SOURCES, fetchAll, confirmedQuery } from "@/lib/export";
import { loadUnitGroups, assignGroups } from "@/lib/units";
import { loadPoints } from "@/lib/analysis";

/** Everything the 课程对照 / 首现与复现 / 单元归并 pages need, read once. */
export async function loadAnalysisData(supabase: any) {
  const [grouped, { data: q }, { data: pts }, { data: docs }] = await Promise.all([
    loadUnitGroups(supabase),
    supabase.from("curriculum_quantifiers").select("classifier").eq("is_active", true).order("classifier"),
    supabase.from("curriculum_points").select("grade,unit_name,curriculum_quantifiers(classifier)"),
    supabase.from("documents").select("id,title,grade,source_type").neq("source_type", "dictionary"),
  ]);
  const rows = assignGroups(await fetchAll(confirmedQuery(supabase, undefined, "id,document_id,source_type,grade,unit_name,pdf_page,classifier")), grouped);
  const docList = [...(docs || [])].sort((a: any, b: any) =>
    SOURCES.findIndex(s => s[0] === a.source_type) - SOURCES.findIndex(s => s[0] === b.source_type) || GRADES.indexOf(a.grade) - GRADES.indexOf(b.grade));
  return { grouped, rows, docs: docList, terms: (q || []).map((x: any) => x.classifier as string), points: loadPoints(pts || []) };
}
