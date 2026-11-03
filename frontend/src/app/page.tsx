import DashboardCharts from "@/components/dashboard-charts";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export default async function HomePage() {
  let usage:any[]=[]; let quantifiers:any[]=[]; let norms:any[]=[]; let error="";
  try {
    const supabase=await createClient();
    const [a,b,c]=await Promise.all([
      supabase.rpc("dashboard_usage_by_grade"),
      supabase.rpc("dashboard_quantifier_counts"),
      supabase.rpc("dashboard_norm_counts")
    ]);
    if(a.error||b.error||c.error) error="尚未配置数据库或统计函数。请管理员完成 Supabase 初始化后刷新。";
    usage=a.data||[]; quantifiers=b.data||[]; norms=c.data||[];
  } catch { error="尚未连接研究数据库。"; }
  return <main className="container stack">
    <div><h1>研究数据仪表板</h1><p className="muted">课本、活动本与教师指南中28个重点量词的使用与词典规范对照。登录前可查看汇总；登录后才可修改原始研究资料。</p></div>
    {error&&<div className="panel muted">{error}</div>}
    <DashboardCharts usage={usage} quantifiers={quantifiers} norms={norms}/>
  </main>;
}
