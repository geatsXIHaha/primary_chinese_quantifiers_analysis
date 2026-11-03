"use server";
import { revalidatePath } from "next/cache";
import { requireEditor } from "@/lib/auth";
import { attempt } from "@/lib/action-result";

const CORE_VALUES = ["core", "review", "out_of_scope"];
const text = (formData: FormData, key: string) => String(formData.get(key) || "").trim();

export async function saveQuantifier(formData: FormData) {
  return attempt(async () => {
    const { supabase } = await requireEditor();
    const id = text(formData, "id");
    if (!id) throw new Error("缺少量词编号。");
    const active = formData.get("is_active") === "on";
    const { error } = await supabase.from("curriculum_quantifiers")
      .update({ notes: text(formData, "notes"), is_active: active }).eq("id", id);
    if (error) throw new Error(error.message);
    revalidatePath("/admin/curriculum");
    revalidatePath(`/admin/curriculum/${id}`);
    return active ? "量词资料已保存。" : "已保存；该量词已停用，不再参与候选提取。";
  });
}

function useFields(formData: FormData) {
  const included = text(formData, "included_in_core");
  if (!CORE_VALUES.includes(included)) throw new Error("研究范围必须是 core、review 或 out_of_scope。");
  const definition = text(formData, "definition_summary");
  if (!definition) throw new Error("请填写义项总结。");
  return {
    sense_label: text(formData, "sense_label"), usage_type: text(formData, "usage_type"),
    definition_summary: definition, grammar_pattern: text(formData, "grammar_pattern"),
    selectional_constraints: text(formData, "selectional_constraints"), included_in_core: included,
    uncertainty_note: text(formData, "uncertainty_note"),
    review_status: formData.get("approved") === "on" ? "approved" : "pending",
    reviewer_note: text(formData, "reviewer_note"),
  };
}

export async function saveDictionaryUse(formData: FormData) {
  return attempt(async () => {
    const { supabase } = await requireEditor();
    const id = text(formData, "id"), quantifierId = text(formData, "quantifier_id");
    if (!id) throw new Error("缺少义项编号。");
    const { error } = await supabase.from("dictionary_uses")
      .update({ ...useFields(formData), updated_at: new Date().toISOString() }).eq("id", id);
    if (error) throw new Error(error.message);
    revalidatePath("/admin/curriculum");
    revalidatePath(`/admin/curriculum/${quantifierId}`);
    return "义项已保存。";
  });
}

export async function addDictionaryUse(formData: FormData) {
  return attempt(async () => {
    const { supabase } = await requireEditor();
    const entryId = text(formData, "dictionary_entry_id"), quantifierId = text(formData, "quantifier_id");
    if (!entryId) throw new Error("该量词尚无词典注释，无法添加义项。");
    const { error } = await supabase.from("dictionary_uses").insert({
      dictionary_entry_id: entryId, ...useFields(formData), evidence_quote: text(formData, "evidence_quote"),
    });
    if (error) throw new Error(error.message);
    revalidatePath("/admin/curriculum");
    revalidatePath(`/admin/curriculum/${quantifierId}`);
    return "已新增义项。";
  });
}
