import { all } from "@/lib/db";
import { unitTree, unitRoles, systemsByUnit, descendants, units as allUnits } from "@/lib/orgs";
import { SYSTEM_ROLES, roleName } from "@/lib/rmf";
import { orgUnitAction } from "@/app/actions";
import { Back, Chip, Hidden, KeyedSelect } from "@/components/ui";

export function OrgUnits({ admin, back }: { admin: boolean; back: string }) {
  const tree = unitTree();
  const roles = unitRoles();
  const systems = systemsByUnit();
  const users = admin ? all<{ id: number; display_name: string; username: string }>("SELECT id, display_name, username FROM users WHERE active = 1 ORDER BY display_name") : [];
  const raw = allUnits();
  const unplaced = systems.filter((s) => s.org_unit_id == null);
  const Act = ({ children }: { children: React.ReactNode }) => <form action={orgUnitAction} className="actions" style={{ marginTop: 6 }}><Back to={back} />{children}</form>;
  const parentOptions = (exclude?: number) => {
    const no = exclude ? descendants(raw, exclude) : new Set<number>();
    return tree.filter((u) => !no.has(u.id)).map((u) => <option key={u.id} value={u.id}>{"  ".repeat(u.depth)}{u.name}</option>);
  };
  return (
    <div className="card" id="units">
      <h2>Organization units</h2>
      <p className="small">Group systems by component, command and program office. A role granted on a unit (for example the AO or ISSM for a command) applies to every system in that unit and the units below it, in addition to roles granted on each system. Administrators manage units, unit roles, and which unit each system belongs to (on the system&apos;s Prepare step).</p>
      {tree.length > 0 && (
        <table className="small">
          <thead><tr><th scope="col">Unit</th><th scope="col" className="num">Systems</th><th scope="col">Roles granted on the unit</th></tr></thead>
          <tbody>{tree.map((u) => {
            const here = systems.filter((s) => s.org_unit_id === u.id);
            const below = systems.filter((s) => s.org_unit_id != null && descendants(raw, u.id).has(s.org_unit_id)).length;
            const rs = roles.filter((r) => r.org_unit_id === u.id);
            return (
              <tr key={u.id}>
                <td style={{ paddingLeft: 8 + u.depth * 18 }}><b>{u.name}</b>
                  {admin && (
                    <details><summary className="small">Manage</summary>
                      <Act><Hidden name="op" value="update" /><Hidden name="unit_id" value={u.id} />
                        <label className="f">Name<input name="name" required defaultValue={u.name} /></label>
                        <label className="f">Parent<KeyedSelect name="parent_id" defaultValue={u.parent_id ?? ""}><option value="">— top level —</option>{parentOptions(u.id)}</KeyedSelect></label>
                        <button className="sm">Save</button>
                      </Act>
                      <Act><Hidden name="op" value="grant" /><Hidden name="unit_id" value={u.id} />
                        <label className="f">Person<KeyedSelect name="user_id" required defaultValue=""><option value="" disabled>Choose…</option>{users.map((x) => <option key={x.id} value={x.id}>{x.display_name} ({x.username})</option>)}</KeyedSelect></label>
                        <label className="f">Role<KeyedSelect name="role" required>{SYSTEM_ROLES.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</KeyedSelect></label>
                        <button className="sm">Grant role</button>
                      </Act>
                      <Act><Hidden name="op" value="delete" /><Hidden name="unit_id" value={u.id} /><button className="sm danger" aria-label={`Delete unit ${u.name}`}>Delete unit</button></Act>
                    </details>
                  )}
                </td>
                <td className="num">{here.length}{below > here.length && <div className="mut">{below} incl. sub-units</div>}</td>
                <td>{rs.length ? rs.map((r) => (
                  <div key={`${r.role}-${r.user_id}`} className="actions"><Chip v={r.role} tone="info" /> {r.display_name}{!r.active && <> <Chip v="Account disabled" tone="bad" /></>}{r.source === "sso" && <span className="small mut" title="Granted by an identity-provider group. Removing it here lasts only until the person signs in again; change the group mapping or membership instead."> (SSO)</span>}
                    {admin && <form action={orgUnitAction}><Back to={back} /><Hidden name="op" value="revoke" /><Hidden name="unit_id" value={u.id} /><Hidden name="user_id" value={r.user_id} /><Hidden name="role" value={r.role} /><button className="sm" aria-label={`Remove ${roleName(r.role)} role from ${r.display_name} on ${u.name}`}>Remove</button></form>}
                  </div>
                )) : <span className="mut">None</span>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      )}
      {!tree.length && <p className="small mut">No units yet.</p>}
      {unplaced.length > 0 && tree.length > 0 && <p className="small">Not in any unit: {unplaced.map((s) => s.name).join(", ")}.</p>}
      {admin && (
        <form action={orgUnitAction} className="row" style={{ marginTop: 8 }}>
          <Back to={back} /><Hidden name="op" value="create" />
          <label className="f" style={{ flex: 2 }}>New unit<input name="name" required placeholder="For example: Naval Information Warfare Systems Command" /></label>
          <label className="f">Under<KeyedSelect name="parent_id" defaultValue=""><option value="">— top level —</option>{parentOptions()}</KeyedSelect></label>
          <button className="auto" style={{ marginBottom: 10 }}>Add unit</button>
        </form>
      )}
    </div>
  );
}
