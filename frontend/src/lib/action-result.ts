import { unstable_rethrow } from "next/navigation";

export type ActionResult = { ok: boolean; message: string } | null;

// Server actions return their outcome instead of throwing: production builds hide thrown
// error messages, and the form needs to show "已保存" or the exact validation problem inline.
// Redirects (login expiry, "保存并下一条") are re-thrown so Next.js still performs them.
export async function attempt(run: () => Promise<string | void>, okMessage = "已保存。"): Promise<ActionResult> {
  try {
    return { ok: true, message: (await run()) || okMessage };
  } catch (error) {
    unstable_rethrow(error);
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}
