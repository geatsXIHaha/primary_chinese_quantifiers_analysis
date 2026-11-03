import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
export async function POST(request:Request){
 const {supabase,user,role}=await getSession();if(!user)return NextResponse.json({error:"请先登录"},{status:401});
 if(!role||!['admin','editor'].includes(role))return NextResponse.json({error:"没有编辑权限"},{status:403});
 const body=await request.json();const allowed=['ocr_document','classify_candidates','compare_dictionary','summarize_dictionary'];if(!allowed.includes(body.job_type))return NextResponse.json({error:"不支持的任务类型"},{status:400});
 if(body.job_type==='ocr_document'&&!body.payload?.document_id&&!body.document_id)return NextResponse.json({error:"请指定要执行 OCR 的资料"},{status:400});
 const payload=body.payload||body;
 const {data,error}=await supabase.from("jobs").insert({job_type:body.job_type,payload,created_by:user.id}).select("id").single();if(error)return NextResponse.json({error:error.message},{status:400});
 if(body.job_type==='ocr_document'&&payload.document_id) await supabase.from("documents").update({status:"ocr_queued"}).eq("id",payload.document_id);
 return NextResponse.json({ok:true,job_id:data.id});
}
