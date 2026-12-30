import Link from "next/link";
import { requireEditor } from "@/lib/auth";
import { loadUnitGroups, assignGroups, unitRank } from "@/lib/units";

type Search = { view?: string; norm?: string; src?: string };
const GRADES = ["一年级", "二年级", "三年级", "四年级", "五年级", "六年级"];
const SOURCES: [string, string][] = [["", "全部资料"], ["textbook", "课本"], ["activity_book", "活动本"], ["teacher_guide", "教师指南"]];
const VIEWS: [string, string][] = [["", "简要版（按年级）"], ["detail", "仔细版（按年级＋单元，单元已归并）"]];
const NORMS: [string, string][] = [["", "全部已确认量词"], ["yes", "规范"], ["no", "不规范"], ["pending", "规范待确认"]];

// One row of the table: a grade, or (仔细版) a grade's unit.
type Line = { grade: string; unit?: string; counts: Map<string, number>; total: number };

// Output table: how often each confirmed 量词 occurs per grade (or per unit), optionally only
// the occurrences whose 规范 judgement the researcher has confirmed as 规范／不规范.
export default async function ReportPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams; const { supabase } = await requireEditor();
  const { data: quantifiers } = await supabase.from("curriculum_quantifiers").select("classifier").eq("is_active", true).order("classifier");
  const rows: any[] = [];
  while (true) {
    let query = supabase.from("occurrence_candidates").select("document_id,grade,unit_name,classifier,pdf_page,source_type,norm_reviewed,dictionary_norm_final")
      .eq("is_active", true).eq("is_reviewed", true).eq("is_quantifier_final", true);
    if (sp.src) query = query.eq("source_type", sp.src);
    if (sp.norm === "yes") query = query.eq("norm_reviewed", true).eq("dictionary_norm_final", true);
    if (sp.norm === "no") query = query.eq("norm_reviewed", true).eq("dictionary_norm_final", false);
    if (sp.norm === "pending") query = query.eq("norm_reviewed", false);
    const { data, error } = await query.order("id").range(rows.length, rows.length + 999);
    if (error) return <p className="notice error">读取失败：{error.message}</p>;
    rows.push(...(data || []));
    if ((data || []).length < 1000) break;
  }

  const detail = sp.view === "detail";
  assignGroups(rows, await loadUnitGroups(supabase));
  const lines = new Map<string, Line>();
  for (const r of rows) {
    const key = detail ? `${r.grade}|${r.unit_group}` : r.grade;
    let line = lines.get(key);
    if (!line) lines.set(key, line = { grade: r.grade, unit: detail ? r.unit_group : undefined, counts: new Map(), total: 0 });
    line.counts.set(r.classifier, (line.counts.get(r.classifier) || 0) + 1);
    line.total += 1;
  }
  const gradeRank = (g: string) => { const i = GRADES.indexOf(g); return i < 0 ? 99 : i; };
  const ordered = [...lines.values()].sort((a, b) => gradeRank(a.grade) - gradeRank(b.grade) || unitRank(a.unit || "") - unitRank(b.unit || ""));

  const terms = (quantifiers || []).map((q: any) => q.classifier as string);
  const columnTotals = new Map(terms.map(t => [t, rows.filter(r => r.classifier === t).length]));
  const kinds = (line: Line) => [...line.counts.values()].filter(Boolean).length;

  const link = (changes: Partial<Search>) => {
    const merged: Record<string, string> = {};
    for (const [k, v] of Object.entries({ ...sp, ...changes })) if (v) merged[k] = String(v);
    return `?${new URLSearchParams(merged)}`;
  };
  const exportHref = (kind: string, extra: Record<string, string> = {}) =>
    `/api/export?${new URLSearchParams(Object.fromEntries(Object.entries({ kind, src: sp.src || "", norm: sp.norm || "", view: sp.view || "", ...extra }).filter(([, v]) => v)))}`;

  let previousGrade = "";
  return <section className="stack">
    <h1>量词出现统计</h1>
    <p className="muted">只统计<strong>人工确认是量词</strong>的出现次数。“规范／不规范”只计规范判断已人工确认的记录（与“规范版”一致）。</p>
    <div className="row"><span className="muted">资料：</span>{SOURCES.map(([v, label]) => <Link key={v} className={`chip ${(sp.src || "") === v ? "active" : ""}`} href={link({ src: v })}>{label}</Link>)}</div>
    <div className="row"><span className="muted">显示：</span>{VIEWS.map(([v, label]) => <Link key={v} className={`chip ${(sp.view || "") === v ? "active" : ""}`} href={link({ view: v })}>{label}</Link>)}</div>
    <div className="row"><span className="muted">规范：</span>{NORMS.map(([v, label]) => <Link key={v} className={`chip ${(sp.norm || "") === v ? "active" : ""} ${v}`} href={link({ norm: v })}>{label}</Link>)}
</div>
    <div className="row export-bar"><span className="muted">导出 Excel：</span>
      <a className="button small" href={exportHref("report")}>当前表格</a>
      <a className="button small secondary" href={exportHref("report", { view: detail ? "" : "detail" })}>{detail ? "简要版表格" : "仔细版表格"}</a>
      <a className="button small secondary" href={exportHref("detail", { view: "" })}>当前筛选的明细记录</a>
      <a className="button small secondary" href="/api/export?kind=progress">审核进度</a>
      <a className="button small secondary" href="/api/export?kind=all">⬇ 完整统计工作簿（全部表格）</a>
    </div>
    <div className="table-wrap"><table className="report-table"><thead><tr>
      <th>年级</th>{detail && <th>单元</th>}{terms.map(t => <th key={t} className="num">{t}</th>)}<th className="num">合计</th><th className="num">量词种数</th>
    </tr></thead><tbody>
      {ordered.map(l => {
        const first = l.grade !== previousGrade; previousGrade = l.grade;
        return <tr key={`${l.grade}|${l.unit || ""}`} className={detail && first ? "group-start" : ""}>
          <td>{detail && !first ? "" : l.grade}</td>{detail && <td>{l.unit}</td>}
          {terms.map(t => <td key={t} className="num">{l.counts.get(t) || <span className="zero">·</span>}</td>)}
          <td className="num"><strong>{l.total}</strong></td><td className="num">{kinds(l)}</td>
        </tr>;
      })}
      {!ordered.length && <tr><td colSpan={terms.length + 4} className="muted">没有符合条件的记录。</td></tr>}
    </tbody>{ordered.length > 0 && <tfoot><tr>
      <th>总计</th>{detail && <th></th>}{terms.map(t => <th key={t} className="num">{columnTotals.get(t) || <span className="zero">·</span>}</th>)}
      <th className="num">{rows.length}</th><th className="num">{terms.filter(t => columnTotals.get(t)).length}</th>
    </tr></tfoot>}</table></div>
  </section>;
}
