import Link from "next/link";
import DashboardCharts from "@/components/dashboard-charts";
import ViewerOccurrences, { type ViewerSearch } from "@/components/viewer-occurrences";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";
export default async function HomePage({ searchParams }: { searchParams: Promise<ViewerSearch> }) {
  const sp = await searchParams;
  let usage:any[]=[]; let quantifiers:any[]=[]; let norms:any[]=[]; let error="";
  const { supabase, user } = await getSession();
  try {
    const [a,b,c]=await Promise.all([
      supabase.rpc("dashboard_usage_by_grade"),
      supabase.rpc("dashboard_quantifier_counts"),
      supabase.rpc("dashboard_norm_counts")
    ]);
    if(a.error||b.error||c.error) error="尚未配置数据库或统计函数。请管理员完成 Supabase 初始化后刷新。";
    usage=a.data||[]; quantifiers=b.data||[]; norms=c.data||[];
  } catch { error="尚未连接研究数据库。"; }
  const classifiers=[...new Set(quantifiers.map((q:any)=>String(q.classifier)))].sort();
  return <main className="container stack">
    <div><h1>研究数据仪表板</h1><p className="muted">课本、活动本与教师指南中28个重点量词的使用与词典规范对照。登录前可查看汇总；登录后可查看已确认的量词实例表，研究人员可修改原始研究资料。</p></div>
    {error&&<div className="panel muted">{error}</div>}
    <DashboardCharts usage={usage} quantifiers={quantifiers} norms={norms}/>
    {user ? <ViewerOccurrences supabase={supabase} sp={sp} classifiers={classifiers}/> :
      <div className="panel row"><span className="muted">课本、活动本、教师指南的量词实例表需要登录后查看。</span><Link className="button" href="/login">登录</Link></div>}
  </main>;
}
