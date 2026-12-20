"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import Highlight from "@/components/highlight";
import { bulkConfirmOccurrences, bulkUnconfirmOccurrences } from "@/app/admin/occurrences/actions";

// A reviewer's edit (*_final) is shown instead of the AI value, so the table shows what "确认" will save.
const v = (r: any, f: string) => r[`${f}_final`] || r[`${f}_ai`] || "";

function Verdict({ r }: { r: any }) {
  const value = r.is_quantifier_final ?? r.is_quantifier_ai;
  const edited = r.is_quantifier_final != null && r.is_quantifier_final !== r.is_quantifier_ai;
  return <>
    <span className={`verdict ${value === true ? "yes" : value === false ? "no" : ""}`}>{value === true ? "✓ 是" : value === false ? "✗ 否" : r.llm_status === "completed" ? "? 无法判断" : "未分析"}</span>
    {edited && <div className="muted">人工已改</div>}
    {r.is_reviewed && r.is_quantifier_final != null && <div className="muted">已确认</div>}
  </>;
}

export default function BulkReviewTable({ rows, confirmed, backHref }: { rows: any[]; confirmed: boolean; backHref: string }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [last, setLast] = useState<number | null>(null);
  const key = rows.map(r => r.id).join();
  useEffect(() => { setSelected(new Set()); setLast(null); }, [key]);

  // Shift-click ticks or unticks every row between the last click and this one.
  function toggle(index: number, shift: boolean) {
    const id = rows[index].id; const on = !selected.has(id); const next = new Set(selected);
    const [from, to] = shift && last != null ? [Math.min(last, index), Math.max(last, index)] : [index, index];
    for (let i = from; i <= to; i++) on ? next.add(rows[i].id) : next.delete(rows[i].id);
    setSelected(next); setLast(index);
  }
  const all = rows.length > 0 && selected.size === rows.length;
  const action = confirmed ? bulkUnconfirmOccurrences : bulkConfirmOccurrences;
  const question = confirmed
    ? `撤销选中 ${selected.size} 条的确认？它们会移回“待确认”，已改的内容保留为草稿。`
    : `确认选中的 ${selected.size} 条？\n\n将按表中显示的判断（是／否量词）和分类保存为人工审核结果。之后可在“已确认”中撤销。`;

  return <ActionForm action={action} confirm={question}>
    <div className="bulk-bar">
      <label className="row"><input type="checkbox" checked={all} onChange={() => setSelected(all ? new Set() : new Set(rows.map(r => r.id)))} />全选本页</label>
      <span>已选 <strong>{selected.size}</strong> / {rows.length} 条</span>
      <span className="muted">提示：按住 Shift 点击可连选</span>
      {[...selected].map(id => <input key={id} type="hidden" name="ids" value={id} />)}
      <span style={{ marginLeft: "auto" }}>
        {confirmed
          ? <SubmitButton className="button secondary" pendingText="处理中…">撤销所选的确认</SubmitButton>
          : <SubmitButton pendingText="确认中…">✓ 确认所选（{selected.size}）</SubmitButton>}
      </span>
    </div>
    <div className="table-wrap"><table className="bulk-table"><thead><tr>
      <th></th><th>is_quantifier_ai</th><th>grade</th><th>unit_name</th><th>pdf_page</th><th>classifier</th><th>raw_context</th>
      <th>quantifier_reason_ai</th><th>headword_ai</th><th>collocation_ai</th><th>sentence_ai</th>
      <th>semantic_domain_ai</th><th>semantic_subdomain_ai</th><th>semantic_detail_ai</th>
      <th>quantifier_level1_ai</th><th>quantifier_level2_ai</th><th>quantifier_level3_ai</th>
      <th>semantic_color_ai</th><th>construction_type_ai</th><th>llm_warning</th><th></th>
    </tr></thead><tbody>
      {rows.map((r, i) => {
        const colors = r.semantic_color_final?.length ? r.semantic_color_final : r.semantic_color_ai || [];
        return <tr key={r.id} className={selected.has(r.id) ? "selected" : ""} onClick={e => { if ((e.target as HTMLElement).closest("a,input,button")) return; toggle(i, e.shiftKey); }}>
          <td><input type="checkbox" aria-label="选择" checked={selected.has(r.id)} onChange={() => {}} onClick={e => toggle(i, e.shiftKey)} /></td>
          <td><Verdict r={r} /></td>
          <td>{r.grade}</td><td>{r.unit_name || "—"}</td><td>{r.pdf_page}</td><td><strong>{r.classifier}</strong></td>
          <td className="wide"><Highlight text={r.raw_context || ""} term={r.classifier} offset={r.context_offset} /></td>
          <td className="wide">{v(r, "quantifier_reason")}</td>
          <td>{v(r, "headword")}</td><td>{v(r, "collocation")}</td>
          <td className="wide">{v(r, "sentence")}</td>
          <td>{v(r, "semantic_domain")}</td><td>{v(r, "semantic_subdomain")}</td><td>{v(r, "semantic_detail")}</td>
          <td>{v(r, "quantifier_level1")}</td><td>{v(r, "quantifier_level2")}</td><td>{v(r, "quantifier_level3")}</td>
          <td>{colors.join("、")}</td><td>{v(r, "construction_type")}</td>
          <td>{r.llm_warning && <span className="warn">{r.llm_warning}</span>}</td>
          <td><Link className="button small" href={`/admin/occurrences/review/${r.id}?back=${encodeURIComponent(backHref)}`}>编辑</Link></td>
        </tr>;
      })}
      {!rows.length && <tr><td colSpan={21} className="muted">没有符合条件的记录。</td></tr>}
    </tbody></table></div>
  </ActionForm>;
}
