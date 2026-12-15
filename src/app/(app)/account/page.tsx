import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { roleName } from "@/lib/rmf";
import { changePassword, bindMyCert, saveMyNotifications, startMfaSetup, disableMyMfa, regenMyMfaCodes } from "@/app/actions";
import { mfaState } from "@/lib/mfa";
import { moduleOn } from "@/lib/modules";
import { myTraining, STATUS_TONE } from "@/lib/training";
import { CodeField } from "@/components/TwoFactor";
import { get, q } from "@/lib/db";
import { pkiConfig, presentedCert, transport } from "@/lib/pki";
import { Back, Chip, Flash } from "@/components/ui";
import { robStatus } from "@/lib/access";
import { ApiTokens } from "@/components/ApiTokens";

import { requiredAppointmentRoles } from "@/lib/appointments";
export const metadata = { title: "Account" };

export default async function Account({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const me = (await q.get<{ email: string | null; email_reminders: number; cert_edipi: string | null; cert_upn: string | null; cert_subject: string | null; cert_bound_at: string | null }>("SELECT email, email_reminders, cert_edipi, cert_upn, cert_subject, cert_bound_at FROM users WHERE id = ?", u.id))!;
  const certOn = pkiConfig().enabled && transport() !== "none";
  const p = certOn ? await presentedCert() : null;
  const signIns = all<{ at: string; action: string; details: string | null }>(
    `SELECT at, action, details FROM audit_log
     WHERE (user_id = ? AND (action LIKE 'Login%' OR action LIKE 'Session%' OR action = 'Logout'))
        OR (user_id IS NULL AND action = 'Login failed' AND json_extract(details, '$.username') = ? COLLATE NOCASE)
     ORDER BY id DESC LIMIT 15`, u.id, u.username);
  const last = await q.get<{ last_login_at: string | null; last_login_ip: string | null; last_login_method: string | null }>("SELECT last_login_at, last_login_ip, last_login_method FROM users WHERE id = ?", u.id);
  const rb = robStatus(u.id);
  const roles = await q.all<{ system_id: number; name: string; role: string; signed_on: string | null; expires_on: string | null }>("SELECT r.system_id, s.name, r.role, a.signed_on, a.expires_on FROM (SELECT DISTINCT system_id, user_id, role FROM effective_roles) r JOIN systems s ON s.id = r.system_id LEFT JOIN role_appointments a ON a.system_id = r.system_id AND a.user_id = r.user_id AND a.role = r.role WHERE r.user_id = ? ORDER BY s.name", u.id);
  const today = new Date().toISOString().slice(0, 10);
  const appointRoles = requiredAppointmentRoles();
  const mfa = await mfaState(u);
  const training = moduleOn("training") ? await myTraining(u) : [];
  return (
    <>
      <div className="head"><div><h1>Account</h1><div className="sub">{u.display_name} ({u.username})</div></div></div>
      <Flash sp={sp} />
      <div className="grid g2">
        <div className="card"><h2>Your system roles</h2>{roles.map((r, i) => <div key={i}><Link href={`/systems/${r.system_id}`}>{r.name}</Link> — {roleName(r.role)}{r.signed_on ? <span className="small mut"> · appointed in writing {r.signed_on}{r.expires_on ? `, ${r.expires_on < today ? "ended" : "ends"} ${r.expires_on}` : ""}</span> : appointRoles.includes(r.role) ? <span className="small mut"> · <Link href={`/systems/${r.system_id}/prepare#roles`}>no written appointment recorded</Link></span> : null}</div>)}{!roles.length && <p className="mut">None assigned.</p>}<p className="small" style={{ marginTop: 8 }}><Link href="/access">Request access to a system</Link>{rb.current ? <span className="mut"> · Rules of behavior acknowledged {rb.ackAt?.slice(0, 10)}</span> : <span style={{ color: "var(--warn)" }}> · Rules of behavior not acknowledged for the current version</span>}</p></div>
        {certOn && (
          <form action={bindMyCert} className="card">
            <Back to="/account" />
            <h2>CAC / PIV</h2>
            {me.cert_edipi || me.cert_upn ? <p className="small">Linked: {me.cert_subject ?? "certificate"}{me.cert_edipi && <> · DoD ID {me.cert_edipi}</>}{me.cert_upn && <> · UPN {me.cert_upn}</>}</p> : <p className="small mut">No card linked yet.</p>}
            {p ? <p className="small">Presented now: <b>{p.id.cn}</b>{!p.valid && <span style={{ color: "var(--bad)" }}> — {p.error}</span>}</p> : <p className="small mut">Insert your card and reload to link it.</p>}
            {p?.valid && <button className="pri">Link this certificate to my account</button>}
          </form>
        )}
        <ApiTokens u={u} kinds={sp.kinds} />
        <form action={saveMyNotifications} className="card">
          <Back to="/account" />
          <h2>Email reminders</h2>
          <p className="small mut">A digest of deadlines and approvals on the systems where you hold a role, when your administrator has turned reminders on.</p>
          <label className="f">Email address<input type="email" name="email" defaultValue={me.email ?? ""} autoComplete="email" /></label>
          <label className="chk"><input type="checkbox" name="email_reminders" defaultChecked={!!me.email_reminders} /> Email me reminders</label>
          <button className="pri">Save</button>
        </form>
        <div className="card">
          <h2>Sign-in activity (AC-9)</h2>
          <p className="small">This sign-in: {last?.last_login_at ? <>{last.last_login_at.slice(0, 16)} UTC{last.last_login_ip ? ` from ${last.last_login_ip}` : ""}{last.last_login_method ? ` (${last.last_login_method})` : ""}</> : "—"}. Report anything you do not recognize to your ISSO.</p>
          <table className="small"><thead><tr><th scope="col">When (UTC)</th><th scope="col">Event</th></tr></thead>
            <tbody>{signIns.map((e, i) => <tr key={i}><td className="nowrap">{e.at.slice(0, 16)}</td><td>{e.action === "Login failed" ? <b style={{ color: "var(--bad)" }}>Failed sign-in attempt</b> : e.action}</td></tr>)}</tbody></table>
          {!signIns.length && <p className="small mut">No sign-in events recorded yet.</p>}
        </div>
        {training.length > 0 && (
          <div className="card" id="training">
            <h2>Your required training</h2>
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{training.map((t) => (
              <li key={t.course.id}><Chip v={t.status} tone={STATUS_TONE[t.status]} /> {t.course.name}{t.completed_on ? <span className="mut"> · completed {t.completed_on}{t.expires ? `, ${t.status === "Expired" ? "expired" : "expires"} ${t.expires}` : ""}</span> : <span className="mut"> · no completion recorded</span>}{t.course.description && <div className="mut">{t.course.description}</div>}</li>
            ))}</ul>
            <p className="small mut" style={{ margin: "8px 0 0" }}>Your administrator records completions. If one you finished is missing, send them the certificate.</p>
          </div>
        )}
        <div className="card" id="two-factor">
          <h2>Two-factor sign-in</h2>
          {mfa.enabled ? (
            <>
              <p className="small"><Chip v="On" tone="ok" /> since {mfa.enabledAt?.slice(0, 10)}. Password sign-ins ask for a code from your authenticator app. {mfa.recoveryLeft} of 10 recovery codes left{mfa.recoveryLeft <= 3 && <b style={{ color: "var(--warn)" }}>: make new ones soon</b>}.</p>
              <form action={regenMyMfaCodes}>
                <Back to="/account" />
                <details><summary className="small">Make new recovery codes</summary><p className="small mut">The old codes stop working.</p><CodeField /><button className="sm">Make new codes</button></details>
              </form>
              {mfa.required ? <p className="small mut" style={{ marginTop: 8 }}>Your administrator requires it for your account. To move it to a new phone, ask an administrator to reset it.</p> : (
                <form action={disableMyMfa} style={{ marginTop: 8 }}>
                  <Back to="/account" />
                  <details><summary className="small">Turn off two-factor sign-in</summary><CodeField recovery /><button className="sm danger">Turn off</button></details>
                </form>
              )}
            </>
          ) : (
            <form action={startMfaSetup}>
              <Back to="/account" />
              <p className="small">{mfa.required ? <b style={{ color: "var(--warn)" }}>Your administrator requires it: your next password sign-in will set it up if you don&apos;t now. </b> : null}Ask for a code from an authenticator app on your phone as well as your password (IA-2(1)). CAC/PIV and single sign-on don&apos;t need it.</p>
              <label className="f">Current password<input type="password" name="current" required autoComplete="current-password" /></label>
              <button className="pri">Set up two-factor sign-in</button>
            </form>
          )}
        </div>
        <form action={changePassword} className="card">
          <Back to="/account" />
          <h2>Change password</h2>
          <label className="f">Current password<input type="password" name="current" required autoComplete="current-password" /></label>
          <label className="f">New password (15+ characters)<input type="password" name="password" required minLength={15} autoComplete="new-password" /></label>
          <label className="f">Confirm<input type="password" name="confirm" required minLength={15} autoComplete="new-password" /></label>
          <button className="pri">Change password</button>
        </form>
      </div>
    </>
  );
}
