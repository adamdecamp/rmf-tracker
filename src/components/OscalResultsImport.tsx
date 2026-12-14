import Link from "next/link";
import { uploadOscalResults, applyOscalPoam, applyOscalAr, uploadGrcExport, saveGrcMapping, applyMappedPoam, applyMappedAr, applyMappedControls, saveGrcPull, runGrcPull } from "@/app/actions";
import { sspPreview, type StoredSsp } from "@/lib/oscal-import";
import { pulls } from "@/lib/grc-pull";
import { storedPoam, storedAr, poamPreview, arPreview, type StoredPoam, type StoredAr } from "@/lib/oscal-results-import";
import { storedMapped, savedMapping, asPoamImport, asArImport, asSspImport, mappingProblems, pageFor, GRC_FIELDS, GRC_VALUE_MAPS, type StoredMapped, type GrcKind } from "@/lib/grc-mapped";
import { hasRole, type User } from "@/lib/auth";
import { controlAcronym } from "@/lib/emass-core";
import { ASSESSMENT_KINDS } from "@/lib/rmf";
import { Back, Chip, Hidden, Select } from "@/components/ui";

const FIELD: Record<string, string> = { weakness: "weakness", description: "description", control_id: "control", severity: "severity", likelihood: "likelihood", impact: "impact", scheduled_completion: "scheduled", remediation_plan: "remediation" };
const TONE: Record<string, string> = { Import: "warn", Create: "warn", Update: "info" };
type ApplyAction = (fd: FormData) => Promise<void>;

/**
 * Import a GRC tool's POA&M (on the POA&M page) or assessment results (on the Assess page), as OSCAL JSON or as a CSV,
 * Excel or JSON export read through a column mapping. The system's ISSO or an admin uploads, reviews the plan and applies
 * it (docs/GRC-SYNC-DESIGN.md).
 */
export function OscalResultsImport({ kind, sysId, u, sp }: { kind: GrcKind; sysId: number; u: User; sp: Record<string, string> }) {
  if (!hasRole(u, sysId, ["ISSO"])) return null;
  const back = `/systems/${sysId}/${pageFor(kind)}`;
  const omode = sp.omode === "overwrite" ? "overwrite" : "fill";
  const oid = Number(sp.oimp) || 0, mid = Number(sp.mimp) || 0;
  const poam = kind === "poam" && oid ? storedPoam(sysId, oid, u.id) : null;
  const ar = kind === "ar" && oid ? storedAr(sysId, oid, u.id) : null;
  const mapped = mid ? storedMapped(sysId, mid, u.id) : null;
  const mappedImp = mapped && mapped.kind === kind ? (kind === "poam" ? asPoamImport(sysId, mapped) : kind === "ar" ? asArImport(sysId, mapped) : null) : null;
  const mappedSsp = mapped && mapped.kind === "ctl" && kind === "ctl" ? asSspImport(sysId, mapped) : null;
  // Folded away until wanted: importing is occasional, and it sat open above the page's everyday work. It opens by
  // itself while an upload is being previewed or mapped.
  return (
    <details className="card" id="grc-import" open={oid > 0 || mid > 0}>
      <summary><h2 style={{ display: "inline" }}>{kind === "poam" ? "Import POA&M items from a GRC tool" : kind === "ar" ? "Import assessment results from a GRC tool" : "Import control implementations from a GRC tool"}</h2></summary>
      <p className="small mut">
        {kind === "ctl" ? "Bring control implementation status, narrative, responsible role and designation in from a GRC tool's CSV, Excel or JSON export (Archer control standards, for example), or pull them from ServiceNow. Map the columns once; the plan works like the OSCAL SSP import above, filling empty fields or replacing local values, and controls the tool has that aren't selected here are offered separately."
          : kind === "poam"
          ? "Bring POA&M items in from a GRC tool (or another RAMP), as OSCAL JSON or as the tool's CSV, Excel or JSON export. Items keep the other tool's ID, so importing a later file updates them instead of adding duplicates. Unless that tool owns this system's POA&M, closures it reports go through this system's closure validation and risk acceptances are decided here."
          : "Bring a GRC tool's assessment results in, as OSCAL JSON or as the tool's CSV, Excel or JSON export. Each result becomes an assessment here, In Progress, with a result per control or objective; control status changes only when you mark it Complete. Results for controls not selected for this system are listed and left out."}
        {" "}You see what would change before anything is saved.
      </p>
      {kind !== "ctl" && <form action={uploadOscalResults} className="row">
        <Back to={back} /><Hidden name="system_id" value={sysId} /><Hidden name="kind" value={kind} />
        <input type="file" name="file" aria-label={kind === "poam" ? "OSCAL POA&M file (.json)" : "OSCAL assessment results file (.json)"} accept=".json" required className="auto" />
        <input name="source" placeholder="Source (e.g. Xacta, ServiceNow)" aria-label="Source tool for the OSCAL file" maxLength={80} className="auto" />
        <button className="auto">Upload OSCAL and preview</button>
      </form>}
      <form action={uploadGrcExport} className="row" style={{ marginTop: 6 }}>
        <Back to={back} /><Hidden name="system_id" value={sysId} /><Hidden name="kind" value={kind} />
        <input type="file" name="file" aria-label="GRC tool export (.csv, .xlsx or .json)" accept=".csv,.tsv,.txt,.xlsx,.json,.jsonl,.ndjson" required className="auto" />
        <input name="source" placeholder="Source (e.g. Archer)" aria-label="Source tool for the export" maxLength={80} required className="auto" />
        <button className="auto">Upload export and map columns</button>
      </form>
      <PullSection kind={kind} sysId={sysId} back={back} />
      {oid > 0 && !poam && !ar && <p className="small" style={{ color: "var(--bad)" }}>That upload has expired or was already imported. Upload the file again.</p>}
      {mid > 0 && !mapped && <p className="small" style={{ color: "var(--bad)" }}>That upload has expired or was already imported. Upload the file again.</p>}
      {poam && <PoamPreview imp={poam} sysId={sysId} back={back} q={`oimp=${poam.id}`} omode={omode} apply={applyOscalPoam} />}
      {ar && <ArPreview imp={ar} sysId={sysId} back={back} q={`oimp=${ar.id}`} apply={applyOscalAr} />}
      {mapped && mapped.kind === kind && <MappingForm imp={mapped} sysId={sysId} back={back} />}
      {mappedImp && kind === "poam" && <PoamPreview imp={mappedImp as StoredPoam} sysId={sysId} back={back} q={`mimp=${mappedImp.id}`} omode={omode} apply={applyMappedPoam} />}
      {mappedSsp && <CtlPreview imp={mappedSsp} sysId={sysId} back={back} q={`mimp=${mappedSsp.id}`} omode={omode} />}
      {mappedImp && kind === "ar" && <ArPreview imp={mappedImp as StoredAr} sysId={sysId} back={back} q={`mimp=${mappedImp.id}`} apply={applyMappedAr} />}
    </details>
  );
}

/** Which column holds each field, and how the tool's values translate; kept for this system and source. */
function MappingForm({ imp, sysId, back }: { imp: StoredMapped; sysId: number; back: string }) {
  const saved = savedMapping(sysId, imp.source, imp.kind) ?? {};
  const ok = !mappingProblems(imp.kind, saved, imp.headers).length && Object.keys(saved).length > 0;
  const cols = [{ v: "", l: "(none)" }, ...imp.headers.map((h) => ({ v: h, l: h }))];
  return (
    <details className="small" open={!ok} style={{ marginTop: 10 }}>
      <summary><b>{imp.filename}</b> from {imp.source}: {imp.rows.length} record(s), {imp.headers.length} column(s){imp.note ? ` (${imp.note})` : ""}. {ok ? "Column mapping (saved; open to change)" : "Map its columns"}</summary>
      <form action={saveGrcMapping} style={{ marginTop: 8 }}>
        <Back to={`${back}?mimp=${imp.id}`} /><Hidden name="system_id" value={sysId} /><Hidden name="file_id" value={imp.id} />
        <div className="grid g2">{GRC_FIELDS[imp.kind].map((f) => (
          <label key={f.key} className="f">{f.label}{f.required ? " *" : ""}{f.help && <span className="mut"> ({f.help})</span>}<Select name={`map_${f.key}`} value={saved[f.key] ?? guess(f.key, imp.headers)} options={cols} /></label>
        ))}</div>
        {GRC_VALUE_MAPS[imp.kind].map((v) => (
          <label key={v.key} className="f">{v.label} <span className="mut">(their value=RAMP value; separated by semicolons. RAMP&apos;s values: {v.targets.join(", ")})</span>
            <input name={`map_${v.key}`} defaultValue={saved[v.key] ?? ""} placeholder={v.example} /></label>
        ))}
        <button className="auto">{ok ? "Save mapping and refresh the plan" : "Save mapping and preview"}</button>
      </form>
    </details>
  );
}

/** A starting guess from common header names; the ISSO confirms it. */
function guess(key: string, headers: string[]): string {
  const re: Record<string, RegExp> = { id: /^(id|record id|poam id|finding id|tracking id|issue id)$/i, title: /^(title|weakness|name|finding|issue)$/i, description: /description|details/i, control: /control/i,
    severity: /severity|risk rating|criticality/i, status: /^status$|state/i, due: /due|scheduled|completion|target date/i, remediation: /remediation|plan|mitigation/i, remarks: /remark|comment|note/i,
    result: /result|outcome|status/i, objective: /objective/i, assessment: /assessment|test plan|project/i, finding: /finding|weakness/i, evidence: /evidence|observation/i };
  return headers.find((h) => re[key]?.test(h.trim())) ?? "";
}

function PoamPreview({ imp, sysId, back, q, omode, apply }: { imp: StoredPoam; sysId: number; back: string; q: string; omode: "fill" | "overwrite"; apply: ApplyAction }) {
  const pv = poamPreview(sysId, imp, omode);
  const cnt = (a: string) => pv.plan.filter((r) => r.action === a).length;
  return (
    <div style={{ marginTop: 10 }}>
      <p className="small"><b>{imp.filename}</b> from {imp.source}{imp.data.oscalVersion ? <>: &quot;{imp.data.title}&quot; · OSCAL {imp.data.oscalVersion}</> : ""} · {imp.data.items.length} item(s) · SHA-256 <span className="mono">{imp.sha256.slice(0, 16)}…</span></p>
      {imp.data.warnings.map((w, i) => <p key={i} className="small" style={{ color: "var(--warn)" }}>{w}</p>)}
      {pv.owned && <p className="small"><Chip v={`${imp.source} owns this POA&M`} tone="info" /> Its values replace RAMP&apos;s, and its closures and risk acceptances apply as reported.</p>}
      <div className="actions"><span className="small">{cnt("Import")} new, {cnt("Update")} to update, {cnt("Same")} the same, {cnt("Own")} exported from here.</span>
        {!pv.owned && <Link className="btn sm" href={`${back}?${q}&omode=${omode === "fill" ? "overwrite" : "fill"}`}>{omode === "fill" ? "Preview replacing local values" : "Preview filling empty fields only"}</Link>}</div>
      <div className="tw" style={{ maxHeight: 340 }}><table className="small"><thead><tr><th scope="col">Item</th><th scope="col">Action</th><th scope="col">Changes</th></tr></thead>
        <tbody>{pv.plan.filter((r) => r.action !== "Same").slice(0, 400).map((r) => (
          <tr key={r.item.uuid}><td>{r.item.title}{r.item.control && <span className="mut"> · {controlAcronym(r.item.control)}</span>}</td><td><Chip v={r.action} tone={TONE[r.action] ?? ""} /></td>
            <td>{r.reason ? <span className="mut">{r.reason}</span>
              : r.action === "Import" ? <span className="mut">{[r.item.severity ?? "Moderate", r.item.status ?? "Open", r.item.deadline ? `due ${r.item.deadline}` : "", r.item.milestones.length ? `${r.item.milestones.length} milestone(s)` : ""].filter(Boolean).join(" · ")}</span>
              : <>{r.changes.map((c) => <div key={c.field}><b>{FIELD[c.field]}</b>: {c.from ? <s className="mut">{c.from.slice(0, 50)}</s> : <span className="mut">empty</span>} → {c.to.slice(0, 110)}</div>)}
                {r.status && <div><b>status</b>: {r.status.from} → {r.status.to} <span className="mut">({r.route})</span></div>}</>}</td></tr>
        ))}</tbody></table></div>
      <form action={apply} style={{ marginTop: 8 }}>
        <Back to={`${back}?${q}&omode=${omode}`} /><Hidden name="system_id" value={sysId} /><Hidden name="file_id" value={imp.id} /><Hidden name="mode" value={omode} />
        {pv.closedNew > 0 && <label className="chk"><input type="checkbox" name="include_closed" /> Also import the {pv.closedNew} item(s) the file reports as closed, as closed records</label>}
        <button className={omode === "overwrite" && !pv.owned ? "danger" : "pri"}>{pv.owned ? `Import (${imp.source} is the record)` : omode === "fill" ? "Import (fill empty fields)" : "Import (replace local values)"}</button>
      </form>
    </div>
  );
}

function ArPreview({ imp, sysId, back, q, apply }: { imp: StoredAr; sysId: number; back: string; q: string; apply: ApplyAction }) {
  const plan = arPreview(sysId, imp);
  const out = [...new Set(plan.flatMap((r) => r.outOfScope))];
  return (
    <div style={{ marginTop: 10 }}>
      <p className="small"><b>{imp.filename}</b> from {imp.source}{imp.data.oscalVersion ? <>: &quot;{imp.data.title}&quot; · OSCAL {imp.data.oscalVersion}</> : ""} · {imp.data.results.length} result(s) · SHA-256 <span className="mono">{imp.sha256.slice(0, 16)}…</span></p>
      {imp.data.warnings.map((w, i) => <p key={i} className="small" style={{ color: "var(--warn)" }}>{w}</p>)}
      {out.length > 0 && <p className="small" style={{ color: "var(--warn)" }}>Not selected for this system, left out: {out.slice(0, 30).map(controlAcronym).join(", ")}{out.length > 30 ? ` and ${out.length - 30} more` : ""}.</p>}
      <div className="tw" style={{ maxHeight: 340 }}><table className="small"><thead><tr><th scope="col">Result</th><th scope="col">Action</th><th scope="col">Findings</th></tr></thead>
        <tbody>{plan.map((r) => (
          <tr key={r.result.uuid}><td>{r.result.title}{r.result.start && <span className="mut"> · {r.result.start}{r.result.end ? ` to ${r.result.end}` : ""}</span>}</td><td><Chip v={r.action} tone={TONE[r.action] ?? ""} /></td>
            <td>{r.reason ? <span className="mut">{r.reason}</span> : <>{r.inScope} for selected controls: {(["Satisfied", "Other Than Satisfied", "Not Applicable"] as const).map((x) => `${r.result.findings.filter((f) => f.result === x).length} ${x}`).join(", ")}</>}</td></tr>
        ))}</tbody></table></div>
      {plan.some((r) => r.action === "Create" || r.action === "Update") && (
        <form action={apply} className="row" style={{ marginTop: 8 }}>
          <Back to={`${back}?${q}`} /><Hidden name="system_id" value={sysId} /><Hidden name="file_id" value={imp.id} />
          <label className="auto small">New assessments are <Select name="kind" value="Continuous Monitoring" options={ASSESSMENT_KINDS} /></label>
          <button className="pri auto">Import results</button>
        </form>
      )}
    </div>
  );
}

/** Read-only ServiceNow Table API pulls for this system: the rows land as an export to map, preview and apply. */
function PullSection({ kind, sysId, back }: { kind: GrcKind; sysId: number; back: string }) {
  const list = pulls(sysId, kind);
  return (
    <details className="small" style={{ marginTop: 8 }} open={list.length > 0}>
      <summary>Pull from ServiceNow (Table API, read-only){list.length ? `: ${list.length} set up` : ""}</summary>
      {list.map((x) => (
        <form key={x.source} action={runGrcPull} className="actions" style={{ marginTop: 6 }}>
          <Back to={back} /><Hidden name="system_id" value={sysId} /><Hidden name="kind" value={kind} /><Hidden name="source" value={x.source} />
          <span><b>{x.source}</b>: table <span className="mono">{x.config.table}</span> on {x.config.instance}{x.config.query && <> where <span className="mono">{x.config.query.slice(0, 80)}</span></>}{x.lastPulledAt ? ` · last pulled ${x.lastPulledAt} UTC (${x.lastCount ?? 0} records)` : ""}</span>
          <button className="sm pri" name="op" value="pull" aria-label={`Pull now from ${x.source}`}>Pull now</button><button className="sm" name="op" value="remove" aria-label={`Remove the pull from ${x.source}`}>Remove</button>
        </form>
      ))}
      <p className="mut" style={{ marginTop: 6 }}>RAMP only reads: <span className="mono">GET /api/now/table/&lt;table&gt;</span> with display values, paged. Choose the table and an encoded query that select this system&apos;s {kind === "poam" ? "POA&M items or issues" : kind === "ar" ? "control test results" : "control implementations"}; IRM and CAM table names vary by instance. The user needs roles that can read that table and nothing more; its password comes from an environment variable, and the instance host must be on the outbound allow list. Pulled records go through the column mapping and preview above.</p>
      <form action={saveGrcPull}>
        <Back to={back} /><Hidden name="system_id" value={sysId} /><Hidden name="kind" value={kind} />
        <div className="grid g2">
          <label className="f">Source name<input name="source" defaultValue="ServiceNow" maxLength={80} required /></label>
          <label className="f">Instance URL<input name="instance" placeholder="https://example.service-now.com" required /></label>
          <label className="f">User name<input name="username" required autoComplete="off" /></label>
          <label className="f">Password: environment variable name<input name="password_env" placeholder="RMF_INTEG_..." required autoComplete="off" /></label>
          <label className="f">Table<input name="table" placeholder="the table's name" required /></label>
          <label className="f">Fields (optional, comma-separated)<input name="fields" placeholder="number,short_description,state" /></label>
        </div>
        <label className="f">Encoded query (optional)<input name="query" placeholder="for example a filter on this system's profile or package" /></label>
        <button className="auto">Save pull settings</button>
      </form>
    </details>
  );
}

const CTL_FIELD: Record<string, string> = { impl_status: "status", impl_statement: "statement", responsible_role: "responsible", control_type: "designation", param_values: "parameters" };

/** The OSCAL SSP import's plan for mapped control implementations: fill empty fields or replace local values. */
function CtlPreview({ imp, sysId, back, q, omode }: { imp: StoredSsp; sysId: number; back: string; q: string; omode: "fill" | "overwrite" }) {
  const pv = sspPreview(sysId, imp, omode);
  const cnt = (a: string) => pv.plan.filter((r) => r.action === a).length;
  return (
    <div style={{ marginTop: 10 }}>
      <p className="small"><b>{imp.filename}</b> · {imp.data.controls.length} control(s) · SHA-256 <span className="mono">{imp.sha256.slice(0, 16)}…</span></p>
      {imp.data.warnings.map((w, i) => <p key={i} className="small" style={{ color: "var(--warn)" }}>{w}</p>)}
      <div className="actions"><span className="small">{cnt("Update")} to update, {cnt("Add")} not selected here, {cnt("Same")} the same, {cnt("Skipped")} skipped, {cnt("Unknown")} not in the catalog.</span>
        <Link className="btn sm" href={`${back}?${q}&omode=${omode === "fill" ? "overwrite" : "fill"}`}>{omode === "fill" ? "Preview replacing local values" : "Preview filling empty fields only"}</Link></div>
      <div className="tw" style={{ maxHeight: 340 }}><table className="small"><thead><tr><th scope="col">Control</th><th scope="col">Action</th><th scope="col">Changes</th></tr></thead>
        <tbody>{pv.plan.filter((r) => r.action !== "Same").slice(0, 400).map((r) => (
          <tr key={r.id}><td>{controlAcronym(r.id)}</td><td><Chip v={r.action} tone={r.action === "Update" ? "info" : r.action === "Add" ? "warn" : ""} /></td>
            <td>{r.reason ? <span className="mut">{r.reason}</span> : r.changes.map((c) => <div key={c.field}><b>{CTL_FIELD[c.field] ?? c.field}</b>: {c.from ? <s className="mut">{c.from.slice(0, 50)}</s> : <span className="mut">empty</span>} → {c.to.slice(0, 110)}</div>)}</td></tr>
        ))}</tbody></table></div>
      <form action={applyMappedControls} style={{ marginTop: 8 }}>
        <Back to={`${back}?${q}&omode=${omode}`} /><Hidden name="system_id" value={sysId} /><Hidden name="file_id" value={imp.id} /><Hidden name="mode" value={omode} />
        {cnt("Add") > 0 && <label className="chk"><input type="checkbox" name="add_controls" /> Also select the {cnt("Add")} control(s) the export has that are not selected here</label>}
        <button className={omode === "overwrite" ? "danger" : "pri"}>{omode === "fill" ? "Import (fill empty fields)" : "Import (replace local values)"}</button>
      </form>
    </div>
  );
}
