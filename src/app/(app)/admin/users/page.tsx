import { requireAdminPage } from "@/lib/auth";
import { all } from "@/lib/db";
import { createUser, updateUser, setUserCertIds } from "@/app/actions";
import { Back, Chip, Flash, Hidden, fmtDate } from "@/components/ui";

export default async function Users({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const me = await requireAdminPage();
  const sp = await searchParams;
  const back = "/admin/users";
  const users = all<{ id: number; username: string; display_name: string; email: string | null; is_admin: number; active: number; locked_until: string | null; last_login_at: string | null; roles: string | null; cert_edipi: string | null; cert_upn: string | null; cert_subject: string | null; oidc_sub: string | null; oidc_iss: string | null; admin_source: string | null }>(
    "SELECT u.*, (SELECT group_concat(r.role || '@' || s.name || CASE WHEN r.source = 'sso' THEN ' (SSO)' ELSE '' END, ', ') FROM system_roles r JOIN systems s ON s.id = r.system_id WHERE r.user_id = u.id) roles FROM users u ORDER BY u.display_name");
  const now = new Date().toISOString();
  return (
    <>
      <div className="head"><div><h1>Users</h1><div className="sub">Accounts (AC-2). System roles are assigned on each system's Prepare page.</div></div></div>
      <Flash sp={sp} />
      <div className="card tight">
        <table>
          <thead><tr><th>User</th><th>Status</th><th>System roles · CAC/PIV identity</th><th>Last sign-in</th><th>Actions</th></tr></thead>
          <tbody>{users.map((u) => (
            <tr key={u.id}>
              <td><b>{u.display_name}</b><div className="small mut">{u.username}{u.email ? ` · ${u.email}` : ""}</div></td>
              <td><Chip v={u.active ? "Active" : "Disabled"} tone={u.active ? "ok" : "bad"} />{!!u.is_admin && <> <Chip v={u.admin_source === "sso" ? "Admin (SSO)" : "Admin"} tone="info" /></>}{u.locked_until && u.locked_until > now && <> <Chip v="Locked" tone="bad" /></>}{u.oidc_sub && <div title={`${u.oidc_iss} · ${u.oidc_sub}`}><Chip v="SSO linked" tone="info" /></div>}</td>
              <td className="small">{u.roles ?? <span className="mut">None</span>}
                <form action={setUserCertIds} className="actions" style={{ marginTop: 6 }} title={u.cert_subject ?? "CAC/PIV identifiers"}><Back to={back} /><Hidden name="user_id" value={u.id} />
                  <input name="cert_edipi" defaultValue={u.cert_edipi ?? ""} placeholder="DoD ID (EDIPI)" inputMode="numeric" style={{ width: 130 }} />
                  <input name="cert_upn" defaultValue={u.cert_upn ?? ""} placeholder="PIV UPN" style={{ width: 160 }} />
                  <button className="sm">Save</button></form>
              </td>
              <td className="small">{fmtDate(u.last_login_at)}</td>
              <td>
                {u.id !== me.id && (
                  <form action={updateUser} className="actions"><Back to={back} /><Hidden name="user_id" value={u.id} />
                    <button className="sm" name="op" value={u.active ? "disable" : "enable"}>{u.active ? "Disable" : "Enable"}</button>
                    <button className="sm" name="op" value={u.is_admin ? "revoke_admin" : "grant_admin"}>{u.is_admin ? "Remove admin" : "Make admin"}</button>
                    {u.locked_until && u.locked_until > now && <button className="sm" name="op" value="unlock">Unlock</button>}
                    {u.oidc_sub && <button className="sm" name="op" value="unlink_sso" title="The next SSO sign-in links the account again by the matching claim">Unlink SSO</button>}
                  </form>
                )}
                <details><summary className="small">Reset password</summary>
                  <form action={updateUser} className="actions" style={{ marginTop: 6 }}><Back to={back} /><Hidden name="user_id" value={u.id} /><Hidden name="op" value="reset" />
                    <input type="password" name="password" minLength={15} required autoComplete="new-password" placeholder="New password (15+)" style={{ width: 200 }} /><button className="sm">Set</button></form>
                </details>
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <form action={createUser} className="card" style={{ maxWidth: 760 }}>
        <Back to={back} />
        <h2>Create a user</h2>
        <div className="row">
          <label className="f">Username<input name="username" required autoComplete="off" /></label>
          <label className="f">Display name<input name="display_name" /></label>
          <label className="f">Email<input name="email" type="email" /></label>
        </div>
        <div className="row">
          <label className="f">Initial password<input type="password" name="password" minLength={15} required autoComplete="new-password" /></label>
          <label className="chk auto"><input type="checkbox" name="is_admin" /> Administrator</label>
          <button className="auto pri" style={{ marginBottom: 10 }}>Create</button>
        </div>
      </form>
    </>
  );
}
