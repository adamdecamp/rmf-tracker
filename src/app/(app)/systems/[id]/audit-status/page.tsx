import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { auditEvidence, auditImports, type ReqStatus } from "@/lib/audit-status";
import { systemControls } from "@/lib/systems";
import { withRev } from "@/lib/rev";
import { importAuditStatus, deleteAuditImport, auditToAssessment } from "@/app/actions";
import { Back, Bar, Chip, Flash, Hidden, Kpi, fmtDate, KeyedSelect } from "@/components/ui";

export const metadata = { title: "A.U.D.I.T. evidence" };

const TONE: Record<ReqStatus, string> = { Current: "ok", "Due Soon": "warn", Overdue: "bad", Missing: "bad" };

export default async function AuditStatus({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, edit, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/audit-status`;
  const ev = auditEvidence(sys.id);
  const hist = auditImports(sys.id);
  const rows = systemControls(sys.id);
  const selected = new Set(rows.filter((r) => r.included).map((r) => r.control_id));
  // A control has a page once it is on the system (tailored out too); one never added has none, so it isn't linked.
  const onSystem = new Set(rows.map((r) => r.control_id));
  const active = ev.evals.filter((e) => !e.user.disabled);
  const compliant = active.filter((e) => e.compliant).length;
  const show = sp.show ?? "gaps";
  const org = sp.org ?? "";
  const users = ev.evals.filter((e) => (show === "all" || (show === "gaps" ? !e.compliant && !e.user.disabled : e.user.disabled)) && (!org || e.organization === org))
    .sort((a, b) => a.user.last.localeCompare(b.user.last));
  // The evidence types the snapshots require, in the order first required; each system may name its own.
  const kinds = [...new Set(ev.evals.flatMap((e) => e.required))];
  const kindLabel = (k: string) => ev.evals.find((e) => e.status[k])?.status[k].label ?? k;
  const age = ev.oldest ? Math.floor((Date.now() - Date.parse(ev.oldest)) / 86400000) : null;
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Active users" v={active.length} h={`${ev.evals.length - active.length} disabled · ${ev.snaps.length} organization(s)`} />
        <Kpi l="Fully compliant" v={active.length ? `${Math.round((compliant / active.length) * 100)}%` : "—"} h={`${compliant} of ${active.length} users`} />
        <Kpi l="Privileged users" v={active.filter((e) => e.privileged).length} h={`${active.filter((e) => e.privileged && !e.compliant).length} with gaps`} />
        <Kpi l="Oldest snapshot" v={age == null ? "—" : `${age} days`} h={age != null && age > 30 ? <Chip v="Refresh from A.U.D.I.T." tone="warn" /> : "Within 30 days"} />
      </div>
      <div className="grid g2">
        {(edit || can(["SCA"])) && (
          <form action={importAuditStatus} className="card">
            <Back to={back} /><Hidden name="system_id" value={sys.id} />
            <h2>Import A.U.D.I.T. snapshots</h2>
            <p className="small">In A.U.D.I.T. choose <b>Export Organization Status</b> for each organization on this system, then upload the <span className="mono">.audit-status.json</span> files here. Plain snapshots are checked with their SHA-256; encrypted snapshots are verified by AES-256-GCM with the passphrase shared separately.</p>
            <label className="f">Snapshot files<input type="file" name="file" accept=".json,application/json" multiple required /></label>
            <label className="f">Passphrase (encrypted snapshots only)<input type="password" name="passphrase" autoComplete="off" minLength={12} /></label>
            <button className="pri">Import</button>
            <p className="small mut" style={{ marginTop: 8 }}>Works offline. Snapshots contain names, roles and evidence filenames, not evidence documents. Store and handle at the snapshot's sensitivity.</p>
          </form>
        )}
        <div className="card tight">
          <h2>Control evidence from A.U.D.I.T.</h2>
          <table>
            <thead><tr><th scope="col">Control</th><th scope="col">Evidence</th><th scope="col">Users current</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{ev.controls.map((c) => {
              const id = withRev(sys.control_rev, c.control);
              return (
                <tr key={c.control}>
                  <td className="nowrap">{onSystem.has(id)
                    ? <Link className="mono" href={`/systems/${sys.id}/controls/${id}`}>{c.control.toUpperCase().replace(/\.(\d+)/, "($1)")}</Link>
                    : <span className="mono">{c.control.toUpperCase().replace(/\.(\d+)/, "($1)")}</span>}{!selected.has(id) && <div className="small mut">not selected</div>}</td>
                  <td className="small">{c.kinds.join(", ")}{c.privilegedOnly && " (privileged)"}</td>
                  <td style={{ minWidth: 120 }}>{c.applicable ? <>{c.compliant}/{c.applicable} · {c.pct}%<Bar parts={[{ v: c.compliant, cls: "ok" }, { v: c.applicable - c.compliant, cls: "bad" }]} /></> : <span className="mut small">no applicable users</span>}</td>
                  <td />
                </tr>
              );
            })}</tbody>
          </table>
          {ev.snaps.length > 0 && can(["SCA", "ISSM"]) && (
            <form action={auditToAssessment} className="row" style={{ padding: 16, alignItems: "flex-end" }}>
              <Back to={back} /><Hidden name="system_id" value={sys.id} />
              <label className="f">Satisfied when at least (%) of users are current<input type="number" name="threshold" min={0} max={100} defaultValue={100} /></label>
              <button className="auto" style={{ marginBottom: 10 }}>Record as ConMon assessment (M-2)</button>
            </form>
          )}
        </div>
      </div>

      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Users</h2>
          {[["gaps", "Active with gaps"], ["all", "All"], ["disabled", "Disabled"]].map(([k, l]) => <Link key={k} className={`btn sm ${show === k ? "pri" : ""}`} href={`${back}?show=${k}${org ? `&org=${encodeURIComponent(org)}` : ""}`}>{l}</Link>)}
          <form method="get" className="actions"><input type="hidden" name="show" value={show} /><KeyedSelect name="org" aria-label="Filter by organization" defaultValue={org} style={{ width: 180 }}><option value="">All organizations</option>{ev.snaps.map((s) => <option key={s.id}>{s.organization}</option>)}</KeyedSelect><button className="sm">Filter</button></form>
        </div>
        <div className="tw"><table>
          <thead><tr><th scope="col">User</th><th scope="col">Org</th><th scope="col">Role</th>{kinds.map((k) => <th scope="col" key={k} className="small">{kindLabel(k).replace(" Cert", "").replace("Privileged User Training", "Priv. Training")}</th>)}</tr></thead>
          <tbody>{users.slice(0, 500).map((e) => (
            <tr key={e.organization + e.user.id}>
              <td>{e.user.last}, {e.user.first} {e.user.middle}{e.user.disabled && <> <Chip v="Disabled" /></>}</td>
              <td className="small">{e.organization}</td>
              <td className="small">{e.privileged ? `Privileged${e.user.privilegedTypes.length ? " " + e.user.privilegedTypes.join(", ") : ""}` : "General"}</td>
              {kinds.map((k) => { const s = e.status[k]; return <td key={k}>{s ? <><span title={s.due ? `Evidence ${s.date}, due ${s.due}` : s.date ?? ""}><Chip v={s.status} tone={TONE[s.status]} /></span>{s.exception && <div className="small" title={s.exception.reason}><Chip v={`Exception to ${s.exception.expiresOn}`} tone="info" /></div>}</> : <span className="mut small">n/a</span>}</td>; })}
            </tr>
          ))}</tbody>
        </table></div>
        {!users.length && <div className="empty">{ev.snaps.length ? "No users in this view." : "No snapshots imported yet."}</div>}
      </div>

      <div className="card tight">
        <h2>Snapshot history</h2>
        <table>
          <thead><tr><th scope="col">Organization</th><th scope="col">A.U.D.I.T. system</th><th scope="col">Generated</th><th scope="col">Users</th><th scope="col">Compliant</th><th scope="col">Protection</th><th scope="col">Rule set</th><th scope="col">Imported</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{hist.map((h) => (
            <tr key={h.id}>
              <td>{h.organization}</td><td className="small">{h.audit_system_name}</td><td className="small nowrap">{h.generated_at.slice(0, 16).replace("T", " ")}</td>
              <td className="num">{h.users_active}/{h.users_total}</td><td className="num">{h.users_active ? Math.round((h.users_compliant / h.users_active) * 100) : 0}%</td>
              <td className="small">{h.encrypted ? <Chip v="AES-256-GCM" tone="ok" /> : <span title="Detects damage, not deliberate edits">SHA-256</span>}</td>
              <td className="small mono">{h.rule_set}</td><td className="small">{fmtDate(h.imported_at)}</td>
              <td>{can(["ISSM", "ISSO", "SO"]) && <form action={deleteAuditImport}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="import_id" value={h.id} /><button className="sm danger" aria-label={`Delete snapshot from ${h.organization} imported ${h.imported_at}`}>Remove</button></form>}</td>
            </tr>
          ))}</tbody>
        </table>
        {!hist.length && <div className="empty">No snapshots.</div>}
      </div>
      <p className="small mut">Each user is judged with A.U.D.I.T.'s own rules (copied unchanged into RAMP), under the evidence requirements and time zone the snapshot's information system records, or A.U.D.I.T.'s built-in rules when it records none. Built in, every user needs a SAAR, a DoD Cyber Awareness certificate and a user agreement; privileged users also need privileged-user training, an 8140 qualification memo (except DTA-only) and DTA training for DTA types; everything except the SAAR is due one year after the date in its filename. The newest dated PDF or ZIP of each type counts; future-dated files never do. A user is compliant when every required item is current (Due Soon is still current). An approved exception is shown beside the item but, as in A.U.D.I.T., does not make the user compliant.</p>
    </>
  );
}
