import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { roleName } from "@/lib/rmf";
import { changePassword, bindMyCert, saveMyNotifications } from "@/app/actions";
import { get } from "@/lib/db";
import { pkiConfig, presentedCert, transport } from "@/lib/pki";
import { Back, Flash } from "@/components/ui";

export default async function Account({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const me = get<{ email: string | null; email_reminders: number; cert_edipi: string | null; cert_upn: string | null; cert_subject: string | null; cert_bound_at: string | null }>("SELECT email, email_reminders, cert_edipi, cert_upn, cert_subject, cert_bound_at FROM users WHERE id = ?", u.id)!;
  const certOn = pkiConfig().enabled && transport() !== "none";
  const p = certOn ? await presentedCert() : null;
  const roles = all<{ system_id: number; name: string; role: string }>("SELECT r.system_id, s.name, r.role FROM system_roles r JOIN systems s ON s.id = r.system_id WHERE r.user_id = ? ORDER BY s.name", u.id);
  return (
    <>
      <div className="head"><div><h1>Account</h1><div className="sub">{u.display_name} ({u.username})</div></div></div>
      <Flash sp={sp} />
      <div className="grid g2">
        <div className="card"><h2>Your system roles</h2>{roles.map((r, i) => <div key={i}><Link href={`/systems/${r.system_id}`}>{r.name}</Link> — {roleName(r.role)}</div>)}{!roles.length && <p className="mut">None assigned.</p>}</div>
        {certOn && (
          <form action={bindMyCert} className="card">
            <Back to="/account" />
            <h2>CAC / PIV</h2>
            {me.cert_edipi || me.cert_upn ? <p className="small">Linked: {me.cert_subject ?? "certificate"}{me.cert_edipi && <> · DoD ID {me.cert_edipi}</>}{me.cert_upn && <> · UPN {me.cert_upn}</>}</p> : <p className="small mut">No card linked yet.</p>}
            {p ? <p className="small">Presented now: <b>{p.id.cn}</b>{!p.valid && <span style={{ color: "var(--bad)" }}> — {p.error}</span>}</p> : <p className="small mut">Insert your card and reload to link it.</p>}
            {p?.valid && <button className="pri">Link this certificate to my account</button>}
          </form>
        )}
        <form action={saveMyNotifications} className="card">
          <Back to="/account" />
          <h2>Email reminders</h2>
          <p className="small mut">A digest of deadlines and approvals on the systems where you hold a role, when your administrator has turned reminders on.</p>
          <label className="f">Email address<input type="email" name="email" defaultValue={me.email ?? ""} autoComplete="email" /></label>
          <label className="chk"><input type="checkbox" name="email_reminders" defaultChecked={!!me.email_reminders} /> Email me reminders</label>
          <button className="pri">Save</button>
        </form>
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
