import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEditor } from "@/lib/auth";
import { ActionForm, SubmitButton, SuggestFill } from "@/components/action-form";
import Highlight from "@/components/highlight";
import ClassificationFields from "@/components/classification-fields";
import { saveOccurrence, saveNorm } from "../../actions";
import { neighbourInQueue, phraseSuggestions } from "../../queue";

const SOURCE: Record<string,string> = { textbook:"课本", activity_book:"活动本", teacher_guide:"教师指南" };
const val = (r:any, f:string) => r[`${f}_final`] || r[`${f}_ai`] || "";

export default async function ReviewOccurrencePage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{back?:string}>}){
 const {id}=await params;
 // Opened from "AI 结果批量确认": go back to the same filtered table.
 const {back:backParam}=await searchParams; const back=backParam?.startsWith("/admin/")?backParam:null;
 const {supabase}=await requireEditor();
 const {data:r}=await supabase.from("occurrence_candidates").select("*,documents(title)").eq("id",id).maybeSingle();
 if(!r) notFound();
 const [prev,next,{count:remaining}]=await Promise.all([
  neighbourInQueue(supabase,r,"prev"), neighbourInQueue(supabase,r,"next"),
  supabase.from("occurrence_review_queue").select("id",{count:"exact",head:true}),
 ]);
 const sentence = r.sentence_final || r.sentence_ai || r.raw_context || "";
 const {phrases, headwords} = phraseSuggestions(sentence, r.classifier, sentence===r.raw_context?r.context_offset:null);
 const decided = r.is_quantifier_final===null?"":String(r.is_quantifier_final);
 const ai = r.is_quantifier_ai===null?"尚未分析":r.is_quantifier_ai?"可能是量词":"可能不是量词";
 return <section className="stack">
  <div className="spread">
   {back?<Link className="muted" href={back}>← 返回 AI 结果批量确认</Link>:<Link className="muted" href="/admin/occurrences/unreviewed">← 返回未审核候选（剩余 {remaining??0} 条）</Link>}
   <div className="row">
    {prev?<Link className="button secondary small" href={`/admin/occurrences/review/${prev}`}>← 上一条</Link>:<span className="button secondary small" aria-disabled>← 上一条</span>}
    {next&&<Link className="button secondary small" href={`/admin/occurrences/review/${next}`}>跳过，下一条 →</Link>}
   </div>
  </div>
  <div className="panel stack">
   <div className="row"><span className="badge">{SOURCE[r.source_type]||r.source_type}</span><span className="badge">{r.grade}</span><span className="badge">{r.unit_name||"单元未标注"}</span><span className="badge">PDF 第 {r.pdf_page} 页</span>
    <span className="muted">{r.documents?.title}</span>
    {r.is_active===false&&<span className="badge">历史批次</span>}
    <span className="badge">{r.is_reviewed?"已审核":"待审核"}</span></div>
   <h1 style={{margin:"4px 0"}}>量词：<mark className="q">{r.classifier}</mark></h1>
   <div className="context"><Highlight text={sentence} term={r.classifier} offset={sentence===r.raw_context?r.context_offset:null}/></div>
   {r.raw_context!==sentence&&<p className="muted">OCR 原始上下文：<Highlight text={r.raw_context} term={r.classifier} offset={r.context_offset}/></p>}
   <p className="muted">AI 建议：{ai}{r.quantifier_reason_ai?`｜${r.quantifier_reason_ai}`:""}{r.llm_warning?`｜⚠ ${r.llm_warning}`:""}</p>
  </div>

  <ActionForm action={saveOccurrence} className="panel stack">
   <input type="hidden" name="id" value={r.id}/>
   <div><b>这里的“{r.classifier}”是量词吗？</b>
    <div className="choices" style={{marginTop:8}}>
     <label className="yes"><input type="radio" name="is_quantifier_final" value="true" defaultChecked={decided==="true"}/><span>✓ 是量词</span></label>
     <label className="no"><input type="radio" name="is_quantifier_final" value="false" defaultChecked={decided==="false"}/><span>✗ 不是量词</span></label>
     <label><input type="radio" name="is_quantifier_final" value="" defaultChecked={decided===""}/><span>未决定</span></label>
    </div></div>
   <label>完整句子<textarea className="input" name="sentence_final" rows={2} defaultValue={sentence}/></label>
   <div className="form-grid">
    <div className="stack" style={{gap:6}}><label>搭配短语（数＋量＋名）<input className="input" name="collocation_final" defaultValue={val(r,"collocation")} placeholder="例如：一只小船"/></label>
     <div className="row">{r.collocation_ai&&<SuggestFill field="collocation_final" value={r.collocation_ai} label="AI"/>}{phrases.map(p=><SuggestFill key={p} field="collocation_final" value={p}/>)}</div></div>
    <div className="stack" style={{gap:6}}><label>中心语<input className="input" name="headword_final" defaultValue={val(r,"headword")} placeholder="例如：小船"/></label>
     <div className="row">{r.headword_ai&&<SuggestFill field="headword_final" value={r.headword_ai} label="AI"/>}{headwords.map(h=><SuggestFill key={h} field="headword_final" value={h}/>)}</div></div>
   </div>
   <ClassificationFields
    level1={r.quantifier_level1_final||r.quantifier_level1_ai||""} level2={r.quantifier_level2_final||r.quantifier_level2_ai||""} level3={r.quantifier_level3_final||r.quantifier_level3_ai||""}
    colors={r.semantic_color_final?.length?r.semantic_color_final:r.semantic_color_ai||[]}
    ai={{level1:r.quantifier_level1_ai||"",level2:r.quantifier_level2_ai||"",level3:r.quantifier_level3_ai||"",colors:r.semantic_color_ai||[]}}/>
   <details><summary>中心语语义类别（可选）</summary><div className="form-grid" style={{marginTop:10}}>
    <label>中心语语义类别（一级）<input className="input" name="semantic_domain_final" defaultValue={val(r,"semantic_domain")}/></label>
    <label>中心语语义类别（二级）<input className="input" name="semantic_subdomain_final" defaultValue={val(r,"semantic_subdomain")}/></label>
    <label>中心语语义类别（三级）<input className="input" name="semantic_detail_final" defaultValue={val(r,"semantic_detail")}/></label>
   </div></details>
   <label>判断理由<input className="input" name="quantifier_reason_final" defaultValue={r.quantifier_reason_final||r.quantifier_reason_ai||""}/></label>
   <label>研究者备注<textarea className="input" name="review_note" rows={2} defaultValue={r.review_note||""}/></label>
   <div className="row">
    <SubmitButton name="go" value="confirm_next" pendingText="保存中…">✓ 确认审核并下一条</SubmitButton>
    <SubmitButton name="go" value="confirm" className="button secondary">✓ 确认审核</SubmitButton>
    <SubmitButton name="go" value="draft" className="button secondary">保存为未审核草稿</SubmitButton>
   </div>
  </ActionForm>

  {r.is_quantifier_final===true&&r.is_reviewed&&<ActionForm action={saveNorm} className="panel stack" confirm="确认完成这条记录的词典规范审核？" confirmIfChecked="norm_reviewed">
   <input type="hidden" name="id" value={r.id}/><h2>词典规范审核</h2>
   <p><b>AI 对照建议：</b>{r.dictionary_norm_status}；{r.dictionary_norm_reason_ai||"—"}</p>
   <p className="muted">证据：{r.dictionary_evidence_text||"暂无"}；词典页码：{r.dictionary_evidence_page||"未标注"}；适用条件：{r.dictionary_norm_conditions_ai||"未提供"}</p>
   <div className="choices">
    <label className="yes"><input type="radio" name="dictionary_norm_final" value="true" defaultChecked={r.dictionary_norm_final===true}/><span>符合规范</span></label>
    <label className="no"><input type="radio" name="dictionary_norm_final" value="false" defaultChecked={r.dictionary_norm_final===false}/><span>有明确反证</span></label>
    <label><input type="radio" name="dictionary_norm_final" value="" defaultChecked={r.dictionary_norm_final===null}/><span>待确认／证据不足</span></label>
   </div>
   <label><input type="checkbox" name="norm_reviewed" defaultChecked={r.norm_reviewed}/> 我已核对词典证据（规范审核完成）</label>
   <label>规范审核备注<textarea className="input" name="norm_review_note" defaultValue={r.norm_review_note||""}/></label>
   <SubmitButton className="button secondary">保存规范审核</SubmitButton>
  </ActionForm>}
 </section>;
}
