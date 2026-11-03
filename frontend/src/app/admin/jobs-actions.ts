"use server";
import { revalidatePath } from "next/cache";
import { requireEditor } from "@/lib/auth";
import { attempt } from "@/lib/action-result";

const ACTIVE = ["queued", "running"];
const stopped = () => ({ status: "cancelled", message: "已从网页停止", finished_at: new Date().toISOString() });

// The worker checks the job status after every page / batch and stops when it sees "cancelled".
export async function cancelJob(jobId: string) {
  return attempt(async () => {
    const { supabase } = await requireEditor();
    const { data, error } = await supabase.from("jobs").update(stopped()).eq("id", jobId).in("status", ACTIVE).select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error("这个任务已经结束，无需停止。");
    return "已发出停止指令；Worker 会在当前页／当前批次完成后停止。已读取的结果保留。";
  });
}

export async function stopDocumentReading(documentId: string) {
  return attempt(async () => {
    const { supabase } = await requireEditor();
    const { data, error } = await supabase.from("jobs").update(stopped())
      .eq("job_type", "ocr_document").eq("payload->>document_id", documentId).in("status", ACTIVE).select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error("这份资料没有正在进行或排队中的读取任务。");
    revalidatePath("/admin/documents");
    return "已停止读取；已读取的页面保留。";
  });
}

// Stops any reading job for the document and deletes everything reading produced:
// OCR runs, their pages, and every candidate from them that nobody has reviewed yet.
// Reviewed candidates and manually added ones are kept.
export async function clearDocumentReading(documentId: string) {
  return attempt(async () => {
    const { supabase, role } = await requireEditor();
    if (role !== "admin") throw new Error("只有管理员可以清除读取结果。");
    const { error: stopError } = await supabase.from("jobs").update(stopped())
      .eq("job_type", "ocr_document").eq("payload->>document_id", documentId).in("status", ACTIVE);
    if (stopError) throw new Error(stopError.message);

    const { count: kept } = await supabase.from("occurrence_candidates").select("id", { count: "exact", head: true })
      .eq("document_id", documentId).not("ocr_run_id", "is", null).eq("is_reviewed", true);
    const { data: removed, error: candError } = await supabase.from("occurrence_candidates").delete()
      .eq("document_id", documentId).not("ocr_run_id", "is", null).eq("is_reviewed", false).select("id");
    if (candError) throw new Error(candError.message);
    const { data: runs, error: runError } = await supabase.from("ocr_runs").delete().eq("document_id", documentId).select("id");
    if (runError) throw new Error(runError.message);

    const { data: doc } = await supabase.from("documents").select("local_pdf_present").eq("id", documentId).single();
    const { error: docError } = await supabase.from("documents")
      .update({ status: doc?.local_pdf_present ? "pdf_ready" : "metadata_only", ocr_page_count: 0 }).eq("id", documentId);
    if (docError) throw new Error(docError.message);

    revalidatePath("/admin/documents");
    revalidatePath("/admin/occurrences/unreviewed");
    return `已清除：${runs?.length || 0} 个读取批次、${removed?.length || 0} 条未审核候选。`
      + (kept ? `已审核的 ${kept} 条保留。` : "") + "本机 PDF 和单元映射保留，可重新读取。";
  });
}
