import { redirect } from "next/navigation";
import { loginAction, certLoginAction } from "@/app/actions";
import { get, getSetting } from "@/lib/db";
import { pkiConfig, presentedCert, transport } from "@/lib/pki";
import { Flash } from "@/components/ui";
import { loginBanner } from "@/lib/auth";
import { oidcConfig, oidcReady } from "@/lib/oidc";
import { accountRequestsOn } from "@/lib/account-requests";
import Link from "next/link";

import logo from "@/assets/ramp-defense-logo.png";
export const metadata = { title: "Sign in" };

export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  if (!get("SELECT 1 AS x FROM users LIMIT 1")) redirect("/setup");
  const sp = await searchParams;
  const cfg = pkiConfig();
  const certOn = cfg.enabled && transport() !== "none";
  const p = certOn ? await presentedCert() : null;
  const sso = oidcReady() ? oidcConfig() : null;
  const pwHidden = (certOn && cfg.requireForUsers) || !!sso?.required;
  return (
    <main className="auth">
      <div className="card">
        <h1 className="brand-h1"><img className="brand-logo" src={logo.src} width={logo.width} height={logo.height} alt="RAMP Defense: Mission focused. Assessment ready." /></h1>
        <p className="brand-line">Risk Assessment Management Platform</p>
        <p className="mut">{getSetting("org_name")}</p>
        <div className="legal" role="note" aria-label="System use notification" style={{ whiteSpace: "pre-wrap", maxHeight: 260, overflowY: "auto" }}>{loginBanner().text}</div>
        <Flash sp={sp} />
        {sso && <a className="btn pri" href="/api/auth/oidc/login" style={{ display: "block", textAlign: "center", marginBottom: 14 }}>I agree — {sso.label}</a>}
        {certOn && (
          <form action={certLoginAction} style={{ marginBottom: 18 }}>
            {p ? (
              <p className="small">Certificate: <b>{p.id.cn}</b>{p.id.edipi && <> · DoD ID {p.id.edipi}</>}{!p.valid && <span style={{ color: "var(--bad)" }}><br />{p.error}</span>}</p>
            ) : <p className="small mut">No certificate presented. Insert your CAC/PIV and reload; choose the authentication certificate when your browser asks.</p>}
            <button className="pri" style={{ width: "100%" }} disabled={!p || !p.valid}>I agree — sign in with CAC/PIV</button>
          </form>
        )}
        {pwHidden ? (
          <details>
            <summary className="small mut">Administrator break-glass or external assessor sign-in</summary>
            <PasswordForm />
          </details>
        ) : (
          <>
            {(certOn || sso) && <p className="small mut" style={{ textAlign: "center" }}>or sign in with a password</p>}
            <PasswordForm />
          </>
        )}
        {!pwHidden && accountRequestsOn() && <p className="small" style={{ textAlign: "center", marginTop: 14 }}>New here? <Link href="/request-account">Request an account</Link> · <Link href="/request-account/status">Check on a request</Link></p>}
      </div>
    </main>
  );
}

function PasswordForm() {
  return (
    <form action={loginAction} style={{ marginTop: 8 }}>
      <label className="f">Username<input name="username" autoComplete="username" required /></label>
      <label className="f">Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <button style={{ width: "100%" }}>I agree — sign in</button>
    </form>
  );
}
