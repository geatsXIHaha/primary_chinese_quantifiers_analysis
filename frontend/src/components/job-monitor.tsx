"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/browser";
import { cancelJob, clearDocumentReading } from "@/app/admin/jobs-actions";
import type { ActionResult } from "@/lib/action-result";

type Job={id:string;job_type:string;status:string;progress:number;message:string;error_message:string;created_at:string;payload:{document_id?:string}|null;};
const names:Record<string,string>={ocr_document:"读取资料（文字层／OCR）",classify_candidates:"LLM 量词分类",summarize_dictionary:"词典注释简洁版",compare_dictionary:"词典规范对照"};
const statusNames:Record<string,string>={queued:"排队中",running:"进行中",succeeded:"已完成",failed:"失败",cancelled:"已停止"};
export default function JobMonitor(){
 const [jobs,setJobs]=useState<Job[]>([]); const [error,setError]=useState(""); const [busy,setBusy]=useState(""); const [result,setResult]=useState<ActionResult>(null);
 async function load(){const {data,error}=await createClient().from("jobs").select("id,job_type,status,progress,message,error_message,created_at,payload").order("created_at",{ascending:false}).limit(20);if(error)setError(error.message);else{setError("");setJobs(data||[]);}}
 useEffect(()=>{load();const timer=setInterval(load,5000);return()=>clearInterval(timer);},[]);
 async function run(id:string,question:string,act:()=>Promise<ActionResult>){if(!window.confirm(question))return;setBusy(id);setResult(null);try{setResult(await act());}catch(e:any){setResult({ok:false,message:e?.message||String(e)});}finally{setBusy("");await load();}}
 const active=(j:Job)=>j.status==="queued"||j.status==="running";
 return <section className="panel stack"><div><h2>后台任务状态</h2><p className="muted">每5秒自动更新最近20个任务。任务在本机 Python Worker 中执行；“停止”会在当前页／当前批次完成后生效。</p></div>{error&&<p className="notice error">{error}</p>}
  {result&&<p className={`notice ${result.ok?"ok":"error"}`}>{result.ok?"✓ ":"⚠ "}{result.message}</p>}
  <div className="table-wrap"><table><thead><tr><th>任务</th><th>状态</th><th>进度</th><th>结果／错误</th><th>建立时间</th><th>操作</th></tr></thead><tbody>{jobs.map(j=><tr key={j.id}>
   <td>{names[j.job_type]||j.job_type}<br/><small className="muted">{j.id.slice(0,8)}</small></td><td>{statusNames[j.status]||j.status}</td><td>{j.status==='succeeded'?100:j.progress||0}%</td><td>{j.error_message||j.message||"—"}</td><td>{new Date(j.created_at).toLocaleString("zh-CN")}</td>
   <td><div className="row">
    {active(j)&&<button className="button small secondary" disabled={!!busy} onClick={()=>run(j.id,"停止这个任务？已完成的部分会保留。",()=>cancelJob(j.id))}>{busy===j.id?"处理中…":"停止"}</button>}
    {j.job_type==="ocr_document"&&j.payload?.document_id&&<button className="button small danger" disabled={!!busy} onClick={()=>run(j.id,"停止读取并清除这份资料的全部读取结果？\n\n将删除：所有读取批次、OCR 页面记录、尚未审核的候选。\n保留：已审核的候选、本机 PDF、单元映射。\n此操作无法撤销。",()=>clearDocumentReading(j.payload!.document_id!))}>{active(j)?"停止并清除":"清除读取结果"}</button>}
   </div></td></tr>)}</tbody></table></div></section>;
}
