import Link from "next/link";
import { requireEditor } from "@/lib/auth";
import BulkReviewTable from "@/components/bulk-review-table";

type Search = { ai?: string; status?: string; q?: string; doc?: string; page?: string; size?: string };
const AI: [string, string][] = [["", "全部"], ["yes", "✓ 是量词"], ["no", "✗ 不是量词"], ["none", "? AI 无法判断／未分析"]];
const STATUS: [string, string][] = [["", "待确认"], ["confirmed", "已确认"], ["all", "全部"]];

// Bulk check of the LLM drafts: filter by the AI's verdict, tick rows, confirm them in one go.
export default async function AiReviewPage({ searchParams }: { searchParams: Promise<Search> }) {
 const sp = await searchParams; const { supabase } = await requireEditor();
 const page = Math.max(1, Number(sp.page || 1) || 1); const size = [100, 200, 500].includes(Number(sp.size)) ? Number(sp.size) : 100;
 const [{ data: docs }, { data: quantifiers }] = await Promise.all([
  supabase.from("documents").select("id,title,grade").neq("source_type", "dictionary").order("created_at", { ascending: false }),
  supabase.from("curriculum_quantifiers").select("classifier").eq("is_active", true).order("classifier"),
 ]);
 // Everything except the AI filter, so each AI option can show its own count.
 const base = (select: string, head = false) => {
  let query = supabase.from("occurrence_candidates").select(select, { count: "exact", head }).eq("is_active", true);
  if (sp.status === "confirmed") query = query.eq("is_reviewed", true).not("is_quantifier_final", "is", null);
  else if (sp.status !== "all") query = query.or("is_reviewed.eq.false,is_quantifier_final.is.null");
  if (sp.q) query = query.eq("classifier", sp.q);
  if (sp.doc) query = query.eq("document_id", sp.doc);
  return query;
 };
 const byAi = (query: any, ai?: string) => ai === "yes" ? query.eq("is_quantifier_ai", true) : ai === "no" ? query.eq("is_quantifier_ai", false) : ai === "none" ? query.is("is_quantifier_ai", null) : query;
 const [{ data, error, count }, ...counts] = await Promise.all([
  byAi(base("*"), sp.ai).order("grade").order("pdf_page").order("id").range((page - 1) * size, page * size - 1),
  ...AI.map(([value]) => byAi(base("id", true), value)),
 ]);
 if (error) return <p className="notice error">读取失败：{error.message}</p>;
 const total = count || 0; const pageCount = Math.max(1, Math.ceil(total / size));
 const params = (changes: Partial<Search>) => {
  const merged: Record<string, string> = {};
  for (const [k, value] of Object.entries({ ...sp, ...changes })) if (value) merged[k] = String(value);
  return `?${new URLSearchParams(merged)}`;
 };
 const backHref = `/admin/occurrences/ai-review${params({})}`;
 return <section className="stack">
  <h1>AI 结果批量确认</h1>
  <p className="muted">LLM 已为每个候选判断“是否量词”并分类。核对表中内容后勾选并点“确认所选”，即成为人工审核结果；有错的行点“编辑”逐条修改。只有<strong>已确认是量词</strong>的记录会进入量词总汇表，并用于第五步“词典规范对照”。</p>
  <div className="row">
   <span className="muted">状态：</span>
   {STATUS.map(([value, label]) => <Link key={value} className={`chip ${(sp.status || "") === value ? "active" : ""}`} href={params({ status: value, page: "" })}>{label}</Link>)}
   <span className="muted" style={{ marginLeft: 12 }}>AI 判断：</span>
   {AI.map(([value, label], i) => <Link key={value} className={`chip ${(sp.ai || "") === value ? "active" : ""} ${value}`} href={params({ ai: value, page: "" })}>{label}（{counts[i].count ?? 0}）</Link>)}
  </div>
  <form className="panel row" method="get">
   {sp.ai && <input type="hidden" name="ai" value={sp.ai} />}{sp.status && <input type="hidden" name="status" value={sp.status} />}
   <label>量词<select className="input" name="q" defaultValue={sp.q || ""}><option value="">全部</option>{(quantifiers || []).map((q: any) => <option key={q.classifier} value={q.classifier}>{q.classifier}</option>)}</select></label>
   <label>资料<select className="input" name="doc" defaultValue={sp.doc || ""}><option value="">全部</option>{(docs || []).map((d: any) => <option key={d.id} value={d.id}>{d.grade}｜{d.title}</option>)}</select></label>
   <label>每页<select className="input" name="size" defaultValue={String(size)}>{[100, 200, 500].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
   <button className="button secondary">筛选</button>{(sp.q || sp.doc) && <Link className="muted" href={params({ q: "", doc: "", page: "" })}>清除筛选</Link>}
   <span style={{ marginLeft: "auto" }}><strong>{total}</strong> 条｜第 {page}/{pageCount} 页</span>
  </form>
  <BulkReviewTable rows={data || []} confirmed={sp.status === "confirmed"} backHref={backHref} />
  <div className="row">{page > 1 && <Link className="button secondary" href={params({ page: String(page - 1) })}>← 上一页</Link>}{page < pageCount && <Link className="button secondary" href={params({ page: String(page + 1) })}>下一页 →</Link>}</div>
 </section>;
}
