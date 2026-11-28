import { redirect } from "next/navigation";
import { audit } from "@/lib/auth";
import { startLogin } from "@/lib/oidc";

export const dynamic = "force-dynamic";

/** Start single sign-on: redirect the browser to the IdP. */
export async function GET() {
  let dest: string;
  try { dest = await startLogin(); }
  catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    audit(null, "SSO sign-in could not start", { details: { reason: m } });
    dest = "/login?err=" + encodeURIComponent(m);
  }
  redirect(dest);
}
