import Link from "next/link";
import {requireEditor} from "@/lib/auth";
import Highlight from "@/components/highlight";
const views:Record<string,string>={textbook:"textbook_norm_compliant",activity_book:"activity_book_norm_compliant",teacher_guide:"teacher_guide_norm_compliant"};
const names:Record<string,string>={textbook:"课本必教语法量词（规范版）",activity_book:"活动本必教语法量词（规范版）",teacher_guide:"教师指南必教语法量词（规范版）"};
export default async function NormVersionPage({params}:{params:Promise<{sourceType:string}>}){
 const {sourceType}=await params;const {supabase}=await requireEditor();const view=views[sourceType];if(!view)return <p>未知资料类型。</p>;
 const {data,error}=await supabase.from(view).select("id,grade,unit_name,classifier,headword_final,collocation_final,sentence_final,quantifier_level1_final,quantifier_level2_final,quantifier_level3_final,semantic_color_final,dictionary_evidence_text,dictionary_evidence_page,norm_reviewed_at").order("grade").order("pdf_page");
 if(error)return <p className="notice error">读取失败：{error.message}</p>;
 return <section className="stack"><h1>{names[sourceType]}</h1><p className="muted">只显示人工确认是量词、教材实例已审核，而且词典规范最终判断为 TRUE 的记录。FALSE 和待确认记录保留在对应资料的量词总汇表及规范审核记录中，不会混入本表。</p><div className="table-wrap"><table><thead><tr><th>年级</th><th>单元</th><th>量词</th><th>中心语</th><th>搭配</th><th>课文句子</th><th>量词分类</th><th>语义特色</th><th>词典证据</th><th>页码</th><th></th></tr></thead><tbody>{(data||[]).map((r:any,i:number)=><tr key={r.id||i}><td>{r.grade}</td><td>{r.unit_name}</td><td>{r.classifier}</td><td>{r.headword_final}</td><td>{r.collocation_final}</td><td><Highlight text={r.sentence_final} term={r.classifier}/></td><td>{[r.quantifier_level1_final,r.quantifier_level2_final,r.quantifier_level3_final].filter(Boolean).join("／")}</td><td>{(r.semantic_color_final||[]).join("、")}</td><td>{r.dictionary_evidence_text}</td><td>{r.dictionary_evidence_page}</td><td><Link className="button small secondary" href={`/admin/occurrences/review/${r.id}`}>查看／修改</Link></td></tr>)}</tbody></table></div></section>;
}
