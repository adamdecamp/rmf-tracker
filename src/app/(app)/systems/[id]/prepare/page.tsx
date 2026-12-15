import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all, q } from "@/lib/db";
import { SYSTEM_ROLES, roleName, SEVERITIES, SYSTEM_TYPES, LIFECYCLES } from "@/lib/rmf";
import { appointmentPicture, appointmentKey, appointmentState } from "@/lib/appointments";
import { updateSystem, assignRole, removeRole, appointmentAction, registerSystem, addComponent, deleteComponent, addRisk, deleteRisk, setSystemUnitAction } from "@/app/actions";
import { unitTree, unitPath } from "@/lib/orgs";
import { TaskList } from "@/components/TaskList";
import { REVS } from "@/lib/rev";
import { get } from "@/lib/db";
import { Back, Chip, Flash, Hidden, Select, KeyedSelect } from "@/components/ui";
import { PeopleList, PersonPicker } from "@/components/PersonPicker";
import { RegistrationProfile } from "@/components/RegistrationProfile";
import { systemRequests } from "@/lib/access";
import { systemPersonnel, eligibilityNeeded } from "@/lib/personnel";
import { hasRole } from "@/lib/auth";
import { moduleOn } from "@/lib/modules";
import { systemTraining, worst, STATUS_TONE } from "@/lib/training";
import { agencyOptions, agencyLabel, agencyFrameworks } from "@/lib/agencies-core";
import { decisionFor } from "@/lib/applicability";

import { artifactChoices } from "@/lib/artifacts";
export const metadata = { title: "Prepare" };

export default async function Prepare({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, edit, can } = await loadSystem(params);
  const tree = unitTree();
  const sp = await searchParams;
  const back = `/systems/${sys.id}/prepare`;
  // Personnel security status (PS-3, PS-6) for the people holding roles here: status only, no dates; for administrators and the system's leads.
  const people = hasRole(u, sys.id, ["AO", "SO", "ISSM", "ISSO"]) ? systemPersonnel(sys.id) : null;
  // Required training of the people holding roles here (AT-3), for the same leads: names and status only.
  const trained = hasRole(u, sys.id, ["AO", "SO", "ISSM", "ISSO"]) && moduleOn("training") ? (await systemTraining(sys.id)).filter((p) => p.items.length) : [];
  const untrained = trained.filter((p) => worst(p.items.map((i) => i.status)) !== "Current");
  const roles = all<{ user_id: number; role: string; display_name: string; username: string; source: string; active: number }>("SELECT r.user_id, r.role, r.source, u.display_name, u.username, u.active FROM system_roles r JOIN users u ON u.id = r.user_id WHERE r.system_id = ? ORDER BY r.role", sys.id);
  const inherited = all<{ user_id: number; role: string; display_name: string; unit: string; active: number }>("SELECT DISTINCT er.user_id, er.role, u.display_name, o.name AS unit, u.active FROM effective_roles er JOIN users u ON u.id = er.user_id JOIN org_units o ON o.id = er.via_unit WHERE er.system_id = ? AND er.source = 'org' ORDER BY er.role, u.display_name", sys.id);
  const users = await q.all<{ id: number; display_name: string; username: string }>("SELECT id, display_name, username FROM users WHERE active = 1 ORDER BY display_name");
  const comps = await q.all<{ id: number; name: string; kind: string; vendor: string; version: string; location: string; ip_or_fqdn: string }>("SELECT * FROM components WHERE system_id = ? ORDER BY kind, name", sys.id);
  const risks = await q.all<{ id: number; title: string; threat: string; likelihood: string; impact: string; risk: string; response: string }>("SELECT * FROM risk_assessments WHERE system_id = ? ORDER BY id DESC", sys.id);
  const ro = !edit;
  const pendingAccess = systemRequests(sys.id);
  const ap = appointmentPicture(sys.id);
  const letters = artifactChoices(sys.id, all<{ artifact_id: number | null }>("SELECT artifact_id FROM role_appointments WHERE system_id = ?", sys.id).map((r) => r.artifact_id));
  const appoint = can(["SO", "ISSM"]);
  // Frameworks the supported agency (or its department) issues, with what has been decided for this system: suggestions only.
  const agencyFws = agencyFrameworks(sys.supported_agency).map((f) => ({ ...f, d: decisionFor(f.family, sys.id) }));
  const Appt = ({ userId, role, name }: { userId: number; role: string; name: string }) => {
    if (role === "VIEW") return null;
    const a = ap.appts.get(appointmentKey(userId, role));
    const st = appointmentState(a, ap.today);
    return (
      <div className="small">
        {a ? <>Appointed {a.signed_on}{a.appointed_by && ` by ${a.appointed_by}`}{a.reference && ` (${a.reference})`}{a.artifact_id && a.artifact_title && <> · <a href={`/api/artifacts/${a.artifact_id}`}>{a.artifact_title}</a></>}{a.expires_on && <> · ends {a.expires_on}</>}{st !== "Current" && <> <Chip v={st === "Ended" ? "Appointment ended" : "Appointment ending soon"} tone={st === "Ended" ? "bad" : "warn"} /></>}</>
          : ap.roles.includes(role) ? <Chip v="No written appointment" tone="warn" /> : null}
        {appoint && (
          <details>
            <summary>{a ? `Update ${role} appointment` : `Record ${role} appointment`}</summary>
            <form action={appointmentAction} className="row" style={{ alignItems: "flex-end", marginTop: 6 }} key={`${a?.signed_on ?? ""}|${a?.updated_at ?? ""}`}>
              <Back to={`${back}#roles`} /><Hidden name="system_id" value={sys.id} /><Hidden name="user_id" value={userId} /><Hidden name="role" value={role} /><Hidden name="op" value="save" />
              <label className="f">Signed<input type="date" name="signed_on" required max={new Date().toISOString().slice(0, 10)} defaultValue={a?.signed_on ?? ""} /></label>
              <label className="f">Signed by<input name="appointed_by" maxLength={300} defaultValue={a?.appointed_by} placeholder="Name, title" /></label>
              <label className="f">Reference<input name="reference" maxLength={200} defaultValue={a?.reference} placeholder="Memo or order number" /></label>
              <label className="f">Letter<KeyedSelect name="artifact_id" defaultValue={a?.artifact_id ?? ""}><option value="">Not uploaded</option>{letters.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</KeyedSelect></label>
              <label className="f">Ends<input type="date" name="expires_on" defaultValue={a?.expires_on ?? ""} /></label>
              <button className="sm" aria-label={`Save ${name}'s ${role} appointment`}>Save</button>
            </form>
            {a && <form action={appointmentAction} style={{ marginTop: 4 }}><Back to={`${back}#roles`} /><Hidden name="system_id" value={sys.id} /><Hidden name="user_id" value={userId} /><Hidden name="role" value={role} /><Hidden name="op" value="remove" /><button className="sm danger" aria-label={`Remove ${name}'s ${role} appointment`}>Remove appointment</button></form>}
          </details>
        )}
      </div>
    );
  };
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g-21">
        <form action={updateSystem} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <h2>System description (P-8, P-11, P-13, P-16, C-1)</h2>
          <div className="row">
            <label className="f" style={{ flex: 3 }}>Name<input name="name" defaultValue={sys.name} disabled={ro} /></label>
            <label className="f">Acronym<input name="acronym" defaultValue={sys.acronym ?? ""} disabled={ro} /></label>
          </div>
          <div className="row">
            <label className="f">Type<Select name="system_type" required value={sys.system_type} options={SYSTEM_TYPES} /></label>
            <label className="f">SP 800-53 revision<Select name="control_rev" required value={sys.control_rev} options={REVS.map((r) => ({ v: r.id, l: r.name }))} />{!!get("SELECT 1 AS x FROM system_controls WHERE system_id = ?", sys.id) && <span className="hint">Locked: controls are selected</span>}</label>
            <label className="f">Life cycle phase<Select name="lifecycle" required value={sys.lifecycle} options={LIFECYCLES} /></label>
          </div>
          <label className="f">Description<textarea name="description" defaultValue={sys.description} disabled={ro} /></label>
          <label className="f">Mission / business functions supported (P-8)<textarea name="mission" defaultValue={sys.mission} disabled={ro} /></label>
          <label className="f">Agency the system supports{!sys.supported_agency && <> <Chip v="Not answered" tone="warn" /></>}
            <KeyedSelect name="supported_agency" defaultValue={sys.supported_agency ?? ""} required disabled={ro}>
              <option value="" disabled>Choose an agency, or N/A</option>
              {agencyOptions().map((a) => <option key={a.v} value={a.v}>{a.l}</option>)}
            </KeyedSelect>
            <span className="hint">N/A for a commercial, state or internal system that supports no particular federal agency.</span>
          </label>
          {agencyFws.length > 0 && (
            <div className="small" style={{ margin: "-4px 0 10px" }}>
              <b>Frameworks from {agencyLabel(sys.supported_agency)} to consider</b> (suggested from the agency; nothing is decided until someone records it):
              <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{agencyFws.map((f) => (
                <li key={f.family}>{f.title}{f.issuer !== sys.supported_agency && <span className="mut"> ({f.issuer})</span>}{" "}
                  {f.d ? <Chip v={f.d.decision} tone={f.d.decision === "Applies" ? "ok" : f.d.decision === "Under review" ? "warn" : ""} /> : <Link href={`/frameworks/profiles/applicability?family=${encodeURIComponent(f.family)}&system=${sys.id}`}>Decide whether it applies</Link>}</li>
              ))}</ul>
            </div>
          )}
          <label className="f">Authorization boundary (P-11)<textarea name="boundary" defaultValue={sys.boundary} disabled={ro} /></label>
          <label className="f">Operating environment &amp; enterprise architecture placement (P-16)<textarea name="environment" defaultValue={sys.environment} disabled={ro} /></label>
          <label className="f">Interconnections / external services (summary; record each connection and its agreement on the <Link href={`/systems/${sys.id}/interconnections`}>Interconnections</Link> tab)<textarea name="interconnections" defaultValue={sys.interconnections} disabled={ro} /></label>
          <label className="f">Users and access (types of users, privileged roles)<textarea name="users_description" defaultValue={sys.users_description} disabled={ro} /></label>
          <Hidden name="is_ccp_present" value="1" /><Hidden name="privacy_pii_present" value="1" />
          <label className="chk"><input type="checkbox" name="is_ccp" defaultChecked={!!sys.is_ccp} disabled={ro} /> Common control provider</label>
          <label className="chk"><input type="checkbox" name="privacy_pii" defaultChecked={!!sys.privacy_pii} disabled={ro} /> Processes PII (privacy controls apply; see the privacy baseline overlay)</label>
          <p className="small mut" style={{ margin: "0 0 8px" }}>Set by the <Link href={`/systems/${sys.id}/privacy`}>privacy threshold analysis</Link> when it is saved.</p>
          {edit && <button className="pri">Save description</button>}
        </form>
        <div>
          <div className="card">
            <h2>Registration (P-18)</h2>
            {sys.registered_at ? <p><Chip v="Registered" tone="ok" /> {sys.registered_at.slice(0, 10)}</p> : (
              <>
                <p className="small mut">Registering records the system in the organization's inventory for management and oversight.</p>
                {can(["SO", "ISSM"]) && <form action={registerSystem}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button className="pri">Register system</button></form>}
              </>
            )}
            <p className="small" style={{ marginTop: 8 }}>Organization unit: <b>{unitPath(sys.org_unit_id) ?? "none"}</b></p>
            {!!u.is_admin && tree.length > 0 && (
              <form action={setSystemUnitAction} className="actions">
                <Back to={back} /><Hidden name="system_id" value={sys.id} />
                <KeyedSelect name="org_unit_id" aria-label="Organization unit" defaultValue={sys.org_unit_id ?? ""}><option value="">— none —</option>{tree.map((t) => <option key={t.id} value={t.id}>{"\u00a0\u00a0".repeat(t.depth)}{t.name}</option>)}</KeyedSelect>
                <button className="sm">Move system</button>
              </form>
            )}
          </div>
          <div className="card" id="roles">
            <h2>Roles &amp; stakeholders (P-1, P-9)</h2>
            {ap.conflicts.length > 0 && <ul className="small" style={{ paddingLeft: 18, margin: "0 0 10px" }}>{ap.conflicts.map((c, i) => <li key={i}><Chip v="Check" tone="warn" /> {c}</li>)}</ul>}
            {pendingAccess.length > 0 && <p className="small"><Chip v={`${pendingAccess.length} access request(s) pending`} tone="warn" /> {pendingAccess.map((a) => `${a.requester} (${a.role}, ${a.status.toLowerCase()})`).join("; ")}. <Link href="/inbox">Inbox</Link></p>}
            <table><thead className="sr-only"><tr><th scope="col">Role</th><th scope="col">Person</th><th scope="col">Actions</th></tr></thead><tbody>{roles.map((r) => (
              <tr key={r.role + r.user_id}>
                <td><Chip v={r.role} tone="info" /></td><td>{r.display_name}{!r.active && <> <Chip v="Account disabled" tone="bad" /></>}<div className="small mut">{roleName(r.role)}{r.source === "sso" && <span title="Granted by an identity-provider group. Removing it here lasts only until the person signs in again; change the group mapping or group membership instead, or assign the role by hand to keep it regardless of groups."> · from SSO group</span>}</div><Appt userId={r.user_id} role={r.role} name={r.display_name} /></td>
                <td>{can(["SO", "ISSM"]) && <form action={removeRole}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="user_id" value={r.user_id} /><Hidden name="role" value={r.role} /><button className="sm danger" aria-label={`Remove ${r.role} role from ${r.display_name}`}>Remove</button></form>}</td>
              </tr>
            ))}{inherited.map((r) => (
              <tr key={`org-${r.role}-${r.user_id}-${r.unit}`}>
                <td><Chip v={r.role} tone="info" /></td><td>{r.display_name}{!r.active && <> <Chip v="Account disabled" tone="bad" /></>}<div className="small mut">{roleName(r.role)} · inherited from {r.unit}</div><Appt userId={r.user_id} role={r.role} name={r.display_name} /></td>
                <td className="small mut">Change it on the Organization page</td>
              </tr>
            ))}</tbody></table>
            {can(["SO", "ISSM"]) && (
              <form action={assignRole} style={{ marginTop: 10 }}>
                <Back to={back} /><Hidden name="system_id" value={sys.id} />
                <div className="row">
                  <PeopleList id="role-people" people={users} /><label className="f">User<PersonPicker name="user_id" people={users} list="role-people" /></label>
                  <label className="f">Role<Select name="role" required options={SYSTEM_ROLES.map((r) => ({ v: r.id, l: `${r.id} — ${r.name}` }))} /></label>
                </div>
                <button>Assign role</button>
              </form>
            )}
            <p className="small mut" style={{ marginTop: 10 }}>The SCA should be independent of the system's developers and operators. The AO should not hold other roles on the system.
              {ap.roles.length ? ` Your organization appoints ${ap.roles.join(", ")} in writing; record each appointment and upload the signed letter on the Artifacts tab.` : ""}</p>
          </div>
        </div>
      </div>

      {trained.length > 0 && (
        <div className="card" id="training">
          <h2>Training of role holders (AT-3)</h2>
          <p className="small" style={{ marginTop: 0 }}><b>{trained.length - untrained.length}</b> of {trained.length} role holder{trained.length === 1 ? " is" : "s are"} current on the training required of them. {u.is_admin ? <>Records are kept on <Link href="/admin/training">Training</Link>.</> : "Administrators keep the records."}</p>
          {untrained.length > 0 && <div className="tx"><table>
            <thead><tr><th scope="col">Person</th><th scope="col">Not current</th></tr></thead>
            <tbody>{untrained.map((p) => (
              <tr key={p.id}><td>{u.is_admin ? <Link href={`/admin/training?person=${p.id}#person`}>{p.display_name}</Link> : p.display_name}</td>
                <td className="small">{p.items.filter((i) => i.status !== "Current").map((i) => <span key={i.course.id} style={{ marginRight: 10 }}><Chip v={i.status} tone={STATUS_TONE[i.status]} /> {i.course.name}</span>)}</td></tr>
            ))}</tbody>
          </table></div>}
        </div>
      )}

      {people && (eligibilityNeeded(people.classification) || people.bad + people.warn > 0) && (
        <div className="card" id="personnel">
          <h2>Personnel security (PS-3, PS-6)</h2>
          <p className="small mut" style={{ marginTop: 0 }}>
            {eligibilityNeeded(people.classification)
              ? `A ${people.classification} system: everyone holding a role here needs ${eligibilityNeeded(people.classification)} eligibility and a signed SF 312. `
              : "Problems found in the records of people holding roles here. "}
            {u.is_admin ? <>Records are kept on <Link href="/admin/personnel">Personnel security</Link>.</> : "Administrators keep the records."}
          </p>
          {people.rows.length > 0 && <p className="small" style={{ margin: "0 0 6px" }}><b>{people.rows.length - people.bad}</b> of {people.rows.length} role holder{people.rows.length === 1 ? "" : "s"} with no problem{people.warn ? `; ${people.warn} to check` : ""}.</p>}
          {people.rows.length === 0 ? <p className="small mut">No one holds a role on this system yet.</p> : (
            <div className="tx"><table>
              <thead><tr><th scope="col">Person</th><th scope="col">Roles</th><th scope="col">Status</th></tr></thead>
              <tbody>{people.rows.map((p) => (
                <tr key={p.user_id}>
                  <td>{u.is_admin ? <Link href={`/admin/personnel?edit=${p.user_id}#person-form`}>{p.display_name}</Link> : p.display_name}</td>
                  <td className="small">{p.roles}</td>
                  <td>{p.check.tone === "ok" ? <Chip v="OK" tone="ok" /> : <><Chip v={p.check.tone === "bad" ? "Not cleared" : "Check"} tone={p.check.tone} /><ul className="small" style={{ paddingLeft: 16, margin: "4px 0 0" }}>{[...p.check.problems, ...p.check.warnings].map((x, i) => <li key={i}>{x}</li>)}</ul></>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      )}

      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}><h2 style={{ margin: 0, flex: 1 }}>Assets &amp; components (P-10)</h2><Link className="btn sm" href={`/systems/${sys.id}/inventory`}>Full inventory</Link></div>
        <div className="tw"><table>
          <thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Vendor / version</th><th scope="col">Location</th><th scope="col">IP / FQDN</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{comps.map((c) => (
            <tr key={c.id}><td>{c.name}</td><td>{c.kind}</td><td>{c.vendor} {c.version}</td><td>{c.location}</td><td className="mono">{c.ip_or_fqdn}</td>
              <td>{edit && <form action={deleteComponent}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="id" value={c.id} /><button className="sm danger" aria-label={`Delete ${c.name}`}>Delete</button></form>}</td></tr>
          ))}</tbody>
        </table></div>
        {edit && (
          <form action={addComponent} style={{ padding: 16 }}>
            <Back to={back} /><Hidden name="system_id" value={sys.id} />
            <div className="row">
              <label className="f">Name<input name="name" required /></label>
              <label className="f">Type<Select name="kind" required value="Hardware" options={["Hardware", "Software", "Service", "Interconnection", "Data store"]} /></label>
              <label className="f">Vendor<input name="vendor" /></label>
              <label className="f">Version<input name="version" /></label>
              <label className="f">Location<input name="location" /></label>
              <label className="f">IP / FQDN<input name="ip_or_fqdn" /></label>
              <button className="auto">Add</button>
            </div>
          </form>
        )}
      </div>

      <RegistrationProfile systemId={sys.id} back={back} edit={can(["SO", "ISSM", "ISSO"])} />

      <div className="card tight">
        <h2>System risk assessment (P-14) <Link className="small" href={`/systems/${sys.id}/risks`}>Open the full risk register</Link></h2>
        <table>
          <thead><tr><th scope="col">Risk</th><th scope="col">Threat</th><th scope="col">Likelihood</th><th scope="col">Impact</th><th scope="col">Risk level</th><th scope="col">Response</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{risks.map((r) => (
            <tr key={r.id}><td>{r.title}</td><td className="small">{r.threat}</td><td>{r.likelihood}</td><td>{r.impact}</td><td><Chip v={r.risk} /></td><td>{r.response}</td>
              <td>{edit && <form action={deleteRisk}><Back to={back} /><Hidden name="id" value={r.id} /><button className="sm danger" aria-label={`Delete risk ${r.title}`}>Delete</button></form>}</td></tr>
          ))}</tbody>
        </table>
        {edit && (
          <form action={addRisk} style={{ padding: 16 }}>
            <Back to={back} /><Hidden name="system_id" value={sys.id} />
            <div className="row">
              <label className="f">Risk title<input name="title" required /></label>
              <label className="f">Threat source / event<input name="threat" /></label>
              <label className="f">Vulnerability / predisposing condition<input name="vulnerability" /></label>
            </div>
            <div className="row">
              <label className="f">Likelihood<Select name="likelihood" required value="Moderate" options={SEVERITIES} /></label>
              <label className="f">Impact<Select name="impact" required value="Moderate" options={SEVERITIES} /></label>
              <label className="f">Response<Select name="response" required value="Mitigate" options={["Accept", "Avoid", "Mitigate", "Share", "Transfer"]} /></label>
              <button className="auto">Add risk</button>
            </div>
            <p className="small mut">Risk level is derived from likelihood × impact using the SP 800-30 qualitative matrix.</p>
          </form>
        )}
      </div>

      <TaskList systemId={sys.id} step="prepare" back={back} canEdit={edit || can(["AO"])} />
    </>
  );
}
