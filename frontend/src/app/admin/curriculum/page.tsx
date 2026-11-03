import { requireEditor } from "@/lib/auth";
import Link from "next/link";
import CurriculumImport from "@/components/curriculum-import";
import { sortUses } from "./uses";

// Sense definitions from the dictionary text: split at circled sense numbers (❶ ➊ ① ⓫),
// keep each sense up to its examples, which start at "：" or a dash run.
function dictionarySenses(raw:string){
 return raw.split(/(?=[❶-❿➊-➓①-⑳⓫-⓴])/).map(s=>s.replace(/\s+/g," ").split(/[：:]|[—―─]{2}/)[0].trim()).filter(Boolean);
}

function DictionaryMeaning({entries}:{entries:any[]}){
 if(!entries.length) return <span className="muted">词典尚未收录</span>;
 return <div className="stack" style={{gap:6}}>{entries.map((e:any,i:number)=><div key={i}>
  {e.summary_reviewed&&e.concise_summary_final
   ?<p style={{whiteSpace:"pre-wrap",margin:0}}>{e.concise_summary_final}</p>
   :<ul style={{margin:0,paddingLeft:18}}>{dictionarySenses(e.raw_annotation||"").map((s,j)=><li key={j}>{s}</li>)}</ul>}
  <details><summary className="muted">{e.dictionary_title}{e.page_number?` 第${e.page_number}页`:""}｜原文</summary><p style={{whiteSpace:"pre-wrap"}}>{e.raw_annotation}</p></details>
 </div>)}</div>;
}

function UseSummaries({entries}:{entries:any[]}){
 const uses=sortUses(entries.flatMap((e:any)=>e.dictionary_uses||[]));
 if(!uses.length) return <span className="muted">尚无义项总结</span>;
 return <ul style={{margin:0,paddingLeft:18}}>{uses.map((u:any)=><li key={u.id} style={{opacity:u.included_in_core==="out_of_scope"?0.55:1}}>
  {u.sense_label&&u.sense_label!=="待核实"?`${u.sense_label} `:""}{u.definition_summary}
  {u.included_in_core!=="core"&&<> <span className="badge">{u.included_in_core==="review"?"待定":"不纳入"}</span></>}
  {u.review_status!=="approved"&&<> <span className="badge">待审核</span></>}
 </li>)}</ul>;
}

export default async function CurriculumPage(){
 const {supabase}=await requireEditor();
 const {data:qs}=await supabase.from("curriculum_quantifiers").select("id,classifier,is_active,notes,curriculum_points(grade,unit_name),dictionary_entries(dictionary_title,page_number,raw_annotation,concise_summary_final,summary_reviewed,dictionary_uses(id,legacy_use_id,use_key,sense_label,definition_summary,included_in_core,review_status,created_at))").eq("is_active",true).order("classifier");
 return <section className="stack"><h1>教材必教语法量词</h1><p className="muted">一个量词一行；所属年级与单元可以有多项。导入文件的重复行用于保存多个教学单元，不会被误当成不同量词。词典释义显示已审核的简洁版；尚未审核时显示词典原文的各义项（不含例证），可展开查看原文。</p><CurriculumImport/><div className="table-wrap"><table><thead><tr><th>序号</th><th>量词</th><th>年级与单元</th><th>词典释义</th><th>义项总结</th><th>状态</th><th>备注</th><th>操作</th></tr></thead><tbody>{(qs||[]).map((q:any,i:number)=><tr key={q.id}><td>{i+1}</td><td><Link href={`/admin/curriculum/${q.id}`} title="编辑"><strong style={{fontSize:18}}>{q.classifier}</strong></Link></td><td>{(q.curriculum_points||[]).map((p:any)=>`${p.grade}${p.unit_name}`).join("；")||"尚未设置"}</td><td><DictionaryMeaning entries={q.dictionary_entries||[]}/></td><td><UseSummaries entries={q.dictionary_entries||[]}/></td><td>{q.is_active?"使用中":"停用"}</td><td>{q.notes}</td><td><Link className="button secondary" href={`/admin/curriculum/${q.id}`}>编辑</Link></td></tr>)}</tbody></table></div></section>;
}
