"use client";
import { useState } from "react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid } from "recharts";

type Usage = {source_type:string; grade:string; occurrence_count:number};
type Quantifier = {source_type:string; classifier:string; grade:string; occurrence_count:number};
type Norm = {source_type:string; norm_result:string; occurrence_count:number};
const sourceLabel:Record<string,string> = {textbook:"课本",activity_book:"活动本",teacher_guide:"教师指南"};

export default function DashboardCharts({usage, quantifiers, norms}:{usage:Usage[];quantifiers:Quantifier[];norms:Norm[]}) {
  const grades=["一年级","二年级","三年级","四年级","五年级","六年级"];
  const [selectedGrade,setSelectedGrade]=useState("一年级");
  const usageRows=grades.map(grade=>({grade,...Object.fromEntries(["textbook","activity_book","teacher_guide"].map(s=>[sourceLabel[s],usage.filter(x=>x.grade===grade&&x.source_type===s).reduce((a,b)=>a+Number(b.occurrence_count),0)]))}));
  const selectedQuantifiers=Array.from(new Set(quantifiers.map(x=>x.classifier))).sort((a,b)=>a.localeCompare(b,"zh-CN"));
  const qRows=selectedQuantifiers.map(classifier=>({量词:classifier,...Object.fromEntries(["textbook","activity_book","teacher_guide"].map(s=>[sourceLabel[s],quantifiers.filter(x=>x.classifier===classifier&&x.grade===selectedGrade&&x.source_type===s).reduce((a,b)=>a+Number(b.occurrence_count),0)]))}));
  const normRows=["textbook","activity_book","teacher_guide"].map(source=>({资料类型:sourceLabel[source],...Object.fromEntries(["符合规范","明确不符合","待确认"].map(k=>[k,norms.filter(x=>x.source_type===source&&x.norm_result===k).reduce((a,b)=>a+Number(b.occurrence_count),0)]))}));
  return <div className="charts">
    <section className="panel chart-wide"><h2>图表一｜各资料类型 × 年级的量词使用总次数</h2><p className="muted">仅统计人工确认“是量词”且已审核的出现记录。</p><div style={{height:320}}><ResponsiveContainer width="100%" height="100%"><BarChart data={usageRows}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="grade"/><YAxis allowDecimals={false}/><Tooltip/><Legend/><Bar dataKey="课本"/><Bar dataKey="活动本"/><Bar dataKey="教师指南"/></BarChart></ResponsiveContainer></div></section>
    <section className="panel"><div className="form-grid" style={{alignItems:"end"}}><div><h2>图表二｜28个量词在不同资料中的使用次数</h2><p className="muted">选择年级后，比较该年级课本、活动本和教师指南中每个重点量词的已审核使用次数；未出现的量词显示为0。</p></div><label>选择年级<select className="input" value={selectedGrade} onChange={e=>setSelectedGrade(e.target.value)}>{grades.map(g=><option key={g}>{g}</option>)}</select></label></div><div style={{height:560}}><ResponsiveContainer width="100%" height="100%"><BarChart data={qRows} layout="vertical" margin={{left:12,right:16}}><CartesianGrid strokeDasharray="3 3"/><XAxis type="number" allowDecimals={false}/><YAxis type="category" dataKey="量词" width={46}/><Tooltip/><Legend/><Bar dataKey="课本"/><Bar dataKey="活动本"/><Bar dataKey="教师指南"/></BarChart></ResponsiveContainer></div></section>
    <section className="panel"><h2>图表三｜各资料类型的词典规范审核结果</h2><p className="muted">“待确认”包括未完成规范审核和证据不足的记录，不会被误算为不规范。</p><div style={{height:320}}><ResponsiveContainer width="100%" height="100%"><BarChart data={normRows}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="资料类型"/><YAxis allowDecimals={false}/><Tooltip/><Legend/><Bar dataKey="符合规范" stackId="a"/><Bar dataKey="明确不符合" stackId="a"/><Bar dataKey="待确认" stackId="a"/></BarChart></ResponsiveContainer></div></section>
  </div>;
}
