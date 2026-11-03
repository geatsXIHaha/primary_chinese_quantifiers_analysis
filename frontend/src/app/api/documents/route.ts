import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";

export async function POST(request: Request) {
  const { supabase, user, role } = await getSession();
  if (!user) return NextResponse.json({ error: "请先登录" }, { status: 401 });
  if (!role || !["admin", "editor"].includes(role)) return NextResponse.json({ error: "没有编辑权限" }, { status: 403 });

  const body = await request.json();
  const allowed = ["textbook", "activity_book", "teacher_guide", "dictionary"];
  if (!allowed.includes(body.source_type)) return NextResponse.json({ error: "资料类型无效" }, { status: 400 });
  if (body.source_type !== "dictionary" && !body.grade) return NextResponse.json({ error: "请填写年级" }, { status: 400 });
  const title = String(body.title || body.original_filename || "").trim();
  if (!title) return NextResponse.json({ error: "请填写资料名称" }, { status: 400 });

  const payload = {
    source_type: body.source_type, grade: body.grade || "", title,
    edition: body.edition || "", original_filename: String(body.original_filename || ""),
    local_pdf_present: false, local_pdf_filename: "", pdf_sha256: "",
    legacy_doc_id: String(body.legacy_doc_id || "").trim(),
    created_by: user.id, status: "metadata_only",
  };

  if (payload.legacy_doc_id) {
    const { data: existing, error: lookupError } = await supabase.from("documents")
      .select("id").eq("source_type", payload.source_type).eq("legacy_doc_id", payload.legacy_doc_id).maybeSingle();
    if (lookupError) return NextResponse.json({ error: lookupError.message }, { status: 400 });
    if (existing) {
      const updatePayload = { ...payload };
      delete (updatePayload as Partial<typeof payload>).local_pdf_present;
      delete (updatePayload as Partial<typeof payload>).local_pdf_filename;
      delete (updatePayload as Partial<typeof payload>).pdf_sha256;
      delete (updatePayload as Partial<typeof payload>).status;
      const { error } = await supabase.from("documents").update(updatePayload).eq("id", existing.id);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      return NextResponse.json({ ok: true, document_id: existing.id, updated_existing: true });
    }
  }
  const { data: doc, error } = await supabase.from("documents").insert(payload).select("id").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true, document_id: doc.id, updated_existing: false });
}
