"use client";
import {useState} from "react";
export default function JobButton({jobType,label,sourceType,documentId,force,confirm}:{jobType:string;label:string;sourceType?:string;documentId?:string;force?:boolean;confirm?:string}){
 const [busy,setBusy]=useState(false);const [result,setResult]=useState<{ok:boolean;message:string}|null>(null);
 async function run(){if(confirm&&!window.confirm(confirm))return;setBusy(true);setResult(null);try{const res=await fetch('/api/jobs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({job_type:jobType,payload:{source_type:sourceType,document_id:documentId,force:!!force}})});const data=await res.json();if(!res.ok)throw new Error(data.error||'任务创建失败');setResult({ok:true,message:`任务已排队（${String(data.job_id).slice(0,8)}），可在下方“后台任务状态”查看进度。`});}catch(e:any){setResult({ok:false,message:e.message||String(e)});}finally{setBusy(false);}}
 return <div className="stack"><button className="button" onClick={run} disabled={busy}>{busy?'提交中…':label}</button>{result&&<p className={`notice ${result.ok?"ok":"error"}`}>{result.ok?"✓ ":"⚠ "}{result.message}</p>}</div>;
}
