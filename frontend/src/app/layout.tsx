import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { getSession } from "@/lib/auth";
import { signOut } from "@/app/login/actions";

export const metadata: Metadata = { title: "小学华文量词研究系统", description: "教材量词识别、审核与词典规范对照" };

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const { user, role } = await getSession();
  return <html lang="zh-CN"><body>
    <header className="topbar">
      <Link className="brand" href="/">小学华文量词研究系统</Link>
      <nav className="nav">
        <Link href="/">数据仪表板</Link>
        {user ? <>{role&&["admin","editor"].includes(role)&&<Link href="/admin">研究管理</Link>}<span className="muted">{user.email}</span><form action={signOut}><button className="button secondary">退出登录</button></form></> : <Link className="button" href="/login">登录后管理</Link>}
      </nav>
    </header>
    {children}
  </body></html>;
}
