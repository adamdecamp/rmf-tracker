import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { roleName } from "@/lib/rmf";
import { changePassword, bindMyCert, saveMyNotifications } from "@/app/actions";
import { get } from "@/lib/db";
import { pkiConfig, presentedCert, transport } from "@/lib/pki";
import { Back, Flash } from "@/components/ui";
import { robStatus } from "@/lib/access";
import { ApiTokens } from "@/components/ApiTokens";

import { requiredAppointmentRoles } from "@/lib/appointments";
export const metadata = { title: "Account" };

export default async function Account({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const me = get<{ email: string | null; email_reminders: number; cert_edipi: string | null; cert_upn: string | null; cert_subject: string | null; cert_bound_at: string | null }>("SELECT email, email_reminders, cert_edipi, cert_upn, cert_subject, cert_bound_at FROM users WHERE id = ?", u.id)!;
  const certOn = pkiConfig().enabled && transport() !== "none";
  const p = certOn ? await presentedCert() : null;
  const signIns = all<{ at: string; action: string; details: string | null }>(
    `SELECT at, action, details FROM audit_log
     WHERE (user_id = ? AND (action LIKE 'Login%' OR action LIKE 'Session%' OR action = 'Logout'))
        OR (user_id IS NULL AND action = 'Login failed' AND json_extract(details, '$.username') = ? COLLATE NOCASE)
     ORDER BY id DESC LIMIT 15`, u.id, u.username);
  const last = get<{ last_login_at: string | null; last_login_ip: string | null; last_login_method: string | null }>("SELECT last_login_at, last_login_ip, last_login_method FROM users WHERE id = ?", u.id);
  const rb = robStatus(u.id);
  const roles = all<{ system_id: number; name: string; role: string; signed_on: string | null; expires_on: string | null }>("SELECT r.system_id, s.name, r.role, a.signed_on, a.expires_on FROM (SELECT DISTINCT system_id, user_id, role FROM effective_roles) r JOIN systems s ON s.id = r.system_id LEFT JOIN role_appointments a ON a.system_id = r.system_id AND a.user_id = r.user_id AND a.role = r.role WHERE r.user_id = ? ORDER BY s.name", u.id);
  const today = new Date().toISOString().slice(0, 10);
  const appointRoles = requiredAppointmentRoles();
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
