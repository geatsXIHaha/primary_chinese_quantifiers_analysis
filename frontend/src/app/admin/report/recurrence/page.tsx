import Link from "next/link";
import { requireEditor } from "@/lib/auth";
import { loadAnalysisData } from "@/lib/analysis-data";
import { SOURCES } from "@/lib/export";
import { unitSequence, recurrence, recurrenceRow, RECURRENCE_HEADERS } from "@/lib/analysis";

// 首现与复现: where each 量词 first appears and how often later units bring it back.
export default async function RecurrencePage({ searchParams }: { searchParams: Promise<{ src?: string }> }) {
  const sp = await searchParams; const src = SOURCES.some(s => s[0] === sp.src) ? sp.src! : "textbook";
  const { supabase } = await requireEditor();
  const { grouped, rows, docs, terms } = await loadAnalysisData(supabase);
  const seq = unitSequence(grouped, docs, src);
  const rec = recurrence(rows.filter(r => r.source_type === src), seq, terms).sort((a, b) => b.units - a.units || b.total - a.total);
  return <section className="stack">
    <h1>首现与复现</h1>
    <p className="muted">按教学顺序（一年级第一单元 → 六年级最后一个单元）排列该资料的 {seq.length} 个主单元。<strong>复现覆盖率</strong>＝首现之后有出现的单元数 ÷ 首现之后的单元总数；<strong>最长间隔</strong>＝两次出现之间相隔的单元数。前言、书末附录不计入单元序列（列为“单元以外次数”）。</p>
    <div className="row"><span className="muted">资料：</span>{SOURCES.map(([v, label]) => <Link key={v} className={`chip ${src === v ? "active" : ""}`} href={`?src=${v}`}>{label}</Link>)}
      <span style={{ marginLeft: "auto" }} /><a className="button small" href="/api/export?kind=recurrence">导出 Excel（含量词 × 单元矩阵）</a></div>
    <div className="table-wrap"><table className="report-table"><thead><tr>{RECURRENCE_HEADERS.map(h => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rec.map(r => <tr key={r.term} style={{ opacity: r.total ? 1 : 0.5 }}>{recurrenceRow(r).map((c, i) => <td key={i} className={typeof c === "number" ? "num" : ""}>{i === 0 ? <strong>{c}</strong> : c}</td>)}</tr>)}</tbody></table></div>
    <h2>量词 × 单元（出现次数）</h2>
    <div className="table-wrap"><table className="report-table matrix"><thead><tr><th>量词</th>{seq.map(s => <th key={s.grade + s.unit} title={`${s.grade} ${s.unit}`}>{s.grade[0]}<br />{s.unit.replace(/第|单元/g, "")}</th>)}</tr></thead>
      <tbody>{rec.filter(r => r.total).map(r => <tr key={r.term}><th>{r.term}</th>{r.counts.map((c, i) => <td key={i} className={c ? "hit" : "zero"}>{c || "·"}</td>)}</tr>)}</tbody></table></div>
  </section>;
}
