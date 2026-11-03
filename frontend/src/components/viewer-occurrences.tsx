import Link from "next/link";
import Highlight from "@/components/highlight";

export type ViewerSearch = { t?: string; v?: string; g?: string; c?: string; p?: string };
const TABS: [string, string][] = [["textbook", "课本"], ["activity_book", "活动本"], ["teacher_guide", "教师指南"]];
const VERDICTS: [string, string][] = [["", "✓ 是量词"], ["no", "✗ 不是量词"], ["all", "全部"]];
const GRADES = ["一年级", "二年级", "三年级", "四年级", "五年级", "六年级"];
const SIZE = 100;

// Read-only tables of human-confirmed occurrences for logged-in accounts (see viewer_occurrences RPC).
export default async function ViewerOccurrences({ supabase, sp, classifiers }: { supabase: any; sp: ViewerSearch; classifiers: string[] }) {
  const source = TABS.some(([key]) => key === sp.t) ? sp.t! : "textbook";
  const page = Math.max(1, Number(sp.p || 1) || 1);
  const { data, error } = await supabase.rpc("viewer_occurrences", {
    p_source: source, p_is_quantifier: sp.v === "all" ? null : sp.v !== "no",
    p_grade: sp.g || null, p_classifier: sp.c || null, p_limit: SIZE, p_offset: (page - 1) * SIZE,
  });
  const rows: any[] = data || [];
  const total = Number(rows[0]?.total_count || 0); const pageCount = Math.max(1, Math.ceil(total / SIZE));
  const href = (changes: ViewerSearch) => {
    const merged: Record<string, string> = {};
    for (const [k, value] of Object.entries({ ...sp, ...changes })) if (value) merged[k] = String(value);
    return `?${new URLSearchParams(merged)}#tables`;
  };
  return <section className="stack" id="tables">
    <h2 style={{ margin: 0 }}>量词实例表</h2>
    <p className="muted">只列研究人员已人工确认的记录；显示的是确认后的内容。</p>
    <div className="row">
      {TABS.map(([key, label]) => <Link key={key} className={`tab ${source === key ? "active" : ""}`} href={href({ t: key, p: "" })}>{label}</Link>)}
    </div>
    <div className="row">
      {VERDICTS.map(([key, label]) => <Link key={key} className={`chip ${(sp.v || "") === key ? "active" : ""} ${key === "" ? "yes" : key}`} href={href({ v: key, p: "" })}>{label}</Link>)}
    </div>
    <form className="panel row" method="get" action="#tables">
      <input type="hidden" name="t" value={source} />{sp.v && <input type="hidden" name="v" value={sp.v} />}
      <label>年级<select className="input" name="g" defaultValue={sp.g || ""}><option value="">全部</option>{GRADES.map(g => <option key={g} value={g}>{g}</option>)}</select></label>
      <label>量词<select className="input" name="c" defaultValue={sp.c || ""}><option value="">全部</option>{classifiers.map(c => <option key={c} value={c}>{c}</option>)}</select></label>
      <button className="button secondary">筛选</button>{(sp.g || sp.c) && <Link className="muted" href={href({ g: "", c: "", p: "" })}>清除筛选</Link>}
      <span style={{ marginLeft: "auto" }}><strong>{total}</strong> 条｜第 {page}/{pageCount} 页</span>
    </form>
    {error ? <p className="notice error">读取失败：{error.message.includes("viewer_occurrences") ? "数据库尚未执行 005_viewer_occurrences.sql。" : error.message}</p> :
    <div className="table-wrap"><table className="bulk-table"><thead><tr>
      <th>is_quantifier</th><th>grade</th><th>unit_name</th><th>pdf_page</th><th>classifier</th><th>raw_context</th>
      <th>quantifier_reason</th><th>headword</th><th>collocation</th><th>sentence</th>
      <th>semantic_domain</th><th>semantic_subdomain</th><th>semantic_detail</th>
      <th>quantifier_level1</th><th>quantifier_level2</th><th>quantifier_level3</th>
      <th>semantic_color</th><th>construction_type</th><th>llm_warning</th>
    </tr></thead><tbody>
      {rows.map(r => <tr key={r.id}>
        <td><span className={`verdict ${r.is_quantifier ? "yes" : "no"}`}>{r.is_quantifier ? "✓ 是" : "✗ 否"}</span></td>
        <td>{r.grade}</td><td>{r.unit_name || "—"}</td><td>{r.pdf_page}</td><td><strong>{r.classifier}</strong></td>
        <td className="wide"><Highlight text={r.raw_context || ""} term={r.classifier} offset={r.context_offset} /></td>
        <td className="wide">{r.quantifier_reason}</td><td>{r.headword}</td><td>{r.collocation}</td>
        <td className="wide">{r.sentence}</td>
        <td>{r.semantic_domain}</td><td>{r.semantic_subdomain}</td><td>{r.semantic_detail}</td>
        <td>{r.quantifier_level1}</td><td>{r.quantifier_level2}</td><td>{r.quantifier_level3}</td>
        <td>{(r.semantic_color || []).join("、")}</td><td>{r.construction_type}</td>
        <td>{r.llm_warning && <span className="warn">{r.llm_warning}</span>}</td>
      </tr>)}
      {!rows.length && <tr><td colSpan={19} className="muted">暂无已确认的记录。</td></tr>}
    </tbody></table></div>}
    <div className="row">{page > 1 && <Link className="button secondary" href={href({ p: String(page - 1) })}>← 上一页</Link>}{page < pageCount && <Link className="button secondary" href={href({ p: String(page + 1) })}>下一页 →</Link>}</div>
  </section>;
}
