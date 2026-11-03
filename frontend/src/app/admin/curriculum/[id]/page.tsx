import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEditor } from "@/lib/auth";
import { saveQuantifier, saveDictionaryUse, addDictionaryUse } from "../actions";
import { sortUses } from "../uses";
import { ActionForm, SubmitButton } from "@/components/action-form";

const CORE_LABELS: Record<string,string> = { core:"core（纳入研究）", review:"review（待研究者决定）", out_of_scope:"out_of_scope（不纳入）" };

function UseFields({u}:{u?:any}){
 return <>
  <div className="form-grid">
   <label>义项编号<input className="input" name="sense_label" defaultValue={u?.sense_label||""} placeholder="❶"/></label>
   <label>用法类型<input className="input" name="usage_type" defaultValue={u?.usage_type||"nominal_classifier"}/></label>
  </div>
  <label>义项总结<textarea className="input" name="definition_summary" rows={2} defaultValue={u?.definition_summary||""} required/></label>
  <label>语法格式<textarea className="input" name="grammar_pattern" rows={2} defaultValue={u?.grammar_pattern||""}/></label>
  <label>选择限制<textarea className="input" name="selectional_constraints" rows={2} defaultValue={u?.selectional_constraints||""}/></label>
  <div className="form-grid">
   <label>研究范围<select className="input" name="included_in_core" defaultValue={u?.included_in_core||"core"}>{Object.entries(CORE_LABELS).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
   <label>审核备注<input className="input" name="reviewer_note" defaultValue={u?.reviewer_note||""}/></label>
  </div>
  <label>不确定之处<textarea className="input" name="uncertainty_note" rows={2} defaultValue={u?.uncertainty_note||""}/></label>
  <div className="choices"><label className="yes"><input type="checkbox" name="approved" defaultChecked={u?.review_status==="approved"}/><span>✓ 已审核（approved）</span></label></div>
 </>;
}

export default async function EditQuantifierPage({params}:{params:Promise<{id:string}>}){
 const {id}=await params;
 const {supabase}=await requireEditor();
 const {data:q}=await supabase.from("curriculum_quantifiers").select("id,classifier,is_active,notes,curriculum_points(grade,unit_name),dictionary_entries(id,dictionary_title,page_number,raw_annotation,dictionary_uses(*))").eq("id",id).maybeSingle();
 if(!q) notFound();
 const entry:any=(q.dictionary_entries||[])[0];
 const uses=sortUses(entry?.dictionary_uses||[]);
 return <section className="stack">
  <p><Link className="muted" href="/admin/curriculum">← 返回教材必教语法量词</Link></p>
  <h1>编辑量词：{q.classifier}</h1>
  <p className="muted">年级与单元：{(q.curriculum_points||[]).map((p:any)=>`${p.grade}${p.unit_name}`).join("；")||"尚未设置"}</p>

  <ActionForm action={saveQuantifier} className="panel stack" confirm="取消“使用中”会停用这个量词：它将不再显示在量词表，也不参与之后的候选提取。确定？" confirmIfUnchecked="is_active"><h2>量词资料</h2><input type="hidden" name="id" value={q.id}/>
   <label>备注<textarea className="input" name="notes" rows={2} defaultValue={q.notes||""}/></label>
   <label><input type="checkbox" name="is_active" defaultChecked={q.is_active}/> 使用中（停用后不在本表显示，也不参与 OCR 候选提取）</label>
   <SubmitButton>保存量词资料</SubmitButton>
  </ActionForm>

  {entry?<details className="panel"><summary><strong>词典原文</strong>｜{entry.dictionary_title}{entry.page_number?` 第${entry.page_number}页`:""}</summary><p style={{whiteSpace:"pre-wrap"}}>{entry.raw_annotation}</p><p className="muted">原文请在 <Link href="/admin/dictionary">词典注释资料</Link> 页面修改。</p></details>
   :<p className="panel muted">该量词尚无词典注释，请先在 <Link href="/admin/dictionary">词典注释资料</Link> 页面补录。</p>}

  <h2>义项总结（{uses.length} 项）</h2>
  {uses.map((u:any)=><details className="panel" key={u.id}><summary><strong>{u.sense_label||"—"}</strong> {u.definition_summary}｜<span className="badge">{u.included_in_core}</span> <span className="badge">{u.review_status==="approved"?"已审核":"待审核"}</span></summary>
   <ActionForm action={saveDictionaryUse} style={{marginTop:14}} confirm="确认把这个义项标为“已审核”？" confirmIfChecked="approved"><input type="hidden" name="id" value={u.id}/><input type="hidden" name="quantifier_id" value={q.id}/>
    <UseFields u={u}/>
    <div><b>词典证据原文（只读）</b><p style={{whiteSpace:"pre-wrap"}} className="muted">{u.evidence_quote||"—"}</p></div>
    <SubmitButton>保存此义项</SubmitButton>
   </ActionForm>
  </details>)}

  {entry&&<details className="panel"><summary><strong>＋ 新增义项</strong></summary>
   <ActionForm action={addDictionaryUse} style={{marginTop:14}}><input type="hidden" name="dictionary_entry_id" value={entry.id}/><input type="hidden" name="quantifier_id" value={q.id}/>
    <UseFields/>
    <label>词典证据原文<textarea className="input" name="evidence_quote" rows={3}/></label>
    <SubmitButton pendingText="新增中…">新增义项</SubmitButton>
   </ActionForm>
  </details>}
 </section>;
}
