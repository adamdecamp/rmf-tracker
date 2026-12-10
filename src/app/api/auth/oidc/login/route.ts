import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { audit } from "@/lib/auth";
import { startLogin, STATE_COOKIE, STATE_MINUTES } from "@/lib/oidc";

export const dynamic = "force-dynamic";

/** Start single sign-on: redirect the browser to the IdP, remembering in a cookie which sign-in this browser started. */
export async function GET() {
  let dest: string;
  try {
    const { url, state } = await startLogin();
    // Lax, so the cookie comes back on the IdP's top-level redirect to the callback.
    (await cookies()).set(STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: process.env.RMF_SECURE_COOKIES === "1", path: "/api/auth/oidc", maxAge: STATE_MINUTES * 60 });
    dest = url;
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    audit(null, "SSO sign-in could not start", { details: { reason: m } });
    dest = "/login?err=" + encodeURIComponent(m);
  }
  redirect(dest);
}
