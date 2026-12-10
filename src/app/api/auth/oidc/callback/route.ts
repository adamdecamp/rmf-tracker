import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { audit, createSession } from "@/lib/auth";
import { finishLogin, STATE_COOKIE } from "@/lib/oidc";

export const dynamic = "force-dynamic";

/** The IdP redirects here with an authorization code; validate it, then start a session. */
export async function GET(req: Request) {
  let dest = "/";
  try {
    const jar = await cookies(), bound = jar.get(STATE_COOKIE)?.value;
    jar.delete({ name: STATE_COOKIE, path: "/api/auth/oidc" });
    const u = await finishLogin(new URL(req.url).searchParams, bound);
    await createSession(u.id, "single sign-on");
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    audit(null, "SSO sign-in failed", { details: { reason: m } });
    dest = "/login?err=" + encodeURIComponent(m);
  }
  redirect(dest);
}
