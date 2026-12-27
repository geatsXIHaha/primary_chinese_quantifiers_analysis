"use client";
import {useEffect,useState} from "react";
import {createClient} from "@/lib/supabase/browser";
import {stopDocumentReading,clearDocumentReading} from "@/app/admin/jobs-actions";
import type {ActionResult} from "@/lib/action-result";
type Doc={id:string;title:string;grade:string;source_type:string;status:string;local_pdf_present:boolean;page_count:number;ocr_page_count:number;};
type Range={document_id:string};
const names:Record<string,string>={textbook:"课本",activity_book:"活动本",teacher_guide:"教师指南",dictionary:"词典"};
const statusNames:Record<string,string>={uploaded:"已登记",metadata_only:"仅元数据（待附加 PDF）",pdf_attached:"PDF 已在本机",pdf_ready:"PDF 已在本机，待读取",ocr_queued:"已排队",ocr_running:"读取中…",ocr_complete:"已完成",ocr_partial:"部分页已完成",ocr_failed:"失败",ocr_cancelled:"已停止",pdf_missing_local:"本机找不到 PDF"};
export default function DocumentOCRQueue({refreshKey=0}:{refreshKey?:number}){
 const [docs,setDocs]=useState<Doc[]>([]);const [rangeCounts,setRangeCounts]=useState<Record<string,number>>({});const [result,setResult]=useState<{ok:boolean;message:string}|null>(null);const [busy,setBusy]=useState("");
 const [classifiers,setClassifiers]=useState<string[]>([]);const [selectedClassifiers,setSelectedClassifiers]=useState<string[]>([]);
 const [pages,setPages]=useState<Record<string,{start:string;end:string}>>({});
 async function load(){const supabase=createClient();const [{data},{data:ranges},{data:quantifiers}]=await Promise.all([
  supabase.from("documents").select("id,title,grade,source_type,status,local_pdf_present,page_count,ocr_page_count").order("created_at",{ascending:false}),
  supabase.from("textbook_unit_ranges").select("document_id"),
  supabase.from("curriculum_quantifiers").select("classifier").eq("is_active",true).order("classifier")
 ]);setDocs(data||[]);const counts:Record<string,number>={};for(const r of (ranges||[]) as Range[]){counts[r.document_id]=(counts[r.document_id]||0)+1;}setRangeCounts(counts);const active=(quantifiers||[]).map((q:any)=>q.classifier as string);setClassifiers(active);setSelectedClassifiers(current=>current.filter(term=>active.includes(term)));}
 useEffect(()=>{load();const timer=setInterval(load,10000);return()=>clearInterval(timer);},[refreshKey]);
 const setPage=(id:string,key:"start"|"end",value:string)=>setPages(p=>({...p,[id]:{start:p[id]?.start||"",end:p[id]?.end||"",[key]:value}}));
 async function start(d:Doc){
  if(!d.local_pdf_present){setResult({ok:false,message:`“${d.title}”尚未附加本机 PDF。请先在上方“附加 PDF”区域选取 PDF。`});return;}
  if(d.source_type!=='dictionary'&&!rangeCounts[d.id]){setResult({ok:false,message:`请先为“${d.title}”添加 PDF 页码—单元映射，再启动读取。`});return;}
  const first=Number(pages[d.id]?.start||1), last=Number(pages[d.id]?.end||d.page_count||0);
  if(first<1||(last&&last<first)){setResult({ok:false,message:"页码范围无效。"});return;}
  const span=last?`第 ${first}–${last} 页（共 ${last-first+1} 页）`:"全部页面";
  const scope=selectedClassifiers.length?`只提取：${selectedClassifiers.join("、")}`:"提取全部启用量词";
  if(!window.confirm(`开始读取“${d.title}”的${span}？\n\n${scope}\n有文字层的页面几秒内完成；只有图片的页面会用 PaddleOCR（CPU 约 1 分钟／页）。\n${selectedClassifiers.length?"只更新所选量词的候选，其他量词的候选保持不变。":"本次范围内未重新识别到的旧候选会标为历史记录。"}`))return;
  setBusy(d.id);setResult(null);
  try{const payload:any={document_id:d.id};if(pages[d.id]?.start)payload.start_page=first;if(pages[d.id]?.end)payload.end_page=last;if(selectedClassifiers.length)payload.classifiers=selectedClassifiers;
   const response=await fetch('/api/jobs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({job_type:'ocr_document',payload})});const data=await response.json();if(!response.ok)throw new Error(data.error||'无法创建任务');
   setResult({ok:true,message:`已为“${d.title}”建立读取任务（${span}；${scope}）。请确认本机 Worker（python worker.py）正在运行；进度见总览页“后台任务状态”。`});await load();}
  catch(e:any){setResult({ok:false,message:e.message||String(e)});}finally{setBusy("");}
 }
 async function act(d:Doc,question:string,fn:(id:string)=>Promise<ActionResult>){if(!window.confirm(question))return;setBusy(d.id);setResult(null);try{setResult(await fn(d.id));}catch(e:any){setResult({ok:false,message:e?.message||String(e)});}finally{setBusy("");await load();}}
 const reading=(d:Doc)=>d.status==="ocr_running"||d.status==="ocr_queued";
 const hasResults=(d:Doc)=>reading(d)||(d.ocr_page_count||0)>0||["ocr_complete","ocr_partial","ocr_failed","ocr_cancelled"].includes(d.status);
 return <div className="panel stack"><h2>启动读取（文字层／OCR）</h2><p className="muted">PDF 若带文字层（出版社 PDF 通常带），系统直接读取原文：准确且几秒完成；只有图片的页面才用本机 PaddleOCR。“给老师的话”、生字表、页码会被识别并排除在候选之外（仍保存于 OCR 记录）。可只填页码范围先试读几页。</p>
  <details><summary><strong>量词范围：{selectedClassifiers.length?`仅 ${selectedClassifiers.length} 个所选量词`:`全部 ${classifiers.length} 个启用量词`}</strong></summary><p className="muted">勾选后，重跑只更新所选量词的候选；其他量词的候选不变。未勾选任何量词时，按原有方式提取全部启用量词。指定量词模式仍会重新读取所选页面，图片页会再次运行 OCR。</p><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(110px,1fr))",gap:8,margin:"12px 0"}}>{classifiers.map(term=><label key={term}><input type="checkbox" checked={selectedClassifiers.includes(term)} onChange={()=>setSelectedClassifiers(current=>current.includes(term)?current.filter(item=>item!==term):[...current,term])}/> {term}</label>)}</div>{selectedClassifiers.length>0&&<button className="button secondary" type="button" onClick={()=>setSelectedClassifiers([])}>清除选择，恢复全部</button>}</details>
  <div className="table-wrap"><table><thead><tr><th>资料</th><th>年级</th><th>单元映射</th><th>PDF页数</th><th>已读页数</th><th>本机PDF</th><th>状态</th><th>页码范围（可选）</th><th>操作</th></tr></thead><tbody>{docs.map(d=><tr key={d.id}>
   <td>{names[d.source_type]}｜{d.title}</td><td>{d.grade||"—"}</td><td>{d.source_type==='dictionary'?'不需要':`${rangeCounts[d.id]||0} 段`}</td><td>{d.page_count||0}</td><td>{d.ocr_page_count||0}</td><td>{d.local_pdf_present?"✓ 已在本机":"未附加"}</td><td>{statusNames[d.status]||d.status}</td>
   <td><div className="row" style={{flexWrap:"nowrap"}}><input className="input" style={{width:72}} type="number" min={1} placeholder="起" value={pages[d.id]?.start||""} onChange={e=>setPage(d.id,"start",e.target.value)}/>–<input className="input" style={{width:72}} type="number" min={1} placeholder="止" value={pages[d.id]?.end||""} onChange={e=>setPage(d.id,"end",e.target.value)}/></div></td>
   <td><div className="row" style={{flexWrap:"nowrap"}}>{reading(d)
    ?<button className="button secondary" disabled={!!busy} onClick={()=>act(d,`停止读取“${d.title}”？已读取的页面会保留。`,stopDocumentReading)}>{busy===d.id?"处理中…":"停止"}</button>
    :<button className="button" disabled={!!busy||!d.local_pdf_present} onClick={()=>start(d)}>{busy===d.id?"提交中…":"开始读取"}</button>}
   {hasResults(d)&&<button className="button danger" disabled={!!busy} onClick={()=>act(d,`清除“${d.title}”的全部读取结果？

将删除：所有读取批次、OCR 页面记录、尚未审核的候选（若正在读取会先停止）。
保留：已审核的候选、本机 PDF、单元映射。
此操作无法撤销。`,clearDocumentReading)}>清除读取结果</button>}
  </div></td></tr>)}</tbody></table></div>
  {result&&<p className={`notice ${result.ok?"ok":"error"}`}>{result.ok?"✓ ":"⚠ "}{result.message}</p>}</div>;
}
