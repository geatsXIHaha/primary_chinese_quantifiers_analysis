import Link from "next/link";
import { requireEditor } from "@/lib/auth";
import { loadAnalysisData } from "@/lib/analysis-data";
import { sourceLabel } from "@/lib/export";

// 单元归并: shows how every section of every book was grouped, so the researcher can check it.
export default async function UnitGroupsPage({ searchParams }: { searchParams: Promise<{ doc?: string }> }) {
  const sp = await searchParams; const { supabase } = await requireEditor();
  const { grouped, rows, docs } = await loadAnalysisData(supabase);
  const shown = docs.filter((d: any) => !sp.doc || d.id === sp.doc);
  return <section className="stack">
    <h1>单元归并</h1>
    <p className="muted">每个主单元（第X单元／单元X）自成一组；识字、语文乐园、深广课文、写作指引、学习评估等归入<strong>前面</strong>的主单元（在第一单元之前的归入第一单元）；名称注明单元者（如 深广（单元一））归入该单元；前言另列；书末的自习文章、深广（一）等列为附录。要修改，请到“资料与 OCR”修改该资料的单元页码。</p>
    <div className="row"><Link className={`chip ${sp.doc ? "" : "active"}`} href="?">全部资料</Link>
      {docs.map((d: any) => <Link key={d.id} className={`chip ${sp.doc === d.id ? "active" : ""}`} href={`?doc=${d.id}`}>{d.title}</Link>)}
      <a className="button small" style={{ marginLeft: "auto" }} href="/api/export?kind=units">导出 Excel</a></div>
    {shown.map((d: any) => {
      const ranges = grouped.get(d.id) || [];
      const count = (s: number, e: number) => rows.filter(r => r.document_id === d.id && r.pdf_page >= s && r.pdf_page <= e).length;
      return <details key={d.id} className="panel" open={!!sp.doc}><summary><strong>{d.title}</strong> <span className="muted">（{sourceLabel(d.source_type)}｜{ranges.length} 段 → {new Set(ranges.map(r => r.group)).size} 组）</span></summary>
        {ranges.length ? <div className="table-wrap"><table><thead><tr><th>原单元名</th><th>PDF 页</th><th>归入单元</th><th>规则</th><th className="num">已确认量词</th></tr></thead>
          <tbody>{ranges.map(r => <tr key={r.start_pdf_page} className={r.rule === "主单元" ? "group-start" : ""}><td>{r.unit_name}</td><td>{r.start_pdf_page}–{r.end_pdf_page}</td>
            <td>{r.rule === "主单元" ? <strong>{r.group}</strong> : r.group}</td><td className="muted">{r.rule}</td><td className="num">{count(r.start_pdf_page, r.end_pdf_page) || <span className="zero">·</span>}</td></tr>)}</tbody></table></div>
          : <p className="muted">尚未设置单元页码。</p>}
      </details>;
    })}
  </section>;
}
