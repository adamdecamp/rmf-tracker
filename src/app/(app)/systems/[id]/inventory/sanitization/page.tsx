import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { sanitizationPicture, checkSanitization, MEDIA_TYPES, METHODS, TECHNIQUES, VERIFICATIONS, DESTINATIONS, CLASSIFICATIONS, type SanitizationRow } from "@/lib/sanitize";
import { saveSanitization, deleteSanitization, importSanitizationCsv } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

import { artifactChoices } from "@/lib/artifacts";
export const metadata = { title: "Media sanitization log" };

const METHOD_TONE: Record<string, string> = { Clear: "warn", Purge: "info", Destroy: "ok" };

function SanForm({ sysId, back, r, comps, arts, today }: { sysId: number; back: string; r?: SanitizationRow | undefined; comps: { id: number; name: string }[]; arts: { id: number; title: string }[]; today: string }) {
  const opts = (list: readonly string[], blank?: string) => list.map((x) => <option key={x} value={x}>{x || blank}</option>);
  return (
    <form action={saveSanitization} className="card">
      <Back to={back} /><Hidden name="system_id" value={sysId} />{r && <Hidden name="record_id" value={r.id} />}
      <h2>{r ? "Edit sanitization record" : "Record media sanitization"}</h2>
      <h3>Media</h3>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Type"><KeyedSelect name="media_type" defaultValue={r?.media_type ?? MEDIA_TYPES[0]}>{opts(MEDIA_TYPES)}</KeyedSelect></Field>
        <Field label="Make and model"><input name="description" defaultValue={r?.description} maxLength={300} placeholder="Seagate Exos 2 TB" /></Field>
        <Field label="Serial or property number"><input name="serial" defaultValue={r?.serial} maxLength={200} /></Field>
        <Field label="Highest classification on it"><KeyedSelect name="classification" defaultValue={r?.classification ?? ""}><option value="">Not recorded</option>{opts(CLASSIFICATIONS)}</KeyedSelect></Field>
        <Field label="Component" hint="From the Inventory tab"><KeyedSelect name="component_id" defaultValue={r?.component_id ?? ""}><option value="">None</option>{comps.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</KeyedSelect></Field>
      </div>
      <h3>Sanitization</h3>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Method (SP 800-88)" hint="Clear: reuse inside the organization. Purge: media leaving its control. Destroy: media not reused."><KeyedSelect name="method" defaultValue={r?.method ?? "Purge"}>{opts(METHODS)}</KeyedSelect></Field>
        <Field label="Technique"><KeyedSelect name="technique" defaultValue={r?.technique ?? ""}><option value="">Not recorded</option>{opts(TECHNIQUES)}</KeyedSelect></Field>
        <Field label="Tool or service" hint="Tool and version, or the destruction vendor"><input name="tool" defaultValue={r?.tool} maxLength={300} /></Field>
        <Field label="Date"><input type="date" name="performed_on" required max={today} defaultValue={r?.performed_on ?? today} /></Field>
        <Field label="Performed by"><input name="performed_by" defaultValue={r?.performed_by} maxLength={200} placeholder="Name and title" /></Field>
        <Field label="Destination afterward"><KeyedSelect name="destination" defaultValue={r?.destination ?? ""}><option value="">Not recorded</option>{opts(DESTINATIONS)}</KeyedSelect></Field>
      </div>
      <h3>Verification</h3>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Verified by" hint="Usually a second person"><input name="verified_by" defaultValue={r?.verified_by} maxLength={200} /></Field>
        <Field label="Verified on"><input type="date" name="verified_on" max={today} defaultValue={r?.verified_on ?? ""} /></Field>
        <Field label="How"><KeyedSelect name="verification" defaultValue={r?.verification ?? ""}><option value="">Not recorded</option>{opts(VERIFICATIONS)}</KeyedSelect></Field>
        <Field label="Certificate" hint="Upload it on the Artifacts tab first"><KeyedSelect name="artifact_id" defaultValue={r?.artifact_id ?? ""}><option value="">None</option>{arts.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</KeyedSelect></Field>
      </div>
      <Field label="Notes"><textarea name="notes" rows={2} defaultValue={r?.notes} maxLength={4000} /></Field>
      <div className="actions"><button className="pri">{r ? "Save" : "Record"}</button>{r && <Link className="btn" href={back}>Cancel</Link>}</div>
    </form>
  );
}

export default async function Sanitization({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, edit, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/inventory/sanitization`;
  const { list, today, summary: s } = sanitizationPicture(sys.id);
  const editing = edit && sp.edit ? list.find((r) => r.id === Number(sp.edit)) : undefined;
  const comps = all<{ id: number; name: string }>("SELECT id, name FROM components WHERE system_id = ? AND kind = 'Hardware' ORDER BY name", sys.id);
  const arts = artifactChoices(sys.id, [editing?.artifact_id]);
  // Keyed by record so switching between a new record and an edit remounts the form instead of reusing its inputs.
  const form = (r?: SanitizationRow) => <SanForm key={r?.id ?? "new"} sysId={sys.id} back={back} r={r} comps={comps} arts={arts} today={today} />;
  return (
    <>
      <Flash sp={sp} />
      <div className="card">
        <div className="small"><Link href={`/systems/${sys.id}/inventory`}>Inventory</Link> ›</div>
        <h2 style={{ margin: "2px 0" }}>Media sanitization log (MP-6)</h2>
        <p className="small mut" style={{ margin: "4px 0 0" }}>
          Record each drive, device or other media sanitized or destroyed: what it was, the SP 800-88 method and technique, who did it and who verified it, where it went, and the certificate.
          MP-6(1) calls for reviewing, tracking, documenting and verifying sanitization; SP 800-171 3.8.3 and CMMC MP.L1-b.1.vii call for sanitizing or destroying media before disposal or reuse.
        </p>
      </div>
      <div className="grid g4">
        <Kpi l="Records in the last year" v={s.lastYear} h={`${s.byMethod.Clear} clear · ${s.byMethod.Purge} purge · ${s.byMethod.Destroy} destroy · ${s.total} in all`} />
        <Kpi l="Not verified" v={<span style={{ color: s.unverified ? "var(--warn)" : undefined }}>{s.unverified}</span>} h="No one recorded as verifying the result" />
        <Kpi l="Needing attention" v={<span style={{ color: s.attention ? "var(--warn)" : undefined }}>{s.attention}</span>} h="Method, technique or verification to check" />
        <Kpi l="Last recorded" v={s.last ?? "Never"} h={`${s.certificates} with a certificate attached`} />
      </div>

      {editing ? form(editing) : edit && form()}
      {edit && !editing && (
        <form action={importSanitizationCsv} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <h2>Import a list</h2>
          <p className="small mut" style={{ marginTop: 0 }}>CSV or Excel (.xlsx), such as a destruction vendor&apos;s certificate listing serial numbers, or this log&apos;s own export. Each row needs a <b>Date</b> and a <b>Method</b> (Clear, Purge or Destroy; &ldquo;shredded&rdquo; or &ldquo;degaussed&rdquo; are understood). <b>Serial</b>, <b>Media type</b>, <b>Vendor</b>, <b>Witness</b> or <b>Verified by</b>, <b>Destination</b> and the other export columns are read when present. A serial already logged on the same date is skipped.</p>
          <input type="file" name="file" aria-label="Sanitization list (.csv or .xlsx)" accept=".csv,.tsv,.txt,.xlsx" required style={{ marginBottom: 8 }} />
          <button>Import</button>
        </form>
      )}

      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Log <span className="small mut" style={{ fontWeight: 400 }}>{list.length}</span></h2>
          <a className="btn sm" href={`/api/systems/${sys.id}/export/sanitization.csv`}>Export (CSV)</a>
        </div>
        <table>
          <thead><tr><th scope="col">Date</th><th scope="col">Media</th><th scope="col">Method</th><th scope="col">Performed and verified</th><th scope="col">Destination</th><th scope="col">Attention</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{list.map((r) => {
            const k = checkSanitization(r);
            return (
              <tr key={r.id}>
                <td className="small nowrap">{r.performed_on}</td>
                <td className="small"><b>{r.media_type}</b>{r.description && ` · ${r.description}`}{r.serial && <div className="mono">{r.serial}</div>}<div className="mut">{[r.classification, r.component_name].filter(Boolean).join(" · ")}</div></td>
                <td className="small"><Chip v={r.method} tone={METHOD_TONE[r.method]} />{r.technique && <div>{r.technique}</div>}{r.tool && <div className="mut">{r.tool}</div>}</td>
                <td className="small">{r.performed_by || <span className="mut">Not recorded</span>}{r.verified_by ? <div className="mut">verified by {r.verified_by}{r.verified_on ? ` ${r.verified_on}` : ""}{r.verification ? ` (${r.verification.toLowerCase()})` : ""}</div> : null}{r.artifact_id && r.artifact_title && <div><a href={`/api/artifacts/${r.artifact_id}`}>{r.artifact_title}</a></div>}</td>
                <td className="small">{r.destination || <span className="mut">Not recorded</span>}</td>
                <td className="small" style={{ maxWidth: 280 }}>{k.length ? k.map((x, i) => <div key={i} style={{ color: "var(--warn)" }}>{x}</div>) : <Chip v="Complete" tone="ok" />}</td>
                <td className="nowrap">{edit && <>
                  <Link className="btn sm" aria-label={`Edit the record for ${r.media_type} ${r.serial || r.performed_on}`} href={`${back}?edit=${r.id}`}>Edit</Link>{" "}
                  {can(["SO", "ISSM", "ISSO"]) && <form action={deleteSanitization} style={{ display: "inline" }}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="record_id" value={r.id} /><button className="sm danger" aria-label={`Delete the record for ${r.media_type} ${r.serial || r.performed_on}`}>Delete</button></form>}
                </>}</td>
              </tr>
            );
          })}</tbody>
        </table>
        {!list.length && <div className="empty">No media sanitization recorded yet.</div>}
      </div>
    </>
  );
}
