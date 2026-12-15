import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { facilityPicture, FACILITY_KINDS, APPROVED_LEVELS, FACILITY_STATUSES, FACILITY_REVIEW_LEAD_DAYS, type FacilityRow, facilityState } from "@/lib/facility";
import { saveFacility, deleteFacility, copyFacility, retireFacility, importFacilitySheet } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, KeyedSelect } from "@/components/ui";

import { all } from "@/lib/db";
import { visibleSystemIds } from "@/lib/auth";
import { ownerChoices } from "@/lib/assign";
import { artifactChoices } from "@/lib/artifacts";
export const metadata = { title: "Facilities" };

function FacilityForm({ sysId, back, f, today, people, arts }: { sysId: number; back: string; f?: FacilityRow | undefined; today: string; people: { id: number; name: string }[]; arts: { id: number; title: string }[] }) {
  const opts = (list: readonly string[]) => list.map((x) => <option key={x} value={x}>{x}</option>);
  return (
    <form action={saveFacility} className="card" id="facility-form" key={`facility-${f?.id ?? "new"}`}>
      <Back to={back} /><Hidden name="system_id" value={sysId} />{f && <Hidden name="facility_id" value={f.id} />}{f && <Hidden name="seen_at" value={(f as { updated_at?: string | null }).updated_at ?? ""} />}
      <h2>{f ? `Edit ${f.name}` : "Add a facility"}</h2>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Facility or room"><input name="name" required maxLength={300} defaultValue={f?.name} placeholder="Bldg 12, Room 104" /></Field>
        <Field label="Location"><input name="location" maxLength={300} defaultValue={f?.location} placeholder="Installation, city" /></Field>
        <Field label="Status"><KeyedSelect name="status" defaultValue={f?.status ?? "In use"}>{opts(FACILITY_STATUSES)}</KeyedSelect></Field>
        <Field label="Kind of area"><KeyedSelect name="kind" defaultValue={f?.kind ?? ""}><option value="">Not recorded</option>{opts(FACILITY_KINDS)}</KeyedSelect></Field>
        <Field label="Approved for" hint="The highest classification the area is approved to hold or process"><KeyedSelect name="approved_level" defaultValue={f?.approved_level ?? ""}><option value="">Not recorded</option>{opts(APPROVED_LEVELS)}</KeyedSelect></Field>
        <Field label="Accreditation or approval reference"><input name="approval_ref" maxLength={200} defaultValue={f?.approval_ref} /></Field>
        <Field label="Approved by" hint="Such as the cognizant security office"><input name="approved_by" maxLength={200} defaultValue={f?.approved_by} /></Field>
        <Field label="Approved on"><input type="date" name="approved_on" max={today} defaultValue={f?.approved_on ?? ""} /></Field>
        <Field label="Review or re-inspection due"><input type="date" name="review_due" defaultValue={f?.review_due ?? ""} /></Field>
        <Field label="Approval document" hint="The approval letter or accreditation record; upload it on the Artifacts tab first"><KeyedSelect name="artifact_id" defaultValue={f?.artifact_id ?? ""}><option value="">None</option>{arts.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</KeyedSelect></Field>
        <Field label="Owner" hint="Who keeps the approval current; gets its review reminders instead of the ISSM and ISSO"><KeyedSelect name="owner_id" defaultValue={f?.owner_id ?? ""}><option value="">None</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</KeyedSelect></Field>
      </div>
      <Field label="Notes" hint="Keep details of the area's protections in the security plan, not here"><textarea name="notes" rows={2} maxLength={4000} defaultValue={f?.notes} /></Field>
      <div className="actions"><button className="pri">{f ? "Save" : "Add"}</button>{f && <Link className="btn" href={back}>Cancel</Link>}</div>
    </form>
  );
}

export default async function Facilities({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, edit } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/inventory/facilities`;
  const { classification, rows: every, problems } = facilityPicture(sys.id);
  const showRetired = sp.retired === "1", retired = every.filter((r) => r.f.status === "Retired").length;
  const rows = showRetired ? every : every.filter((r) => r.f.status !== "Retired");
  const editing = sp.edit ? every.find((r) => r.f.id === Number(sp.edit))?.f : undefined;
  const today = new Date().toISOString().slice(0, 10);
  const classified = ["Confidential", "Secret", "Top Secret"].includes(classification);
  const people = ownerChoices(sys.id, editing?.owner_id);
  const arts = artifactChoices(sys.id, [editing?.artifact_id]);
  // Facilities other visible systems list that this one doesn't, for copying.
  const ids = visibleSystemIds(u), mine = new Set(every.map((r) => r.f.name.toLowerCase()));
  const others = all<{ id: number; name: string; system_id: number; system: string; approved_level: string }>(
    "SELECT f.id, f.name, f.system_id, s.name AS system, f.approved_level FROM facilities f JOIN systems s ON s.id = f.system_id WHERE f.system_id <> ? AND f.status = 'In use' AND s.disposed_at IS NULL ORDER BY f.name, s.name", sys.id)
    .filter((o) => (ids === "all" || ids.includes(o.system_id)) && !mine.has(o.name.toLowerCase()));
  return (
    <>
      <div className="head"><div><h2 className="doc-title">Facilities</h2><div className="sub">Where the system runs, and each area&apos;s approval for classified processing (PE-2, PE-3, PE-18). <Link href={`/systems/${sys.id}/inventory`}>Inventory</Link> · <a href={`/api/systems/${sys.id}/export/facilities.csv`}>Download CSV</a> · <Link href="/facilities">All systems</Link></div></div></div>
      <Flash sp={sp} />
      <div className="card">
        <p className="small" style={{ margin: 0 }}>
          {classified
            ? <>A <b>{classification}</b> system (from its registration profile): every facility it runs in needs approval for {classification} or higher. That means a SCIF (ICD 705), an open storage area (DoDM 5200.01, Volume 3) or a contractor closed area (32 CFR 117.15). </>
            : <>The registration profile gives the classification as {classification || "not set"}, so no approval for classified processing is checked. </>}
          Reviews due within {FACILITY_REVIEW_LEAD_DAYS} days are flagged.
        </p>
        {problems.length > 0 && <ul className="small" style={{ paddingLeft: 18, margin: "8px 0 0" }}>{problems.map((p, i) => <li key={i}><Chip v="Check" tone="bad" /> {p}</li>)}</ul>}
      </div>

      {edit && !editing && others.length > 0 && (
        <form action={copyFacility} className="card tight" style={{ padding: 12 }}>
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <div className="row">
            <label className="f">Copy a facility another system lists (the same building or SCIF), with its approval<KeyedSelect name="source_id" required defaultValue=""><option value="" disabled>Choose…</option>{others.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.system}{o.approved_level ? `, approved for ${o.approved_level}` : ""})</option>)}</KeyedSelect></label>
            <button className="auto sm" style={{ marginBottom: 10 }}>Copy</button>
          </div>
        </form>
      )}
      {edit && !editing && (
        <form action={importFacilitySheet} className="card tight" style={{ padding: 12 }}>
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <div className="row">
            <label className="f">Import a list (CSV or Excel), such as the security office&apos;s approved areas or this page&apos;s CSV: Facility is required<input type="file" name="file" required accept=".csv,.tsv,.txt,.xlsx" /></label>
            <button className="auto sm" style={{ marginBottom: 10 }}>Import list</button>
          </div>
        </form>
      )}
      {edit && <FacilityForm sysId={sys.id} back={editing ? `${back}?edit=${editing.id}#facility-form` : back} f={editing} today={today} people={people} arts={arts} />}
      {edit && editing && (
        <form action={deleteFacility} className="card tight">
          <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="facility_id" value={editing.id} />
          <button className="sm danger">Delete this facility</button> <span className="small mut">Mark it retired instead to keep the record.</span>
        </form>
      )}

      <div className="card">
        <h2>Facilities</h2>
        {retired > 0 && <p className="small" style={{ marginTop: 0 }}>{showRetired ? <Link href={back}>Hide the {retired} retired</Link> : <Link href={`${back}?retired=1`}>Show the {retired} retired</Link>}</p>}
        {rows.length === 0 ? <p className="small mut">{retired ? "No facilities in use or planned." : "No facilities recorded."}</p> : (
          <div className="tx"><table>
            <thead><tr><th scope="col">Facility</th><th scope="col">Kind</th><th scope="col">Approved for</th><th scope="col">Review due</th><th scope="col">Status</th>{edit && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
            <tbody>{rows.map(({ f, k }) => (
              <tr key={f.id}>
                <td>{f.name}{(f.location || f.owner_name) && <div className="small mut">{[f.location, f.owner_name && `owner ${f.owner_name}`].filter(Boolean).join(" · ")}</div>}</td>
                <td className="small">{f.kind || <span className="mut">Not recorded</span>}</td>
                <td>{f.approved_level || <span className="mut">Not recorded</span>}{(f.approval_ref || f.approved_by) && <div className="small mut">{[f.approval_ref, f.approved_by].filter(Boolean).join(" · ")}</div>}{f.artifact_id && <div className="small"><a href={`/api/artifacts/${f.artifact_id}`}>{f.artifact_title ?? "Approval document"}</a></div>}</td>
                <td>{f.review_due ? <>{f.review_due}<div className="small mut">{(() => { const d = Math.round((Date.parse(f.review_due) - Date.parse(today)) / 86400000); return d < 0 ? `${-d} days ago` : `in ${d} days`; })()}</div></> : <span className="mut">None</span>}{f.approved_on && <div className="small mut">Approved {f.approved_on}</div>}</td>
                <td>{f.status !== "In use" ? <Chip v={f.status} tone="" /> : <Chip v={facilityState(f, k)} tone={k.tone} />}{(k.problems.length > 0 || k.warnings.length > 0) && <ul className="small" style={{ paddingLeft: 16, margin: "4px 0 0" }}>{[...k.problems, ...k.warnings].map((x, i) => <li key={i}>{x}</li>)}</ul>}</td>
                {edit && <td><div className="actions"><Link className="btn sm" href={`${back}?edit=${f.id}#facility-form`}>Edit</Link>{f.status !== "Retired" && <form action={retireFacility}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="facility_id" value={f.id} /><button className="sm" aria-label={`Retire ${f.name}`}>Retire</button></form>}</div></td>}
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
