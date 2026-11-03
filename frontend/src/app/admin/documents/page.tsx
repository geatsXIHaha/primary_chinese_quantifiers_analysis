"use client";
import { useEffect, useState } from "react";
import UnitRangeEditor from "@/components/unit-range-editor";
import DocumentOCRQueue from "@/components/document-ocr-queue";
import { createClient } from "@/lib/supabase/browser";

export default function DocumentsPage(){
 const [file,setFile]=useState<File|null>(null); const [docs,setDocs]=useState<any[]>([]); const [attachDocId,setAttachDocId]=useState(""); const [attachFile,setAttachFile]=useState<File|null>(null); const [attachMessage,setAttachMessage]=useState(""); const [source,setSource]=useState("textbook"); const [grade,setGrade]=useState("一年级"); const [title,setTitle]=useState(""); const [edition,setEdition]=useState("KSSR（增订版）"); const [legacyDocId,setLegacyDocId]=useState(""); const [message,setMessage]=useState(""); const [busy,setBusy]=useState(false); const [refreshKey,setRefreshKey]=useState(0); const [pendingDocumentId,setPendingDocumentId]=useState("");
 const workerUrl=(process.env.NEXT_PUBLIC_LOCAL_WORKER_URL||"http://127.0.0.1:8765").replace(/\/$/,"");
 const supabase=createClient();
 async function loadDocs(){const {data}=await supabase.from("documents").select("id,title,grade,source_type,legacy_doc_id,local_pdf_present,page_count").order("created_at",{ascending:false});const rows=data||[];setDocs(rows);if(!attachDocId&&rows.length)setAttachDocId(rows.find((x:any)=>!x.local_pdf_present)?.id||rows[0].id);}
 useEffect(()=>{void loadDocs();},[]);
 async function attachLocalPdf(documentId:string,selectedFile:File){
  const supabase=createClient(); const {data:{session}}=await supabase.auth.getSession();
  if(!session?.access_token) throw new Error("登录状态已过期，请重新登录。");
  const form=new FormData(); form.append("file",selectedFile);
  const response=await fetch(`${workerUrl}/documents/${documentId}/pdf`,{method:"POST",headers:{Authorization:`Bearer ${session.access_token}`},body:form});
  const data=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(data.detail||data.error||"无法把 PDF 传到本机 OCR Worker。请确认本机 API 已启动。");
  return data;
 }
 async function createRecord(){
  if(!title.trim()&&!file){setMessage("请填写资料名称，或先选择 PDF。");return;}
  if(source!=="dictionary"&&!grade){setMessage("请选择年级。");return;}
  setBusy(true);setMessage("正在保存资料记录到 Supabase（不会上传 PDF 到 Supabase）…");
  try{
   const response=await fetch("/api/documents",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({source_type:source,grade:source==="dictionary"?"":grade,title:title.trim()||file?.name.replace(/\.pdf$/i,"")||"未命名资料",edition:source==="dictionary"?(edition.trim()||"待核实"):edition,original_filename:file?.name||"",legacy_doc_id:legacyDocId})});
   const data=await response.json(); if(!response.ok) throw new Error(data.error||"保存资料记录失败");
   setPendingDocumentId(data.document_id); setRefreshKey(x=>x+1);
   if(file){
    setMessage("资料记录已保存。正在把 PDF 传到本机 backend/local_pdfs（不会上传到 Supabase）…");
    const local=await attachLocalPdf(data.document_id,file);
    setMessage(`完成：PDF 已保存在本机。PDF 共 ${local.page_count} 页，已记录至 Supabase。原始 PDF 没有上传到 Supabase。`);
    setFile(null);setPendingDocumentId("");setLegacyDocId("");setRefreshKey(x=>x+1);await loadDocs();
   }else{setMessage(`资料记录已建立，ID：${data.document_id}。你可以稍后选择 PDF 上传到本机 OCR Worker。`);}
  }catch(e:any){setMessage(`操作未完全完成：${e.message||e}`);}finally{setBusy(false);await loadDocs();}
 }
 async function retryAttach(){if(!pendingDocumentId||!file)return;setBusy(true);setMessage("正在传送 PDF 到本机 Worker…");try{const d=await attachLocalPdf(pendingDocumentId,file);setMessage(`本机 PDF 已保存，共 ${d.page_count} 页。`);setPendingDocumentId("");setFile(null);setRefreshKey(x=>x+1);}catch(e:any){setMessage(`本机 PDF 上传失败：${e.message||e}`);}finally{setBusy(false);await loadDocs();}}
 async function attachToExisting(){if(!attachDocId||!attachFile){setAttachMessage("请选择已登记资料及 PDF。");return;}const target=docs.find((d:any)=>d.id===attachDocId);if(!window.confirm(target?.local_pdf_present?`“${target.title}”已有本机 PDF。用“${attachFile.name}”替换它？\n替换后请重新读取，页码必须与单元映射一致。`:`把“${attachFile.name}”附加到“${target?.title||"所选资料"}”？`))return;setBusy(true);setAttachMessage("正在把 PDF 传到本机 Worker…");try{const result=await attachLocalPdf(attachDocId,attachFile);setAttachMessage(`附加完成：本机 PDF 共 ${result.page_count} 页，Supabase 已记录页数；PDF 没有上传到 Supabase。`);setAttachFile(null);await loadDocs();setRefreshKey(x=>x+1);}catch(e:any){setAttachMessage(`附加失败：${e.message||e}`);}finally{setBusy(false);}}
 return <section className="stack"><h1>登记研究资料</h1><p className="muted">Supabase 只保存资料名称、年级、版本、PDF 页数与单元范围等记录，不保存原始 PDF。选取 PDF 后，浏览器会将文件直接发送到你自己的本机 Python Worker，储存在 backend/local_pdfs。先登记资料及单元范围，之后再启动 OCR。</p>
 <div className="panel stack"><h2>新增资料记录</h2><div className="form-grid"><label>资料类型<select className="input" value={source} onChange={e=>setSource(e.target.value)}><option value="textbook">课本</option><option value="activity_book">活动本</option><option value="teacher_guide">教师指南</option><option value="dictionary">词典</option></select></label>
 <label>年级<select className="input" value={grade} onChange={e=>setGrade(e.target.value)} disabled={source==="dictionary"}>{["一年级","二年级","三年级","四年级","五年级","六年级"].map(x=><option key={x}>{x}</option>)}</select></label>
 <label>资料标题<input className="input" value={title} onChange={e=>setTitle(e.target.value)} placeholder="例如：一年级《华文》课本"/></label><label>旧系统 doc_id（迁移单元映射用，可留空）<input className="input" value={legacyDocId} onChange={e=>setLegacyDocId(e.target.value)} placeholder="例如：1"/></label><label>版本／版次<input className="input" value={source==="dictionary"?edition:edition} onChange={e=>setEdition(e.target.value)} placeholder="例如：KSSR（增订版）"/></label></div>
 <label>PDF（可选；只传到本机 Worker，不会传到 Supabase）<input className="input" type="file" accept="application/pdf,.pdf" onChange={e=>setFile(e.target.files?.[0]||null)}/></label>
 <button className="button" disabled={busy} onClick={createRecord}>{busy?"处理中…":"保存资料记录"}</button>
 {pendingDocumentId&&file&&<button className="button secondary" disabled={busy} onClick={retryAttach}>重试上传 PDF 到本机（记录 ID：{pendingDocumentId.slice(0,8)}）</button>}
 {message&&<p className="muted">{message}</p>}</div>
 <div className="panel stack"><h2>为已登记资料附加／重新附加本机 PDF</h2><p className="muted">适用于已经从旧系统迁移了 documents 元数据和单元范围、但 PDF 尚未放进本机 backend/local_pdfs 的记录。这里只传到你的本机 Worker，不会传入 Supabase。</p><label>选择资料<select className="input" value={attachDocId} onChange={e=>setAttachDocId(e.target.value)}>{docs.map((d:any)=><option key={d.id} value={d.id}>{d.source_type}｜{d.grade||"—"}｜{d.title}｜旧ID：{d.legacy_doc_id||"—"}｜{d.local_pdf_present?"已有本机PDF":"尚未附加"}</option>)}</select></label><label>选择本机 PDF<input className="input" type="file" accept="application/pdf,.pdf" onChange={e=>setAttachFile(e.target.files?.[0]||null)}/></label><button className="button secondary" disabled={busy||!attachDocId||!attachFile} onClick={attachToExisting}>{busy?"处理中…":"附加 PDF 到本机 Worker"}</button>{attachMessage&&<p className="muted">{attachMessage}</p>}</div>
 <UnitRangeEditor refreshKey={refreshKey} onMappingsChange={()=>setRefreshKey(x=>x+1)}/><DocumentOCRQueue refreshKey={refreshKey}/>
 </section>;
}
