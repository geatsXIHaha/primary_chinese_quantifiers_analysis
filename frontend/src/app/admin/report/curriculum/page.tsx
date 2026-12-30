import Link from "next/link";
import { requireEditor } from "@/lib/auth";
import { loadAnalysisData } from "@/lib/analysis-data";
import { unitSequence, curriculumRows, curriculumSummary, notListedRows, CURRICULUM_HEADERS, NOT_LISTED_HEADERS } from "@/lib/analysis";

const TONE: Record<string, string> = { "✓": "ok", "单": "warn", "年": "warn", "应": "bad" };

// 课程对照: does each 应教 point in the curriculum list actually appear in the books?
export default async function CurriculumReportPage({ searchParams }: { searchParams: Promise<{ only?: string }> }) {
  const sp = await searchParams; const { supabase } = await requireEditor();
  const { grouped, rows, docs, terms, points } = await loadAnalysisData(supabase);
  const all = curriculumRows(rows, points, unitSequence(grouped, docs, "textbook"));
  const shown = sp.only ? all.filter(r => !String(r[10]).startsWith("✓")) : all;
  const summary = curriculumSummary(all);
  const notListed = notListedRows(rows, points, terms);
  return <section className="stack">
    <h1>课程对照：应教 vs 实际出现</h1>
    <p className="muted">以“教材量词”表中每个应教点（年级＋单元＋量词）对照课本、活动本、教师指南中<strong>人工确认是量词</strong>的出现。单元已归并（见“单元归并”）。状况以课本为准。</p>
    <div className="row export-bar"><span className="muted">导出 Excel：</span><a className="button small" href="/api/export?kind=curriculum">课程对照（3 个工作表）</a>
      <a className="button small secondary" href="/api/export?kind=all">⬇ 完整统计工作簿</a></div>
    <h2>摘要</h2>
    <div className="table-wrap"><table className="report-table"><thead><tr>{summary.headers.map(h => <th key={h} className={h === "年级" ? "" : "num"}>{h}</th>)}</tr></thead>
      <tbody>{summary.data.map(r => <tr key={String(r[0])}>{r.map((c, i) => i ? <td key={i} className="num">{c || <span className="zero">·</span>}</td> : <th key={i}>{c}</th>)}</tr>)}</tbody></table></div>
    <h2>应教点（{all.length}）</h2>
    <div className="row"><Link className={`chip ${sp.only ? "" : "active"}`} href="?">全部</Link><Link className={`chip ${sp.only ? "active" : ""}`} href="?only=problem">只看有问题的</Link></div>
    <div className="table-wrap"><table><thead><tr>{CURRICULUM_HEADERS.map(h => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{shown.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j === 10 ? `status-${TONE[String(c)[0]] || ""}` : ""}>{j === 2 ? <strong>{c}</strong> : c}</td>)}</tr>)}
      {!shown.length && <tr><td colSpan={11} className="muted">没有记录。</td></tr>}</tbody></table></div>
    <h2>出现但未列入课程（{notListed.length}）</h2>
    <p className="muted">课本某年级出现、但课程表没有为该年级列入的量词。</p>
    <div className="table-wrap"><table><thead><tr>{NOT_LISTED_HEADERS.map(h => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{notListed.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{j === 1 ? <strong>{c}</strong> : c}</td>)}</tr>)}</tbody></table></div>
  </section>;
}
