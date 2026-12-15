import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { systemStats } from "@/lib/systems";
import { IMPL_STATUSES } from "@/lib/rmf";
import { importSctm, uploadOscalSsp, applyOscalSsp } from "@/app/actions";
import { storedSsp, sspPreview } from "@/lib/oscal-import";
import { controlAcronym } from "@/lib/emass-core";
import { TaskList } from "@/components/TaskList";
import { CrmImport } from "@/components/CrmImport";
import { OscalResultsImport } from "@/components/OscalResultsImport";
import { Back, Bar, Chip, Flash, Hidden, Kpi } from "@/components/ui";
import { statementQuality } from "@/lib/statement-quality";
import { tally } from "@/lib/statement-quality-core";

export const metadata = { title: "Implement" };

export default async function Implement({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, edit } = await loadSystem(params);
  const sp = await searchParams;
  const st = systemStats(sys.id);
  const back = `/systems/${sys.id}/implement`;
  const imp = edit && sp.oscal ? storedSsp(sys.id, Number(sp.oscal), u.id) : null;
  const omode = sp.omode === "overwrite" ? "overwrite" : "fill";
  const pv = imp ? sspPreview(sys.id, imp, omode) : null;
  const cnt = (a: string) => pv?.plan.filter((r) => r.action === a).length ?? 0;
  const quality = await statementQuality(sys.id), qt = tally(quality.findings);
  const FIELD: Record<string, string> = { impl_status: "status", impl_statement: "statement", responsible_role: "responsible", control_type: "designation", param_values: "parameters" };
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g3">
        <Kpi l="Implemented" v={`${st.implPct}%`} h={`${st.total} selected controls`} />
        <div className="card" style={{ gridColumn: "span 2" }}>
          <h2>Implementation status</h2>
          <Bar parts={IMPL_STATUSES.map((s) => ({ v: st.impl[s] ?? 0, cls: s === "Implemented" || s === "Alternative Implementation" ? "ok" : s === "Not Implemented" ? "bad" : s === "Not Applicable" ? "" : "warn" }))} />
          <table className="small" style={{ marginTop: 10 }}><thead className="sr-only"><tr><th scope="col">Implementation status</th><th scope="col">Controls</th></tr></thead><tbody>{IMPL_STATUSES.map((s) => (
            <tr key={s}><td><Link href={`/systems/${sys.id}/controls?impl=${encodeURIComponent(s)}`}>{s}</Link></td><td className="num">{st.impl[s] ?? 0}</td></tr>
          ))}</tbody></table>
        </div>
      </div>
      {quality.checked > 0 && (
        <div className="card" id="quality">
          <h2>Statement quality</h2>
          <p className="small" style={{ marginBottom: qt.length ? 6 : 0 }}>
            {quality.findings.length ? <><b>{quality.findings.length}</b> of {quality.checked} statements need another look before an assessor reads them.</> : <>No common problems in the {quality.checked} statements this system writes itself.</>}
            {" "}<Link href={`/systems/${sys.id}/implement/quality`}>See the checks</Link>
          </p>
          {qt.length > 0 && <div className="actions small">{qt.map((x) => <Link key={x.issue} href={`/systems/${sys.id}/implement/quality?issue=${x.issue}`}><Chip v={`${x.label}: ${x.n}`} tone="warn" /></Link>)}</div>}
        </div>
      )}
      {edit && (
        <form action={importSctm} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <h2>Import an SCTM (CSV or Excel)</h2>
          <p className="small mut">Updates implementation status, assessment result and implementation statement for controls already selected for this system. Columns are matched by header: <i>Control ID</i>, <i>Implementation Status</i>, <i>Assessment Result</i>, <i>Implementation Statement</i>. Export from Excel as CSV first.</p>
          <div className="row"><input type="file" name="file" aria-label="Control implementation spreadsheet (.csv or .xlsx)" accept=".csv,.tsv,.txt,.xlsx" required /><button className="auto">Import</button></div>
        </form>
      )}
      {edit && (
        <div className="card row" style={{ alignItems: "center" }}>
          <div style={{ flex: 1 }}><h2>Copy statements from another system</h2><p className="small mut" style={{ margin: 0 }}>Start from a similar system&apos;s implementation statements, or from the organization&apos;s standard statements. You see each one before it is copied, and a copy is marked until someone reviews it for this system.</p></div>
          <Link className="btn auto" href={`/systems/${sys.id}/controls/copy`}>Copy or import statements</Link>
        </div>
      )}
      {edit && (
        <div className="card">
          <h2>Import an OSCAL system security plan</h2>
          <p className="small mut">Bring control implementations in from another tool, or another RAMP instance, as an OSCAL SSP in JSON (OSCAL 1.0 or 1.1). Implementation status, narrative (including statement-level text), responsible role, control origination and parameter values are read for each implemented requirement. You see what would change before anything is saved.</p>
          <form action={uploadOscalSsp} className="row"><Back to={back} /><Hidden name="system_id" value={sys.id} /><input type="file" name="file" aria-label="OSCAL SSP file (.json)" accept=".json" required className="auto" /><button className="auto">Upload and preview</button></form>
          {sp.oscal && !imp && <p className="small" style={{ color: "var(--bad)" }}>That upload has expired or was already imported. Upload the file again.</p>}
          {imp && pv && (
            <div style={{ marginTop: 10 }}>
              <p className="small"><b>{imp.filename}</b>: &quot;{imp.data.title || imp.data.systemName}&quot;{imp.data.oscalVersion && ` · OSCAL ${imp.data.oscalVersion}`} · {imp.data.controls.length} implemented requirement(s) · SHA-256 <span className="mono">{imp.sha256.slice(0, 16)}…</span></p>
              {[pv.revWarning, ...imp.data.warnings].filter(Boolean).map((w, i) => <p key={i} className="small" style={{ color: "var(--warn)" }}>{w}</p>)}
              <div className="actions"><span className="small">{cnt("Update")} to update, {cnt("Add")} not selected here, {cnt("Same")} the same, {cnt("Skipped")} skipped, {cnt("Unknown")} not in the catalog.</span>
                <Link className="btn sm" href={`${back}?oscal=${imp.id}&omode=${omode === "fill" ? "overwrite" : "fill"}`}>{omode === "fill" ? "Preview replacing local values" : "Preview filling empty fields only"}</Link></div>
              <div className="tw" style={{ maxHeight: 340 }}><table className="small"><thead><tr><th scope="col">Control</th><th scope="col">Action</th><th scope="col">Changes</th></tr></thead>
                <tbody>{pv.plan.filter((r) => r.action !== "Same").slice(0, 400).map((r) => (
                  <tr key={r.id}><td>{controlAcronym(r.id)}</td><td><Chip v={r.action} tone={r.action === "Update" ? "info" : r.action === "Add" ? "warn" : ""} /></td>
                    <td>{r.reason ? <span className="mut">{r.reason}</span> : r.changes.map((c) => <div key={c.field}><b>{FIELD[c.field]}</b>: {c.field === "param_values" ? `${Object.keys(JSON.parse(c.to)).length} value(s)` : <>{c.from ? <s className="mut">{c.from.slice(0, 50)}</s> : <span className="mut">empty</span>} → {c.to.slice(0, 110)}</>}</div>)}</td></tr>
                ))}</tbody></table></div>
              <form action={applyOscalSsp} style={{ marginTop: 8 }}>
                <Back to={`${back}?oscal=${imp.id}&omode=${omode}`} /><Hidden name="system_id" value={sys.id} /><Hidden name="file_id" value={imp.id} /><Hidden name="mode" value={omode} />
                {cnt("Add") > 0 && <label className="chk"><input type="checkbox" name="add_controls" /> Also select the {cnt("Add")} control(s) the SSP has that are not selected here</label>}
                {pv.profile.length > 0 && <label className="chk"><input type="checkbox" name="profile" defaultChecked /> Fill empty system fields: {pv.profile.map((p) => p.label).join(", ")}</label>}
                <button className={omode === "overwrite" ? "danger" : "pri"}>{omode === "fill" ? "Import (fill empty fields)" : "Import (replace local values)"}</button>
              </form>
            </div>
          )}
        </div>
      )}
      <OscalResultsImport kind="ctl" sysId={sys.id} u={u} sp={sp} />
      <CrmImport sysId={sys.id} userId={u.id} back={back} edit={edit} sp={sp} />
      <p><Link className="btn pri" href={`/systems/${sys.id}/controls`}>Document control implementations →</Link></p>
      <TaskList systemId={sys.id} step="implement" back={back} canEdit={edit} />
    </>
  );
}
