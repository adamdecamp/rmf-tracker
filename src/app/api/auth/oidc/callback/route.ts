import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { audit, createSession } from "@/lib/auth";
import { finishLogin, STATE_COOKIE } from "@/lib/oidc";

export const dynamic = "force-dynamic";

/** The IdP redirects here with an authorization code; check it belongs to this browser, validate it, then start a session. */
export async function GET(req: Request) {
  let dest = "/";
  const jar = await cookies();
  const browserState = jar.get(STATE_COOKIE)?.value;
  jar.delete({ name: STATE_COOKIE, path: "/api/auth/oidc" });
  try {
    const u = await finishLogin(new URL(req.url).searchParams, browserState);
    await createSession(u.id, "single sign-on");
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    audit(null, "SSO sign-in failed", { details: { reason: m } });
    dest = "/login?err=" + encodeURIComponent(m);
  }
  redirect(dest);
}
