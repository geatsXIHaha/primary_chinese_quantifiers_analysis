import { signIn } from "./actions";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{error?: string}> }) {
  const params = await searchParams;
  return <main className="container" style={{maxWidth:520}}>
    <section className="panel stack">
      <h1>研究人员登录</h1>
      <p className="muted">登录后可上传教材、审核量词实例、编辑词典资料及执行分析。未登录访客只能查看汇总图表。</p>
      {params.error && <p style={{color:"#b42318"}}>登录失败：{params.error}</p>}
      <form action={signIn} className="stack">
        <label>邮箱<input className="input" name="email" type="email" autoComplete="username" required /></label>
        <label>密码<input className="input" name="password" type="password" autoComplete="current-password" required /></label>
        <button className="button" type="submit">登录</button>
      </form>
      <p className="muted">账号由系统管理员建立；本版本不开放公开注册。</p>
    </section>
  </main>;
}
