"use server";
import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireEditor } from "@/lib/auth";
import { attempt } from "@/lib/action-result";
import { neighbourInQueue } from "./queue";
import { checkClassification } from "@/lib/taxonomy";

function revalidateLists(){
 for(const s of ["textbook","activity_book","teacher_guide","unreviewed","not_quantifier","ai-review"]) revalidatePath(`/admin/occurrences/${s}`);
}

const COPIED=["headword","collocation","sentence","semantic_domain","semantic_subdomain","semantic_detail","quantifier_level1","quantifier_level2","quantifier_level3","quantifier_reason","construction_type"];
const MAX_BULK=500;

// Bulk "确认所选": accept the AI draft for each selected row. A value a reviewer already edited
// (the *_final field) wins over the AI's; rows that would fail the single-row checks are skipped.
export async function bulkConfirmOccurrences(formData:FormData){
 return attempt(async()=>{
 const {supabase,user}=await requireEditor();
 const ids=[...new Set(formData.getAll("ids").map(String).filter(Boolean))];
 if(!ids.length) throw new Error("请先勾选要确认的记录。");
 if(ids.length>MAX_BULK) throw new Error(`一次最多确认 ${MAX_BULK} 条。`);
 const {data:rows,error}=await supabase.from("occurrence_candidates").select("*").in("id",ids);
 if(error) throw new Error(error.message);
 const now=new Date().toISOString(); const skipped:string[]=[]; const updates:{id:string;update:any}[]=[];
 for(const r of rows||[]){
  const isQ=r.is_quantifier_final??r.is_quantifier_ai;
  const label=`${r.classifier}（第 ${r.pdf_page} 页）`;
  if(isQ==null){skipped.push(`${label}：AI 无法判断，需人工决定是／否`);continue;}
  const update:any={is_quantifier_final:isQ,is_reviewed:true,reviewed_by:user.id,reviewed_at:now};
  for(const f of COPIED) update[`${f}_final`]=String(r[`${f}_final`]||r[`${f}_ai`]||"").trim();
  const colors=(r.semantic_color_final?.length?r.semantic_color_final:r.semantic_color_ai)||[];
  update.semantic_color_final=colors;
  if(isQ&&(!update.headword_final||!update.collocation_final||!update.sentence_final)){skipped.push(`${label}：缺中心语／搭配／句子`);continue;}
  const invalid=checkClassification(update.quantifier_level1_final,update.quantifier_level2_final,update.quantifier_level3_final,colors);
  if(invalid){skipped.push(`${label}：${invalid}`);continue;}
  updates.push({id:r.id,update});
 }
 const failed:string[]=[];
 for(let i=0;i<updates.length;i+=10){
  const results=await Promise.all(updates.slice(i,i+10).map(u=>supabase.from("occurrence_candidates").update(u.update).eq("id",u.id)));
  results.forEach(res=>{if(res.error)failed.push(res.error.message);});
 }
 revalidateLists();
 const yes=updates.filter(u=>u.update.is_quantifier_final).length; const done=updates.length-failed.length;
 let message=`已确认 ${done} 条（是量词 ${yes}，不是量词 ${updates.length-yes}）。`;
 if(skipped.length) message+=` 跳过 ${skipped.length} 条，请点“编辑”逐条处理：${skipped.slice(0,5).join("；")}${skipped.length>5?"……":""}`;
 if(failed.length) message+=` 保存失败 ${failed.length} 条：${failed[0]}`;
 if(!done) throw new Error(message);
 return message;
 });
}

// Undo a confirmation: the row returns to 待确认 and keeps its edited values as a draft.
export async function bulkUnconfirmOccurrences(formData:FormData){
 return attempt(async()=>{
 const {supabase}=await requireEditor();
 const ids=[...new Set(formData.getAll("ids").map(String).filter(Boolean))];
 if(!ids.length) throw new Error("请先勾选记录。");
 if(ids.length>MAX_BULK) throw new Error(`一次最多处理 ${MAX_BULK} 条。`);
 const {error}=await supabase.from("occurrence_candidates").update({is_reviewed:false,reviewed_by:null,reviewed_at:null}).in("id",ids);
 if(error) throw new Error(error.message);
 revalidateLists();
 return `已撤销 ${ids.length} 条的确认，移回待确认。`;
 });
}

// go=confirm / confirm_next mark the row reviewed; go=draft saves it as not yet reviewed.
export async function saveOccurrence(formData:FormData){
 return attempt(async()=>{
 const {supabase,user}=await requireEditor(); const id=String(formData.get("id")||"");
 const go=String(formData.get("go")||"");
 const isQ=String(formData.get("is_quantifier_final")||""); const reviewed=go.startsWith("confirm")||(go!=="draft"&&formData.get("is_reviewed")==="on");
 if(!id||!['true','false',''].includes(isQ)) throw new Error("审核字段无效");
 if(reviewed&&isQ==='') throw new Error("请先选择“是量词”或“不是量词”，再确认审核。");
 if(reviewed&&isQ==='true'){
   const headword=String(formData.get("headword_final")||"").trim();
   const collocation=String(formData.get("collocation_final")||"").trim();
   const sentence=String(formData.get("sentence_final")||"").trim();
   if(!headword||!collocation||!sentence) throw new Error("确认是量词前，请补齐中心语、搭配短语和完整句子（可点击下方建议快速填入）。");
 }
 const levels=["quantifier_level1_final","quantifier_level2_final","quantifier_level3_final"].map(k=>String(formData.get(k)||"").trim());
 const colors=formData.getAll("semantic_color_final").map(String).flatMap(v=>v.split(/[，,、;；]/)).map(x=>x.trim()).filter(Boolean);
 const invalid=checkClassification(levels[0],levels[1],levels[2],colors);
 if(invalid) throw new Error(invalid);
 const update:any={
  is_quantifier_final:isQ===''?null:isQ==='true', is_reviewed:reviewed,
  headword_final:String(formData.get("headword_final")||""),
  collocation_final:String(formData.get("collocation_final")||""), sentence_final:String(formData.get("sentence_final")||""),
  semantic_domain_final:String(formData.get("semantic_domain_final")||""), semantic_subdomain_final:String(formData.get("semantic_subdomain_final")||""), semantic_detail_final:String(formData.get("semantic_detail_final")||""),
  quantifier_level1_final:levels[0], quantifier_level2_final:levels[1], quantifier_level3_final:levels[2],
  quantifier_reason_final:String(formData.get("quantifier_reason_final")||""),
  semantic_color_final:colors,
  review_note:String(formData.get("review_note")||""), reviewed_by:reviewed?user.id:null, reviewed_at:reviewed?new Date().toISOString():null
 };
 const {data:row,error}=await supabase.from("occurrence_candidates").update(update).eq("id",id).select("id,document_id,pdf_page").single();
 if(error)throw new Error(error.message);
 revalidateLists(); revalidatePath(`/admin/occurrences/review/${id}`);
 if(go==="confirm_next"){
   const next=await neighbourInQueue(supabase,row,"next");
   redirect(next?`/admin/occurrences/review/${next}`:"/admin/occurrences/unreviewed?done=1");
 }
 return reviewed?(isQ==='true'?"已确认：是量词。":"已确认：不是量词（移入非量词归档）。"):"已保存为未审核草稿。";
 });
}

export async function saveNorm(formData:FormData){
 return attempt(async()=>{
 const {supabase,user}=await requireEditor();const id=String(formData.get("id")||"");const value=String(formData.get("dictionary_norm_final")||"");const reviewed=formData.get("norm_reviewed")==="on";
 if(!id||!['true','false',''].includes(value))throw new Error("规范判断无效");
 const {data:current,error:readError}=await supabase.from("occurrence_candidates").select("dictionary_evidence_text,dictionary_evidence_page").eq("id",id).single();
 if(readError||!current)throw new Error("找不到这条教材量词记录。");
 if(reviewed&&value!==''&&(!String(current.dictionary_evidence_text||"").trim()||!String(current.dictionary_evidence_page||"").trim()))
   throw new Error("正式确认符合或明确不符合前，必须先核对并补齐词典原文证据和页码。证据不足时请保留待确认。");
 const {error}=await supabase.from("occurrence_candidates").update({dictionary_norm_final:value===''?null:value==='true',norm_reviewed:reviewed,norm_reviewed_by:reviewed?user.id:null,norm_reviewed_at:reviewed?new Date().toISOString():null,norm_review_note:String(formData.get("norm_review_note")||"")}).eq("id",id);
 if(error)throw new Error(error.message);revalidateLists();revalidatePath(`/admin/occurrences/review/${id}`);
 return "规范审核已保存。";
 });
}

// Bulk 规范审核: verdict "true" (符合规范) / "false" (有明确反证) for every selected row, or "undo".
// Like saveNorm, a verdict needs the dictionary quote and page; rows without them are skipped.
export async function bulkConfirmNorm(formData:FormData){
 return attempt(async()=>{
 const {supabase,user}=await requireEditor();
 const ids=[...new Set(formData.getAll("ids").map(String).filter(Boolean))];
 const verdict=String(formData.get("verdict")||"");
 if(!ids.length) throw new Error("请先勾选记录。");
 if(ids.length>MAX_BULK) throw new Error(`一次最多处理 ${MAX_BULK} 条。`);
 if(!["true","false","undo"].includes(verdict)) throw new Error("规范判断无效");
 if(verdict==="undo"){
  const {error}=await supabase.from("occurrence_candidates").update({norm_reviewed:false,dictionary_norm_final:null,norm_reviewed_by:null,norm_reviewed_at:null}).in("id",ids);
  if(error) throw new Error(error.message);
  revalidateLists();
  return `已撤销 ${ids.length} 条的规范确认，移回待确认。`;
 }
 const {data:rows,error}=await supabase.from("occurrence_candidates").select("id,classifier,pdf_page,is_reviewed,is_quantifier_final,dictionary_evidence_text,dictionary_evidence_page").in("id",ids);
 if(error) throw new Error(error.message);
 const skipped:string[]=[]; const ok:string[]=[];
 for(const r of rows||[]){
  const label=`${r.classifier}（第 ${r.pdf_page} 页）`;
  if(!r.is_reviewed||r.is_quantifier_final!==true){skipped.push(`${label}：尚未确认是量词`);continue;}
  if(!String(r.dictionary_evidence_text||"").trim()||!String(r.dictionary_evidence_page||"").trim()){skipped.push(`${label}：缺词典证据或页码`);continue;}
  ok.push(r.id);
 }
 if(ok.length){
  const {error:updateError}=await supabase.from("occurrence_candidates").update({dictionary_norm_final:verdict==="true",norm_reviewed:true,norm_reviewed_by:user.id,norm_reviewed_at:new Date().toISOString()}).in("id",ok);
  if(updateError) throw new Error(updateError.message);
 }
 revalidateLists(); for(const s of ["textbook","activity_book","teacher_guide"]) revalidatePath(`/admin/norm/${s}`);
 let message=`已确认 ${ok.length} 条为${verdict==="true"?"符合规范":"有明确反证（不符合）"}。`;
 if(skipped.length) message+=` 跳过 ${skipped.length} 条，请点“修改”逐条处理：${skipped.slice(0,5).join("；")}${skipped.length>5?"……":""}`;
 if(!ok.length) throw new Error(message);
 return message;
 });
}

export async function addManualOccurrence(formData:FormData){
 return attempt(async()=>{
 const {supabase}=await requireEditor();const documentId=String(formData.get("document_id")||"");
 const {data:doc,error:docError}=await supabase.from("documents").select("id,source_type,grade").eq("id",documentId).single();
 if(docError||!doc)throw new Error("找不到所选资料");
 if(doc.source_type==="dictionary")throw new Error("词典 PDF 不属于教材量词使用语料，不能添加到教材实例表。");
 const classifier=String(formData.get("classifier")||"").trim();const page=Number(formData.get("pdf_page")||0);const raw=String(formData.get("raw_context")||"").trim();
 if(!classifier||!page||!raw)throw new Error("量词、PDF页码和原句/上下文不能为空");
 const nonce=randomUUID();const occurrenceKey=createHash("sha256").update(`${documentId}|manual|${page}|${classifier}|${raw}|${nonce}`).digest("hex");
 const {error}=await supabase.from("occurrence_candidates").insert({document_id:doc.id,source_type:doc.source_type,grade:doc.grade,pdf_page:page,unit_name:String(formData.get("unit_name")||"单元未标注"),classifier,raw_context:raw,block_id:"manual-entry",occurrence_key:occurrenceKey,llm_status:"not_run",is_active:true});
 if(error)throw new Error(error.message);revalidateLists();
 return "已加入未审核候选表。";
 });
}
