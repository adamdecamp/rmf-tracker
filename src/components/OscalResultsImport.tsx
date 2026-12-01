import Link from "next/link";
import { uploadOscalResults, applyOscalPoam, applyOscalAr } from "@/app/actions";
import { storedPoam, storedAr, poamPreview, arPreview } from "@/lib/oscal-results-import";
import { hasRole, type User } from "@/lib/auth";
import { controlAcronym } from "@/lib/emass-core";
import { ASSESSMENT_KINDS } from "@/lib/rmf";
import { Back, Chip, Hidden, Select } from "@/components/ui";

const FIELD: Record<string, string> = { weakness: "weakness", description: "description", control_id: "control", severity: "severity", scheduled_completion: "scheduled", remediation_plan: "remediation" };
const TONE: Record<string, string> = { Import: "warn", Create: "warn", Update: "info" };

/**
 * Import an OSCAL POA&M (on the POA&M page) or OSCAL assessment results (on the Assess page) from a GRC tool or another
 * RAMP. The system's ISSO or an admin uploads the file, sees what would change, and applies it (docs/GRC-SYNC-DESIGN.md).
 */
export function OscalResultsImport({ kind, sysId, u, sp }: { kind: "poam" | "ar"; sysId: number; u: User; sp: Record<string, string> }) {
  if (!hasRole(u, sysId, ["ISSO"])) return null;
  const back = `/systems/${sysId}/${kind === "poam" ? "poam" : "assess"}`;
  const id = Number(sp.oimp) || 0;
  const omode = sp.omode === "overwrite" ? "overwrite" : "fill";
  const poam = kind === "poam" && id ? storedPoam(sysId, id, u.id) : null;
  const ar = kind === "ar" && id ? storedAr(sysId, id, u.id) : null;
  const imp = poam ?? ar;
  return (
    <div className="card">
      <h2>{kind === "poam" ? "Import an OSCAL POA&M" : "Import OSCAL assessment results"}</h2>
      <p className="small mut">
        {kind === "poam"
          ? "Bring POA&M items in from a GRC tool (or another RAMP) as an OSCAL plan of action and milestones in JSON. Items keep the other tool's UUID, so importing a later file updates them instead of adding duplicates. Closures it reports go through this system's closure validation, and risk acceptances are decided here, not imported."
          : "Bring a GRC tool's assessment results in as OSCAL JSON. Each result becomes an assessment here, In Progress, with a result per control or objective; control status changes only when you mark it Complete. Findings for controls not selected for this system are listed and left out."}
        {" "}You see what would change before anything is saved.
      </p>
      <form action={uploadOscalResults} className="row">
        <Back to={back} /><Hidden name="system_id" value={sysId} /><Hidden name="kind" value={kind} />
        <input type="file" name="file" aria-label={kind === "poam" ? "OSCAL POA&M file (.json)" : "OSCAL assessment results file (.json)"} accept=".json" required className="auto" />
        <input name="source" placeholder="Source (e.g. Xacta, ServiceNow)" aria-label="Source tool" maxLength={80} className="auto" />
        <button className="auto">Upload and preview</button>
      </form>
      {id > 0 && !imp && <p className="small" style={{ color: "var(--bad)" }}>That upload has expired or was already imported. Upload the file again.</p>}
      {poam && (() => {
        const pv = poamPreview(sysId, poam, omode);
        const cnt = (a: string) => pv.plan.filter((r) => r.action === a).length;
        return (
          <div style={{ marginTop: 10 }}>
            <p className="small"><b>{poam.filename}</b> from {poam.source}: &quot;{poam.data.title}&quot;{poam.data.oscalVersion && ` · OSCAL ${poam.data.oscalVersion}`} · {poam.data.items.length} item(s) · SHA-256 <span className="mono">{poam.sha256.slice(0, 16)}…</span></p>
            {poam.data.warnings.map((w, i) => <p key={i} className="small" style={{ color: "var(--warn)" }}>{w}</p>)}
            {pv.owned && <p className="small"><Chip v={`${poam.source} owns this POA&M`} tone="info" /> Its values replace RAMP's, and its closures and risk acceptances apply as reported.</p>}
            <div className="actions"><span className="small">{cnt("Import")} new, {cnt("Update")} to update, {cnt("Same")} the same, {cnt("Own")} exported from here.</span>
              {!pv.owned && <Link className="btn sm" href={`${back}?oimp=${poam.id}&omode=${omode === "fill" ? "overwrite" : "fill"}`}>{omode === "fill" ? "Preview replacing local values" : "Preview filling empty fields only"}</Link>}</div>
            <div className="tw" style={{ maxHeight: 340 }}><table className="small"><thead><tr><th scope="col">Item</th><th scope="col">Action</th><th scope="col">Changes</th></tr></thead>
              <tbody>{pv.plan.filter((r) => r.action !== "Same").slice(0, 400).map((r) => (
                <tr key={r.item.uuid}><td>{r.item.title}{r.item.control && <span className="mut"> · {controlAcronym(r.item.control)}</span>}</td><td><Chip v={r.action} tone={TONE[r.action] ?? ""} /></td>
                  <td>{r.reason ? <span className="mut">{r.reason}</span>
                    : r.action === "Import" ? <span className="mut">{[r.item.severity ?? "Moderate", r.item.status ?? "Open", r.item.deadline ? `due ${r.item.deadline}` : "", r.item.milestones.length ? `${r.item.milestones.length} milestone(s)` : ""].filter(Boolean).join(" · ")}</span>
                    : <>{r.changes.map((c) => <div key={c.field}><b>{FIELD[c.field]}</b>: {c.from ? <s className="mut">{c.from.slice(0, 50)}</s> : <span className="mut">empty</span>} → {c.to.slice(0, 110)}</div>)}
                      {r.status && <div><b>status</b>: {r.status.from} → {r.status.to} <span className="mut">({r.route})</span></div>}</>}</td></tr>
              ))}</tbody></table></div>
            <form action={applyOscalPoam} style={{ marginTop: 8 }}>
              <Back to={`${back}?oimp=${poam.id}&omode=${omode}`} /><Hidden name="system_id" value={sysId} /><Hidden name="file_id" value={poam.id} /><Hidden name="mode" value={omode} />
              {pv.closedNew > 0 && <label className="chk"><input type="checkbox" name="include_closed" /> Also import the {pv.closedNew} item(s) the file reports as closed, as closed records</label>}
              <button className={omode === "overwrite" && !pv.owned ? "danger" : "pri"}>{pv.owned ? `Import (${poam.source} is the record)` : omode === "fill" ? "Import (fill empty fields)" : "Import (replace local values)"}</button>
            </form>
          </div>
        );
      })()}
      {ar && (() => {
        const plan = arPreview(sysId, ar);
        const out = [...new Set(plan.flatMap((r) => r.outOfScope))];
        return (
          <div style={{ marginTop: 10 }}>
            <p className="small"><b>{ar.filename}</b> from {ar.source}: &quot;{ar.data.title}&quot;{ar.data.oscalVersion && ` · OSCAL ${ar.data.oscalVersion}`} · {ar.data.results.length} result(s) · SHA-256 <span className="mono">{ar.sha256.slice(0, 16)}…</span></p>
            {ar.data.warnings.map((w, i) => <p key={i} className="small" style={{ color: "var(--warn)" }}>{w}</p>)}
            {out.length > 0 && <p className="small" style={{ color: "var(--warn)" }}>Not selected for this system, left out: {out.slice(0, 30).map(controlAcronym).join(", ")}{out.length > 30 ? ` and ${out.length - 30} more` : ""}.</p>}
            <div className="tw" style={{ maxHeight: 340 }}><table className="small"><thead><tr><th scope="col">Result</th><th scope="col">Action</th><th scope="col">Findings</th></tr></thead>
              <tbody>{plan.map((r) => (
                <tr key={r.result.uuid}><td>{r.result.title}{r.result.start && <span className="mut"> · {r.result.start}{r.result.end ? ` to ${r.result.end}` : ""}</span>}</td><td><Chip v={r.action} tone={TONE[r.action] ?? ""} /></td>
                  <td>{r.reason ? <span className="mut">{r.reason}</span> : <>{r.inScope} for selected controls: {(["Satisfied", "Other Than Satisfied", "Not Applicable"] as const).map((x) => `${r.result.findings.filter((f) => f.result === x).length} ${x}`).join(", ")}</>}</td></tr>
              ))}</tbody></table></div>
            {plan.some((r) => r.action === "Create" || r.action === "Update") && (
              <form action={applyOscalAr} className="row" style={{ marginTop: 8 }}>
                <Back to={`${back}?oimp=${ar.id}`} /><Hidden name="system_id" value={sysId} /><Hidden name="file_id" value={ar.id} />
                <label className="auto small">New assessments are <Select name="kind" value="Continuous Monitoring" options={ASSESSMENT_KINDS} /></label>
                <button className="pri auto">Import results</button>
              </form>
            )}
          </div>
        );
      })()}
    </div>
  );
}
