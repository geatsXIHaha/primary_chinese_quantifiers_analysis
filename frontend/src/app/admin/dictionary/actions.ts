"use server";
import { revalidatePath } from "next/cache";
import { requireEditor } from "@/lib/auth";
import { attempt } from "@/lib/action-result";

function parseJsonField(value: FormDataEntryValue | null, label: string) {
  const raw = String(value || "[]").trim() || "[]";
  try { return JSON.parse(raw); }
  catch { throw new Error(`${label} 必须是有效 JSON。`); }
}

export async function saveDictionarySummary(formData:FormData){
 return attempt(async()=>{
 const {supabase,user}=await requireEditor();
 const id=String(formData.get("id")||"");
 const reviewed=formData.get("summary_reviewed")==="on";
 if(!id) throw new Error("缺少词典记录编号。");
 const rawAnnotation=String(formData.get("raw_annotation")||"").trim();
 const summary=String(formData.get("concise_summary_final")||"").trim();
 const dictionaryTitle=String(formData.get("dictionary_title")||"《汉语量词大词典》").trim();
 const edition=String(formData.get("edition")||"待核实").trim();
 const pageNumber=String(formData.get("page_number")||"").trim();
 if(reviewed&&(!rawAnnotation||!summary||!pageNumber)) throw new Error("批准词典注释前，必须有原始注释、人工确认的简洁版和核实后的页码。");
 if(reviewed&&dictionaryTitle!=="《汉语量词大词典》") throw new Error("规范对照使用《汉语量词大词典》；请先核实资料来源并填写准确词典名称。");
 if(reviewed&&(!edition||edition.includes("待核实"))) throw new Error("请先核实词典版次，再批准该注释。");
 const update={
   dictionary_title:dictionaryTitle,
   edition,
   page_number:pageNumber,
   raw_annotation:rawAnnotation,
   concise_summary_final:summary,
   examples_json:parseJsonField(formData.get("examples_json"),"人工确认的词典例证"),
   usage_rules_json:parseJsonField(formData.get("usage_rules_json"),"人工确认的使用条件与规则"),
   review_note:String(formData.get("review_note")||""),
   summary_reviewed:reviewed,
   summary_reviewed_by:reviewed?user.id:null,
   summary_reviewed_at:reviewed?new Date().toISOString():null
 };
 const {error}=await supabase.from("dictionary_entries").update(update).eq("id",id);
 if(error)throw new Error(error.message);
 revalidatePath("/admin/dictionary");
 return reviewed?"已保存并批准该词典注释。":"已保存（尚未批准）。";
 });
}

export async function addDictionaryEntry(formData:FormData){
 return attempt(async()=>{
 const {supabase}=await requireEditor();
 const quantifierId=String(formData.get("quantifier_id")||"");
 const raw=String(formData.get("raw_annotation")||"").trim();
 const page=String(formData.get("page_number")||"").trim();
 const edition=String(formData.get("edition")||"").trim();
 if(!quantifierId||!raw||!page||!edition) throw new Error("量词、原始注释、版次和页码都必须填写。");
 const {error}=await supabase.from("dictionary_entries").insert({quantifier_id:quantifierId,dictionary_title:"《汉语量词大词典》",edition,page_number:page,raw_annotation:raw,review_note:"研究者手动补录；请对照词典原页审核。"});
 if(error) throw new Error(error.message);
 revalidatePath("/admin/dictionary");
 return "已补录词典注释。";
 });
}
