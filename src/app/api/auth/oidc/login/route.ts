import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { audit } from "@/lib/auth";
import { startLogin, STATE_COOKIE, STATE_COOKIE_SECONDS } from "@/lib/oidc";

export const dynamic = "force-dynamic";

/** Start single sign-on: remember the state in this browser, then redirect it to the IdP. */
export async function GET() {
  let dest: string;
  try {
    const { url, state } = await startLogin();
    // Lax, so the IdP's redirect back (a top-level GET) carries it; scoped to the SSO routes.
    (await cookies()).set(STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: process.env.RMF_SECURE_COOKIES === "1", path: "/api/auth/oidc", maxAge: STATE_COOKIE_SECONDS });
    dest = url;
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    audit(null, "SSO sign-in could not start", { details: { reason: m } });
    dest = "/login?err=" + encodeURIComponent(m);
  }
  redirect(dest);
}
