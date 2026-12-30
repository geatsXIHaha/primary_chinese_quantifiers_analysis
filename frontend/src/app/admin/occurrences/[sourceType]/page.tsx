import Link from "next/link";
import { requireEditor } from "@/lib/auth";
import { ActionForm, SubmitButton } from "@/components/action-form";
import Highlight from "@/components/highlight";
import { addManualOccurrence } from "../actions";
import NormBulkTable, { NORM_STATUS } from "@/components/norm-bulk-table";
const labels:Record<string,string>={textbook:"课本量词总汇表格",activity_book:"活动本量词总汇表格",teacher_guide:"教师指南量词总汇表格",unreviewed:"未审核候选总表",not_quantifier:"已审核非量词归档"};
const tf=(v:boolean|null)=>v===true?"✓ 是":v===false?"✗ 否":"—";
// 第五步 AI suggestion filter: "waiting" groups the two statuses that wait on the dictionary.
const NORM:[string,string][]=[["","全部"],["supported","符合"],["conditional","有条件符合"],["explicit_mismatch","明确不符"],["not_specified","词典未说明"],["waiting","待词典审核／无注释"],["none","未对照"]];
const NORM_REVIEW:[string,string][]=[["","全部"],["pending","待确认规范"],["done","已确认规范"]];
const byNorm=(query:any,norm?:string)=>norm==="waiting"?query.in("dictionary_norm_status",["needs_dictionary_review","dictionary_annotation_missing"])
 :norm==="none"?query.or("dictionary_norm_status.is.null,dictionary_norm_status.eq.not_run"):norm?query.eq("dictionary_norm_status",norm):query;

export default async function OccurrencePage({params,searchParams}:{params:Promise<{sourceType:string}>;searchParams:Promise<{page?:string;q?:string;doc?:string;done?:string;norm?:string;nr?:string}>}){
 const {sourceType}=await params;const sp=await searchParams;const page=Math.max(1,Number(sp.page||1)||1);const pageSize=100;const {supabase}=await requireEditor();
 const isQueue=["unreviewed","not_quantifier"].includes(sourceType);
 const [{data:docs},{data:quantifiers}]=await Promise.all([
  supabase.from("documents").select("id,title,grade,source_type").neq("source_type","dictionary").order("created_at",{ascending:false}),
  supabase.from("curriculum_quantifiers").select("classifier").eq("is_active",true).order("classifier"),
 ]);
 const docsForSource=(docs||[]).filter((d:any)=>isQueue||d.source_type===sourceType);
 let query=supabase.from(sourceType==='unreviewed'?'occurrence_review_queue':sourceType==='not_quantifier'?'reviewed_not_quantifier_archive':'occurrence_candidates').select('id,grade,unit_name,classifier,pdf_page,is_active,is_reviewed,is_quantifier_ai,is_quantifier_final,headword_final,headword_ai,collocation_final,collocation_ai,sentence_final,sentence_ai,raw_context,dictionary_norm_status,norm_reviewed,dictionary_norm_final,dictionary_norm_reason_ai,dictionary_norm_conditions_ai,dictionary_evidence_text,dictionary_evidence_page',{count:'exact'}).order('is_active',{ascending:false}).order('grade').order('pdf_page').order('id').range((page-1)*pageSize,page*pageSize-1);
 if(!isQueue)query=query.eq('source_type',sourceType).eq('is_active',true).eq('is_reviewed',true).eq('is_quantifier_final',true);
 // Filters shared by the list and the per-option counts (the counts leave out the 规范 filter itself).
 const filtered=(q:any)=>{
  if(!isQueue)q=q.eq('source_type',sourceType).eq('is_active',true).eq('is_reviewed',true).eq('is_quantifier_final',true);
  if(sp.q)q=q.eq('classifier',sp.q);
  if(sp.doc)q=q.eq('document_id',sp.doc);
  if(!isQueue&&sp.nr==="pending")q=q.eq('norm_reviewed',false);
  if(!isQueue&&sp.nr==="done")q=q.eq('norm_reviewed',true);
  return q;
 };
 if(sp.q)query=query.eq('classifier',sp.q);
 if(sp.doc)query=query.eq('document_id',sp.doc);
 if(!isQueue){
  query=byNorm(query,sp.norm);
  if(sp.nr==="pending")query=query.eq('norm_reviewed',false);
  if(sp.nr==="done")query=query.eq('norm_reviewed',true);
 }
 const [{data,error,count},...normCounts]=await Promise.all([query,...(isQueue?[]:NORM.map(([value])=>byNorm(filtered(supabase.from('occurrence_candidates').select('id',{count:'exact',head:true})),value)))]);
 if(error)return <p className="notice error">读取失败：{error.message}</p>;
 const total=count||0;const pageCount=Math.max(1,Math.ceil(total/pageSize));
 const link=(changes:Record<string,string>)=>{const merged:Record<string,string>={};for(const [k,v] of Object.entries({...sp,...changes}))if(v&&k!=="done")merged[k]=String(v);return `?${new URLSearchParams(merged)}`;};
 const href=(p:number)=>link({page:String(p)});
 return <section className="stack"><h1>{labels[sourceType]||"量词实例表"}</h1>
  {sp.done&&<p className="notice ok">✓ 当前队列已全部审核完毕。</p>}
  <p className="muted">每行是某一资料某一页中量词字形的一次出现。点击“审核”逐条判断：是否量词、完整句子、搭配短语和中心语。{isQueue?"":"本表只列人工确认是量词且已审核的记录。"}</p>
  {!isQueue&&<div className="row">
   <span className="muted">AI 规范建议：</span>
   {NORM.map(([value,label],i)=><Link key={value} className={`chip ${(sp.norm||"")===value?"active":""} ${NORM_STATUS[value]?.[1]||""}`} href={link({norm:value,page:""})}>{label}（{normCounts[i]?.count??0}）</Link>)}
   <span className="muted" style={{marginLeft:12}}>人工规范：</span>
   {NORM_REVIEW.map(([value,label])=><Link key={value} className={`chip ${(sp.nr||"")===value?"active":""}`} href={link({nr:value,page:""})}>{label}</Link>)}
  </div>}
  <form className="panel row" method="get">
   {sp.norm&&<input type="hidden" name="norm" value={sp.norm}/>}{sp.nr&&<input type="hidden" name="nr" value={sp.nr}/>}
   <label>量词<select className="input" name="q" defaultValue={sp.q||""}><option value="">全部</option>{(quantifiers||[]).map((q:any)=><option key={q.classifier} value={q.classifier}>{q.classifier}</option>)}</select></label>
   <label>资料<select className="input" name="doc" defaultValue={sp.doc||""}><option value="">全部</option>{docsForSource.map((d:any)=><option key={d.id} value={d.id}>{d.grade}｜{d.title}</option>)}</select></label>
   <button className="button secondary">筛选</button>{(sp.q||sp.doc||sp.norm||sp.nr)&&<Link className="muted" href="?">清除筛选</Link>}
   <span style={{marginLeft:"auto"}}><strong>{total}</strong> 条｜第 {page}/{pageCount} 页</span>
   {!isQueue&&<a className="button secondary" title="导出所有符合当前筛选的记录（不只本页）" href={`/api/export?${new URLSearchParams(Object.fromEntries(Object.entries({kind:"detail",src:sourceType,q:sp.q||"",doc:sp.doc||"",ainorm:sp.norm||"",nr:sp.nr||""}).filter(([,v])=>v)))}`}>导出 Excel</a>}
   {!isQueue&&<a className="button secondary" href={`/api/export?kind=detail&src=${sourceType}`}>导出全部{labels[sourceType]?.slice(0,labels[sourceType].indexOf("量词"))}量词</a>}
   {sourceType==="unreviewed"&&data?.[0]&&<Link className="button" href={`/admin/occurrences/review/${data[0].id}`}>从第一条开始审核 →</Link>}
  </form>
  {!isQueue?<NormBulkTable rows={data||[]} backHref={`/admin/occurrences/${sourceType}${link({})}`}/>:<div className="table-wrap"><table><thead><tr><th>年级</th><th>单元</th><th>页</th><th>量词</th><th>完整句子</th><th>搭配短语</th><th>中心语</th><th>AI</th><th>人工</th>{!isQueue&&<th>规范</th>}<th></th></tr></thead><tbody>
   {(data||[]).map((r:any)=><tr key={r.id} style={{opacity:r.is_active===false?0.6:1}}>
    <td>{r.grade}</td><td>{r.unit_name||"—"}</td><td>{r.pdf_page}</td><td><strong>{r.classifier}</strong></td>
    <td style={{minWidth:280}}><Link href={`/admin/occurrences/review/${r.id}`}><Highlight text={r.sentence_final||r.sentence_ai||r.raw_context||""} term={r.classifier}/></Link></td>
    <td>{r.collocation_final||r.collocation_ai||""}</td><td>{r.headword_final||r.headword_ai||""}</td>
    <td>{tf(r.is_quantifier_ai)}</td><td>{r.is_reviewed?tf(r.is_quantifier_final):"待审核"}</td>
    {!isQueue&&<td>{r.norm_reviewed?tf(r.dictionary_norm_final):(r.dictionary_norm_status||"未对照")}</td>}
    <td><Link className="button small" href={`/admin/occurrences/review/${r.id}`}>{r.is_reviewed?"修改":"审核"}</Link></td>
   </tr>)}
   {!data?.length&&<tr><td colSpan={11} className="muted">没有记录。</td></tr>}
  </tbody></table></div>}
  <div className="row">{page>1&&<Link className="button secondary" href={href(page-1)}>← 上一页</Link>}{page<pageCount&&<Link className="button secondary" href={href(page+1)}>下一页 →</Link>}</div>
  <details className="panel"><summary><strong>人工补录 OCR 漏掉的量词出现</strong></summary><p className="muted">当插图、气泡或装饰文字被漏读时，核对原 PDF 后手动加一条记录。每次出现单独一行。</p><ActionForm action={addManualOccurrence}><div className="form-grid"><label>资料<select className="input" name="document_id" required>{docsForSource.map((d:any)=><option key={d.id} value={d.id}>{d.grade}｜{d.title}</option>)}</select></label><label>量词<select className="input" name="classifier" required>{(quantifiers||[]).map((q:any)=><option key={q.classifier} value={q.classifier}>{q.classifier}</option>)}</select></label><label>PDF页码<input className="input" name="pdf_page" type="number" min="1" required/></label><label>单元<input className="input" name="unit_name" placeholder="例如：第九单元"/></label></div><label>原句／上下文<textarea className="input" name="raw_context" rows={3} required/></label><SubmitButton pendingText="添加中…">加入未审核候选表</SubmitButton></ActionForm></details>
 </section>;
}
