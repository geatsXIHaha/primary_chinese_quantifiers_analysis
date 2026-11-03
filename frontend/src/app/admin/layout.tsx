import { requireEditor } from "@/lib/auth";
import AdminNav from "@/components/admin-nav";
export default async function AdminLayout({children}:{children:React.ReactNode}) {
  const {role}=await requireEditor();
  return <main className="container stack"><div className="panel"><AdminNav role={role}/></div>{children}</main>;
}
