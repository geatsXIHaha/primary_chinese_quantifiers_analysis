import Link from "next/link";
import JobButton from "@/components/job-button";
import JobMonitor from "@/components/job-monitor";
import { createClient } from "@/lib/supabase/server";
export default async function AdminHome(){
 const s=await createClient();
 const [docs,occ,queue,dict]=await Promise.all([
  s.from("documents").select("id",{count:"exact",head:true}),
  s.from("occurrence_candidates").select("id",{count:"exact",head:true}),
  s.from("occurrence_review_queue").select("id",{count:"exact",head:true}),
  s.from("dictionary_entries").select("id",{count:"exact",head:true})
 ]);
 return <section className="stack"><h1>研究工作区</h1><div className="grid">
  {[['资料文件',docs.count??0],['量词使用候选',occ.count??0],['待人工审核',queue.count??0],['词典注释记录',dict.count??0]].map(([label,value])=><div className="panel" key={String(label)}><div className="muted">{label}</div><div className="metric">{value}</div></div>)}
 </div><div className="grid">
  <Link className="panel" href="/admin/curriculum"><h2>第一步｜教材必教语法量词 →</h2><p className="muted">管理量词、各年级单元的对应关系与词典义项。</p></Link>
  <Link className="panel" href="/admin/documents"><h2>第二、三步｜词典与教材 PDF →</h2><p className="muted">导入词典资料；上传课本、活动本、教师指南并建立页码—单元映射。</p></Link>
  <Link className="panel" href="/admin/occurrences/unreviewed"><h2>第四、五步｜审核与规范对照 →</h2><p className="muted">保留全部候选，分别完成量词判断和词典规范审核。</p></Link>
 </div><div className="grid">
  <div className="panel stack"><h2>第四步｜量词语境分类</h2><p className="muted">仅为 OCR 候选生成 AI 草稿，不会自动批准。</p><JobButton jobType="classify_candidates" label="为所有未分类候选运行 LLM" confirm="将调用 Kimi API 为所有尚未分类的候选生成 AI 草稿（会产生 API 费用；不会自动批准）。确定？"/></div>
  <div className="panel stack"><h2>第五步｜词典规范对照</h2><p className="muted">只处理人工确认是量词且已审核的实例，并要求词典简洁版已经审核。</p><JobButton jobType="compare_dictionary" label="执行词典规范对照（未对照／待词典审核）" confirm="将调用 Kimi API 对已审核量词执行词典规范对照（会产生 API 费用）。确定？"/><JobButton jobType="compare_dictionary" label="重新核对所有尚未人工确认的规范结果" force confirm="将重新生成所有尚未人工确认的规范对照草稿，覆盖现有 AI 建议。确定？"/></div>
 </div><p className="muted">刷新 OCR 或 LLM 任务不会删除人工审核字段；新的 OCR 结果会留有处理批次记录。</p><JobMonitor/></section>;
}
