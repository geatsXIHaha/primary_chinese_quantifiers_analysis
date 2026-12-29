"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const GROUPS: { title: string; links: [string, string][] }[] = [
  { title: "准备", links: [["/admin", "总览"], ["/admin/curriculum", "教材量词"], ["/admin/documents", "资料与 OCR"], ["/admin/dictionary", "词典注释"]] },
  { title: "审核", links: [["/admin/occurrences/ai-review", "AI 结果批量确认"], ["/admin/occurrences/unreviewed", "未审核候选"], ["/admin/occurrences/not_quantifier", "非量词归档"]] },
  { title: "量词总汇", links: [["/admin/occurrences/textbook", "课本"], ["/admin/occurrences/activity_book", "活动本"], ["/admin/occurrences/teacher_guide", "教师指南"]] },
  { title: "规范版", links: [["/admin/norm/textbook", "课本"], ["/admin/norm/activity_book", "活动本"], ["/admin/norm/teacher_guide", "教师指南"]] },
  { title: "输出", links: [["/admin/report", "量词统计"]] },
];

export default function AdminNav({ role }: { role: string }) {
  const path = usePathname();
  const active = (href: string) => href === "/admin" ? path === href : path === href || path.startsWith(`${href}/`);
  return <nav className="admin-nav">
    <span className="badge">{role}</span>
    {GROUPS.map(group => <div className="nav-group" key={group.title}>
      <span className="nav-group-title">{group.title}</span>
      {group.links.map(([href, label]) => <Link key={href} href={href} className={active(href) ? "nav-link active" : "nav-link"}>{label}</Link>)}
    </div>)}
  </nav>;
}
