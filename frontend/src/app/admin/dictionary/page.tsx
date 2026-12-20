import Link from "next/link";
import { requireEditor } from "@/lib/auth";
import { sortUses } from "../curriculum/uses";
import { saveDictionarySummary, addDictionaryEntry } from "./actions";
import JobButton from "@/components/job-button";
import { ActionForm, SubmitButton } from "@/components/action-form";
export default async function DictionaryPage(){
 const {supabase}=await requireEditor();
 const [{data,error},{data:quantifiers}]=await Promise.all([
   supabase.from("dictionary_entries").select("*,curriculum_quantifiers(classifier),dictionary_uses(id,sense_label,usage_type,definition_summary,grammar_pattern,selectional_constraints,included_in_core,review_status,legacy_use_id,use_key,created_at)").order("created_at"),
   supabase.from("curriculum_quantifiers").select("id,classifier").eq("is_active",true).order("classifier")
 ]);
 if(error)return <p>{error.message}</p>;
 return <section className="stack"><h1>《汉语量词大词典》注释资料</h1>
 <p className="muted">每条注释已按义项（❶❷❸…）完成 AI 分析，存于词典义项表。第五步“词典规范对照”以<strong>已审核的义项</strong>为主要依据：某量词的全部义项都已审核，它的实例才会参与对照。义项在“教材量词 → 编辑”中修改和批准。下方整条注释的简洁版是旧流程，可选填写。</p>
 <details className="panel"><summary><strong>手动补录 OCR 未识别到的词典注释</strong></summary><ActionForm action={addDictionaryEntry} style={{marginTop:12}}><div className="form-grid"><label>量词<select className="input" name="quantifier_id" required>{(quantifiers||[]).map((q:any)=><option key={q.id} value={q.id}>{q.classifier}</option>)}</select></label><label>词典版次<input className="input" name="edition" placeholder="按原书版权页填写" required/></label><label>词典印刷页码<input className="input" name="page_number" required/></label></div><label>原始注释<textarea className="input" name="raw_annotation" rows={5} required/></label><SubmitButton>保存手动补录注释</SubmitButton></ActionForm></details>
 <div className="panel stack"><JobButton jobType="summarize_dictionary" label="（旧流程，可选）为尚未生成摘要的词典注释运行 LLM" confirm="将调用 Kimi API 为尚未生成摘要的词典注释生成草稿（会产生 API 费用）。确定？"/><JobButton jobType="summarize_dictionary" label="（旧流程，可选）重新生成未审核记录的 LLM 摘要草稿" force confirm="将重新生成所有未审核记录的 LLM 草稿，覆盖现有草稿（人工确认栏不受影响）。确定？"/></div>
 {(data||[]).map((r:any)=>{
  const uses=sortUses(r.dictionary_uses||[]); const approved=uses.filter((u:any)=>u.review_status==="approved").length;
  const ready=uses.length?approved===uses.length:r.summary_reviewed;
  return <details className="panel" key={r.id}><summary><strong>{r.curriculum_quantifiers?.classifier}</strong>｜{r.dictionary_title}｜页码 {r.page_number||"待填"}｜<span className={`verdict ${ready?"yes":"no"}`}>{uses.length?`义项已审核 ${approved}/${uses.length}`:r.summary_reviewed?"摘要已审核":"尚无义项分析"}</span>{ready?"":"（暂不参与规范对照）"}</summary>
  <div className="stack" style={{marginTop:14}}>
   <div className="spread"><b>AI 义项分析（{uses.length} 条）</b><Link className="button small" href={`/admin/curriculum/${r.quantifier_id}`}>编辑／批准义项</Link></div>
   {uses.length?<div className="table-wrap"><table><thead><tr><th>义项</th><th>类型</th><th>释义摘要</th><th>语法格式</th><th>选择限制</th><th>研究范围</th><th>状态</th></tr></thead><tbody>
    {uses.map((u:any)=><tr key={u.id}><td>{u.sense_label||"—"}</td><td>{u.usage_type}</td><td>{u.definition_summary}</td><td>{u.grammar_pattern}</td><td>{u.selectional_constraints}</td><td>{u.included_in_core}</td><td><span className={`verdict ${u.review_status==="approved"?"yes":"no"}`}>{u.review_status==="approved"?"已审核":"待审核"}</span></td></tr>)}
   </tbody></table></div>:<p className="muted">这条注释还没有义项分析，可用下方旧流程的简洁版。</p>}
  </div>
  <details style={{marginTop:14}}><summary className="muted">原始注释与整条简洁版（旧流程，可选）</summary>
  <ActionForm action={saveDictionarySummary} style={{marginTop:14}} confirm="确认批准这条词典注释？批准后它将用于规范对照。" confirmIfChecked="summary_reviewed"><input type="hidden" name="id" value={r.id}/>
   <div className="form-grid"><label>词典名称<input className="input" name="dictionary_title" defaultValue={r.dictionary_title||"《汉语量词大词典》"}/></label><label>版次<input className="input" name="edition" defaultValue={r.edition||"待核实"}/></label><label>词典页码（核对印刷页码）<input className="input" name="page_number" defaultValue={r.page_number||""}/></label></div>
   <label>OCR 原始词典注释（核对并修正）<textarea className="input" name="raw_annotation" rows={8} defaultValue={r.raw_annotation||""}/></label>
   <div><b>LLM 简洁版草稿（只读建议）</b><p style={{whiteSpace:"pre-wrap"}}>{r.concise_summary_ai||"尚未生成"}</p></div>
   <label>人工确认的简洁版<textarea className="input" name="concise_summary_final" rows={5} defaultValue={r.concise_summary_final||r.concise_summary_ai||""}/></label>
   <div><b>LLM 例证草稿（只读建议）</b><pre className="code-block">{JSON.stringify(r.examples_ai_json||[],null,2)}</pre></div>
   <label>人工确认的词典例证 JSON（仅填写核对过、确实来自原书的例证）<textarea className="input" name="examples_json" rows={5} defaultValue={JSON.stringify(r.examples_json?.length?r.examples_json:(r.examples_ai_json||[]),null,2)}/></label>
   <div><b>LLM 使用条件与语义规则草稿（只读建议）</b><pre className="code-block">{JSON.stringify(r.usage_rules_ai_json||{},null,2)}</pre></div>
   <label>人工确认的使用条件与语义规则 JSON<textarea className="input" name="usage_rules_json" rows={7} defaultValue={JSON.stringify(r.usage_rules_json&&Object.keys(r.usage_rules_json).length?r.usage_rules_json:(r.usage_rules_ai_json||{}),null,2)}/></label>
   <label>审核备注<textarea className="input" name="review_note" defaultValue={r.review_note||""}/></label>
   <label><input type="checkbox" name="summary_reviewed" defaultChecked={r.summary_reviewed}/> 我已核对原书注释、词头边界、例证、版次和页码（批准此简洁版）</label>
   <SubmitButton>保存词典资料审核</SubmitButton>
  </ActionForm>
  </details>
 </details>;})}
 </section>;
}
