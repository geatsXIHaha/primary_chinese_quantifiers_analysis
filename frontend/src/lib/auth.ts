import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// One auth check per request, shared by the root layout, admin layout and page.
// getClaims() verifies the session JWT locally against the project's cached signing keys
// instead of a network round trip to Supabase Auth on every call (getUser()).
export const getSession = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return { supabase, user: null, role: null };
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", claims.sub).maybeSingle();
  return { supabase, user: { id: claims.sub, email: String(claims.email || "") }, role: (profile?.role as string | undefined) ?? null };
});

export async function requireEditor() {
  const { supabase, user, role } = await getSession();
  if (!user) redirect("/login");
  if (!role || !["admin", "editor"].includes(role)) redirect("/");
  return { supabase, user, role };
}
