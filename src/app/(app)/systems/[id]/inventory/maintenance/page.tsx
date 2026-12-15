import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { maintenancePicture, checkMaintenance, rosterMatch, rosterState, KINDS, MODES, DIAG_MEDIA, OFFSITE_MEDIA, type MaintRow, type RosterEntry } from "@/lib/maintenance";
import { saveMaintenance, deleteMaintenance, maintPersonAction, importMaintenance } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

import { artifactChoices } from "@/lib/artifacts";
export const metadata = { title: "Maintenance log" };

const MODE_TONE: Record<string, string> = { "On site": "info", "Nonlocal (remote)": "warn", "Off site": "warn" };

type Opt = { id: number; name: string };

function MaintForm({ sysId, back, r, comps, arts, sans, today, roster }: { sysId: number; back: string; r?: MaintRow | undefined; comps: Opt[]; arts: { id: number; title: string }[]; sans: Opt[]; today: string; roster: RosterEntry[] }) {
  const names = [...new Set(roster.map((e) => e.name.trim()).filter(Boolean))], orgs = [...new Set(roster.map((e) => e.organization.trim()).filter(Boolean))];
  const opts = (list: readonly string[]) => list.map((x) => <option key={x} value={x}>{x}</option>);
  return (
    <form action={saveMaintenance} className="card" id="maint-form">
      <Back to={back} /><Hidden name="system_id" value={sysId} />{r && <Hidden name="record_id" value={r.id} />}
      <h2>{r ? "Edit maintenance record" : "Record maintenance"}</h2>
      <h3>The work</h3>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Date"><input type="date" name="performed_on" required max={today} defaultValue={r?.performed_on ?? today} /></Field>
        <Field label="Kind"><KeyedSelect name="kind" defaultValue={r?.kind ?? "Corrective"}>{opts(KINDS)}</KeyedSelect></Field>
        <Field label="Where" hint="Nonlocal: over a network connection. Off site: the equipment left the facility."><KeyedSelect name="mode" defaultValue={r?.mode ?? "On site"}>{opts(MODES)}</KeyedSelect></Field>
        <Field label="Component" hint="From the Inventory tab"><KeyedSelect name="component_id" defaultValue={r?.component_id ?? ""}><option value="">None</option>{comps.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</KeyedSelect></Field>
      </div>
      <Field label="What was done"><textarea name="description" rows={2} required defaultValue={r?.description} maxLength={2000} /></Field>
      <Field label="Components removed or replaced" hint="With serial or property numbers"><input name="removed" defaultValue={r?.removed} maxLength={1000} /></Field>
      <h3>People (MA-2, MA-5)</h3>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Performed by" hint={roster.length ? "Name, or the team; suggestions come from the authorized list" : "Name, or the team"}><input name="performed_by" list="maint-people" defaultValue={r?.performed_by} maxLength={200} /></Field>
        <Field label="Organization" hint="Your own, or the vendor"><input name="organization" list="maint-orgs" defaultValue={r?.organization} maxLength={200} /></Field>
        <datalist id="maint-people">{names.map((x) => <option key={x} value={x} />)}</datalist>
        <datalist id="maint-orgs">{orgs.map((x) => <option key={x} value={x} />)}</datalist>
        <Field label="Approved by" hint="For off-site work, who approved removing it"><input name="approved_by" defaultValue={r?.approved_by} maxLength={200} /></Field>
      </div>
      <div className="grid g2" style={{ gap: 10 }}>
        <label className="f" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><input type="checkbox" name="authorized" value="1" defaultChecked={!!r?.authorized} /> On the authorized maintenance list, with the required access{roster.length ? " (checked against the list below)" : ""}</label>
        <Field label="Escort or monitor" hint="Who supervised personnel without the required access, or monitored the remote session"><input name="escort" defaultValue={r?.escort} maxLength={200} /></Field>
      </div>
      <h3>Tools and connections (MA-3, MA-4)</h3>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Maintenance tools used"><input name="tools" defaultValue={r?.tools} maxLength={500} /></Field>
        <Field label="Diagnostic or test media"><KeyedSelect name="diag_media" defaultValue={r?.diag_media ?? ""}><option value="">Not recorded</option>{opts(DIAG_MEDIA)}</KeyedSelect></Field>
        <fieldset className="f" style={{ border: 0, padding: 0, margin: "0 0 10px" }}>
          <legend className="small">Nonlocal sessions only</legend>
          <label style={{ display: "block" }}><input type="checkbox" name="mfa" value="1" defaultChecked={!!r?.mfa} /> Multifactor authentication used</label>
          <label style={{ display: "block" }}><input type="checkbox" name="session_ended" value="1" defaultChecked={!!r?.session_ended} /> Sessions and connections ended afterward</label>
        </fieldset>
      </div>
      <h3>Off-site work (MA-2c, MA-2d)</h3>
      <div className="grid g2" style={{ gap: 10 }}>
        <Field label="Storage media before it left"><KeyedSelect name="offsite_media" defaultValue={r?.offsite_media ?? ""}><option value="">Not recorded</option>{opts(OFFSITE_MEDIA)}</KeyedSelect></Field>
        <Field label="Sanitization record" hint="From the media sanitization log"><KeyedSelect name="sanitization_id" defaultValue={r?.sanitization_id ?? ""}><option value="">None</option>{sans.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</KeyedSelect></Field>
      </div>
      <h3>Afterward (MA-2e)</h3>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Controls checked by" hint="Who confirmed the affected security controls still work"><input name="checked_by" defaultValue={r?.checked_by} maxLength={200} /></Field>
        <Field label="Checked on"><input type="date" name="checked_on" max={today} defaultValue={r?.checked_on ?? ""} /></Field>
        <Field label="Work order or service report" hint="Upload it on the Artifacts tab first"><KeyedSelect name="artifact_id" defaultValue={r?.artifact_id ?? ""}><option value="">None</option>{arts.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</KeyedSelect></Field>
      </div>
      <Field label="Notes"><textarea name="notes" rows={2} defaultValue={r?.notes} maxLength={4000} /></Field>
      <div className="actions"><button className="pri">{r ? "Save" : "Record"}</button>{r && <Link className="btn" href={back}>Cancel</Link>}</div>
    </form>
  );
}

export default async function Maintenance({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, edit, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/inventory/maintenance`;
  const { list, roster, today, summary: s } = maintenancePicture(sys.id);
  const person = edit && sp.person ? roster.find((e) => e.id === Number(sp.person)) : undefined;
  const editing = edit && sp.edit ? list.find((r) => r.id === Number(sp.edit)) : undefined;
  const comps = all<Opt>("SELECT id, name FROM components WHERE system_id = ? AND kind IN ('Hardware', 'Software') ORDER BY name", sys.id);
  const arts = artifactChoices(sys.id, [editing?.artifact_id]);
  const sans = all<Opt>("SELECT id, performed_on || ' · ' || media_type || CASE WHEN serial <> '' THEN ' ' || serial ELSE '' END AS name FROM media_sanitization WHERE system_id = ? ORDER BY performed_on DESC, id DESC LIMIT 200", sys.id);
  // Keyed by record so switching between a new record and an edit remounts the form instead of reusing its inputs.
  const form = (r?: MaintRow) => <MaintForm key={r?.id ?? "new"} sysId={sys.id} back={back} r={r} comps={comps} arts={arts} sans={sans} today={today} roster={roster} />;
  return (
    <>
      <Flash sp={sp} />
      <div className="card">
        <div className="small"><Link href={`/systems/${sys.id}/inventory`}>Inventory</Link> ›</div>
        <h2 style={{ margin: "2px 0" }}>Maintenance log (MA-2)</h2>
        <p className="small mut" style={{ margin: "4px 0 0" }}>
          Record each maintenance action: when and what, who did it and who approved it, whether it was on site, remote or off site, the escort for anyone without the required access,
          what was removed or replaced, and who checked afterward that the security controls still work. MA-2, MA-3(2), MA-4 and MA-5 cover these records; SP 800-171 3.7.1 to 3.7.6 and CMMC MA.L2 ask the same.
        </p>
      </div>
      <div className="grid g4">
        <Kpi l="Records in the last year" v={s.lastYear} h={`${s.nonlocal} nonlocal · ${s.offsite} off site · ${s.total} in all`} />
        <Kpi l="Needing attention" v={<span style={{ color: s.attention ? "var(--warn)" : undefined }}>{s.attention}</span>} h="Approval, escort, sessions, media or the check afterward" />
        <Kpi l="Nonlocal without multifactor" v={<span style={{ color: s.noMfa ? "var(--bad)" : undefined }}>{s.noMfa}</span>} h="MA-4c; SP 800-171 3.7.5" />
        <Kpi l="Last recorded" v={s.last ?? "Never"} h={`${s.unchecked} without a check of the controls afterward`} />
      </div>

      {editing ? form(editing) : edit && form()}
      {edit && !editing && (
        <form action={importMaintenance} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <h2>Import a list</h2>
          <p className="small mut" style={{ marginTop: 0 }}>CSV or Excel (.xlsx), such as a ticketing system&apos;s export of maintenance tickets, a vendor&apos;s service report, or this log&apos;s own export. Each row needs a <b>Date</b> (or <b>Opened</b>) and a <b>Description</b> (or <b>Short description</b>). <b>Assigned to</b>, <b>Company</b>, <b>Configuration item</b> and this log&apos;s columns are read when present; remote and depot work is recognized from the words used. A record already logged with the same date, description and maintainer is skipped. Approvals, escorts and the check afterward are not in most exports, so record them after importing.</p>
          <input type="file" name="file" aria-label="Maintenance list (.csv or .xlsx)" accept=".csv,.tsv,.txt,.xlsx" required style={{ marginBottom: 8 }} />
          <button>Import</button>
        </form>
      )}

      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Log <span className="small mut" style={{ fontWeight: 400 }}>{list.length}</span></h2>
          <a className="btn sm" href={`/api/systems/${sys.id}/export/maintenance.csv`}>Export (CSV)</a>
        </div>
        <div className="tx">
          <table>
            <thead><tr><th scope="col">Date</th><th scope="col">Work</th><th scope="col">Where</th><th scope="col">People</th><th scope="col">Afterward</th><th scope="col">Attention</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{list.map((r) => {
              const k = checkMaintenance(r, roster);
              const listed = roster.length ? rosterMatch(r, roster) : null;
              const remote = r.mode === "Nonlocal (remote)";
              return (
                <tr key={r.id}>
                  <td className="small nowrap">{r.performed_on}</td>
                  <td className="small" style={{ maxWidth: 320 }}><b>{r.kind}</b>{r.component_name && ` · ${r.component_name}`}<div>{r.description}</div>{r.removed && <div className="mut">Removed or replaced: {r.removed}</div>}</td>
                  <td className="small"><Chip v={r.mode} tone={MODE_TONE[r.mode]} />{remote && <div className="mut">{r.mfa ? "Multifactor" : "No multifactor"} · {r.session_ended ? "ended" : "not recorded as ended"}</div>}{r.mode === "Off site" && <div className="mut">{r.offsite_media || "Media handling not recorded"}</div>}{r.mode === "Off site" && r.sanitization_on && <div><Link href={`/systems/${sys.id}/inventory/sanitization?edit=${r.sanitization_id}`}>Sanitization record of {r.sanitization_on}{r.sanitization_serial ? `, ${r.sanitization_serial}` : ""}</Link></div>}</td>
                  <td className="small">{r.performed_by || <span className="mut">Not recorded</span>}{r.organization && <span className="mut">, {r.organization}</span>}<div className="mut">{listed ? `On the list${listed.unescorted ? "" : " (escort required)"}` : roster.length ? "Not on the list" : r.authorized ? "On the authorized list" : "Not on the list"}{r.escort ? `; escorted by ${r.escort}` : !roster.length && r.authorized ? "" : listed?.unescorted ? "" : ", no escort"}</div>{r.approved_by && <div className="mut">Approved by {r.approved_by}</div>}</td>
                  <td className="small">{r.checked_by ? <>Checked by {r.checked_by}{r.checked_on ? ` ${r.checked_on}` : ""}</> : <span className="mut">No check recorded</span>}{r.artifact_id && r.artifact_title && <div><a href={`/api/artifacts/${r.artifact_id}`}>{r.artifact_title}</a></div>}</td>
                  <td className="small" style={{ maxWidth: 300 }}>{k.length ? k.map((x, i) => <div key={i} style={{ color: "var(--warn)" }}>{x}</div>) : <Chip v="Complete" tone="ok" />}</td>
                  <td className="nowrap">{edit && <>
                    <Link className="btn sm" aria-label={`Edit the maintenance record of ${r.performed_on}`} href={`${back}?edit=${r.id}#maint-form`}>Edit</Link>{" "}
                    {can(["SO", "ISSM", "ISSO"]) && <form action={deleteMaintenance} style={{ display: "inline" }}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="record_id" value={r.id} /><button className="sm danger" aria-label={`Delete the maintenance record of ${r.performed_on}`}>Delete</button></form>}
                  </>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
        {!list.length && <div className="empty">No maintenance recorded yet.</div>}
      </div>

      <div className="card tight" id="personnel">
        <div style={{ padding: "14px 16px 0" }}>
          <div className="actions"><h2 style={{ margin: 0, flex: 1 }}>Authorized maintenance personnel (MA-5) <span className="small mut" style={{ fontWeight: 400 }}>{roster.length}</span></h2>{roster.length > 0 && <a className="btn sm" href={`/api/systems/${sys.id}/export/maintenance-personnel.csv`}>Export (CSV)</a>}</div>
          <p className="small mut" style={{ margin: "4px 0 0" }}>
            The organizations and people allowed to maintain this system (MA-5a), and whether each holds the access to work without an escort (MA-5b). A whole organization can be listed by leaving the name blank.
            Once the list has entries, each record above is checked against it by name, or by organization, for the date of the work.
          </p>
        </div>
        <div className="tx">
          <table>
            <thead><tr><th scope="col">Name</th><th scope="col">Organization</th><th scope="col">Access held</th><th scope="col">Without an escort</th><th scope="col">Authorized until</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{roster.map((e) => {
              const st = rosterState(e, today);
              return (
                <tr key={e.id} className={st === "Expired" ? "dim" : undefined}>
                  <td className="small">{e.name || <span className="mut">Whole organization</span>}{e.notes && <div className="mut">{e.notes}</div>}</td>
                  <td className="small">{e.organization || "—"}</td>
                  <td className="small">{e.access || <span className="mut">Not recorded</span>}</td>
                  <td className="small">{e.unescorted ? "Yes" : "No, escort required"}</td>
                  <td className="small nowrap">{e.authorized_until ?? "No end date"} {st === "Expired" && <Chip v="Expired" tone="bad" />}</td>
                  <td className="nowrap">{edit && <>
                    <Link className="btn sm" aria-label={`Edit the list entry for ${e.name || e.organization}`} href={`${back}?person=${e.id}#personnel`}>Edit</Link>{" "}
                    {can(["SO", "ISSM", "ISSO"]) && <form action={maintPersonAction} style={{ display: "inline" }}><Back to={`${back}#personnel`} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="delete" /><Hidden name="person_id" value={e.id} /><button className="sm danger" aria-label={`Remove ${e.name || e.organization} from the list`}>Remove</button></form>}
                  </>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
        {!roster.length && <div className="empty">No one is listed yet. Until someone is, each record's own &ldquo;on the authorized list&rdquo; answer is used.</div>}
        {edit && (
          <form action={maintPersonAction} key={person?.id ?? "new-person"} style={{ padding: "0 16px 14px" }}>
            <Back to={`${back}#personnel`} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="save" />{person && <Hidden name="person_id" value={person.id} />}
            <h3>{person ? `Edit ${person.name || person.organization}` : "Add to the list"}</h3>
            <div className="grid g3" style={{ gap: 10 }}>
              <Field label="Name" hint="Blank to list the whole organization"><input name="name" defaultValue={person?.name} maxLength={200} /></Field>
              <Field label="Organization"><input name="organization" defaultValue={person?.organization} maxLength={200} /></Field>
              <Field label="Access held" hint="Such as a Secret clearance and a privileged account"><input name="access" defaultValue={person?.access} maxLength={300} /></Field>
              <Field label="Authorized until"><input type="date" name="authorized_until" defaultValue={person?.authorized_until ?? ""} /></Field>
              <Field label="Notes"><input name="notes" defaultValue={person?.notes} maxLength={2000} /></Field>
              <label className="f" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><input type="checkbox" name="unescorted" value="1" defaultChecked={!!person?.unescorted} /> May work without an escort</label>
            </div>
            <div className="actions"><button className="pri">{person ? "Save" : "Add"}</button>{person && <Link className="btn" href={`${back}#personnel`}>Cancel</Link>}</div>
          </form>
        )}
      </div>
    </>
  );
}
