"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import Highlight from "@/components/highlight";
import { bulkConfirmNorm } from "@/app/admin/occurrences/actions";

// Chinese labels for dictionary_norm_status (the 第五步 AI suggestion); class = badge colour.
export const NORM_STATUS: Record<string, [string, string]> = {
  supported: ["符合", "yes"], conditional: ["有条件符合", "yes"], explicit_mismatch: ["明确不符", "no"],
  not_specified: ["词典未说明", ""], needs_dictionary_review: ["待词典审核", ""],
  dictionary_annotation_missing: ["无词典注释", ""], not_run: ["未对照", ""],
};

function NormAi({ r }: { r: any }) {
  const [label, tone] = NORM_STATUS[r.dictionary_norm_status || "not_run"] || [r.dictionary_norm_status, ""];
  return <span className={`verdict ${tone}`}>{label}</span>;
}

function NormFinal({ r }: { r: any }) {
  if (!r.norm_reviewed) return <span className="muted">待确认</span>;
  return <span className={`verdict ${r.dictionary_norm_final === true ? "yes" : r.dictionary_norm_final === false ? "no" : ""}`}>
    {r.dictionary_norm_final === true ? "✓ 符合" : r.dictionary_norm_final === false ? "✗ 不符" : "证据不足"}</span>;
}

export default function NormBulkTable({ rows, backHref }: { rows: any[]; backHref: string }) {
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

  return <ActionForm action={bulkConfirmNorm} confirm={`保存选中 ${selected.size} 条的规范审核结果？\n\n缺少词典证据或页码的记录会被跳过。之后可用“撤销所选的规范确认”还原。`}>
    <div className="bulk-bar">
      <label className="row"><input type="checkbox" checked={all} onChange={() => setSelected(all ? new Set() : new Set(rows.map(r => r.id)))} />全选本页</label>
      <span>已选 <strong>{selected.size}</strong> / {rows.length} 条</span>
      <span className="muted">提示：按住 Shift 点击可连选</span>
      {[...selected].map(id => <input key={id} type="hidden" name="ids" value={id} />)}
      <span className="row" style={{ marginLeft: "auto" }}>
        <SubmitButton name="verdict" value="true" pendingText="保存中…">✓ 确认符合规范（{selected.size}）</SubmitButton>
        <SubmitButton name="verdict" value="false" className="button danger" pendingText="保存中…">✗ 确认不符合</SubmitButton>
        <SubmitButton name="verdict" value="undo" className="button secondary" pendingText="处理中…">撤销所选的规范确认</SubmitButton>
      </span>
    </div>
    <div className="table-wrap"><table className="bulk-table"><thead><tr>
      <th></th><th>AI 规范建议</th><th>人工规范</th><th>年级</th><th>单元</th><th>页</th><th>量词</th><th>完整句子</th><th>搭配短语</th><th>中心语</th>
      <th>AI 理由</th><th>词典证据</th><th>词典页码</th><th></th>
    </tr></thead><tbody>
      {rows.map((r, i) => <tr key={r.id} className={selected.has(r.id) ? "selected" : ""} onClick={e => { if ((e.target as HTMLElement).closest("a,input,button")) return; toggle(i, e.shiftKey); }}>
        <td><input type="checkbox" aria-label="选择" checked={selected.has(r.id)} onChange={() => {}} onClick={e => toggle(i, e.shiftKey)} /></td>
        <td><NormAi r={r} /></td><td><NormFinal r={r} /></td>
        <td>{r.grade}</td><td>{r.unit_name || "—"}</td><td>{r.pdf_page}</td><td><strong>{r.classifier}</strong></td>
        <td className="wide"><Highlight text={r.sentence_final || r.sentence_ai || r.raw_context || ""} term={r.classifier} /></td>
        <td>{r.collocation_final || r.collocation_ai || ""}</td><td>{r.headword_final || r.headword_ai || ""}</td>
        <td className="wide">{r.dictionary_norm_reason_ai}{r.dictionary_norm_conditions_ai && <div className="muted">条件：{r.dictionary_norm_conditions_ai}</div>}</td>
        <td className="wide">{r.dictionary_evidence_text || <span className="warn">缺证据</span>}</td>
        <td>{r.dictionary_evidence_page || <span className="warn">缺页码</span>}</td>
        <td><Link className="button small" href={`/admin/occurrences/review/${r.id}?back=${encodeURIComponent(backHref)}`}>修改</Link></td>
      </tr>)}
      {!rows.length && <tr><td colSpan={14} className="muted">没有符合条件的记录。</td></tr>}
    </tbody></table></div>
  </ActionForm>;
}
