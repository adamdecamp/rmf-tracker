import Link from "next/link";
import { notFound } from "next/navigation";
import { loadSystem } from "@/lib/page";
import { buildSnapshot, sspVersion, readSnapshot, isSspRev, type SspSnapshot } from "@/lib/ssp171";
import { SSP_REVS, odpShort, odpLabel } from "@/lib/ssp171-core";
import { PrintButton } from "@/components/PrintButton";

export const metadata = { title: "System security plan" };

export default async function SspPrint({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const sp = await searchParams;
  let snap: SspSnapshot | null = null, sha: string | null = null, intact = true, draft = false;
  if (sp.v) {
    const v = sspVersion(Number(sp.v));
    if (!v || v.system_id !== sys.id) notFound();
    const r = readSnapshot(v);
    snap = r.snap; sha = v.sha256; intact = r.intact;
  } else {
    const rev = isSspRev(sp.rev) ? sp.rev : "r2";
    snap = buildSnapshot(sys.id, rev, { title: `${sys.acronym || sys.name} System Security Plan (${SSP_REVS[rev]})`, version: "Draft", published_on: new Date().toISOString().slice(0, 10), approved_by: "" });
    draft = true;
  }
  const back = <Link className="btn sm" href={`/systems/${sys.id}/frameworks/ssp${snap ? `?rev=${snap.rev}` : ""}`}>Back to the plan</Link>;
  if (!snap) return <div className="card"><div className="actions noprint">{back}</div><p>This version&apos;s content was removed (spillage cleanup). Its record and SHA-256 remain: <span className="mono">{sha}</span>.</p></div>;
  const fams = [...new Set(snap.requirements.map((r) => r.family))];
  const desc: [string, string][] = [["Description", snap.system.description], ["Mission and business functions", snap.system.mission], ["Boundary", snap.system.boundary], ["Operating environment", snap.system.environment], ["Interconnections", snap.system.interconnections], ["Users", snap.system.users]];
  return (
    <div style={{ maxWidth: 960 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}><PrintButton />{back}</div>
      {draft && <p className="noprint small" style={{ color: "var(--warn)" }}>This is the current draft, not a published version.</p>}
      {!intact && <p style={{ color: "var(--bad)" }}><b>This version no longer matches its recorded SHA-256.</b> Its stored content has changed since it was published.</p>}
      <h2 className="doc-title">{snap.title}</h2>
      <p><b>{snap.system.name}</b>{snap.system.acronym && ` (${snap.system.acronym})`} · {snap.organization} · {snap.framework}<br />
        Version <b>{snap.version}</b> · {draft ? "draft generated" : "published"} {snap.published_on}{snap.approved_by && ` · approved by ${snap.approved_by}`}{sha && <><br /><span className="small mono">SHA-256 {sha}</span></>}</p>
      <h2>1. System identification and description</h2>
      <table className="small"><tbody><tr><th scope="row" style={{ width: 220 }}>System type</th><td>{snap.system.system_type}</td></tr></tbody></table>
      {desc.map(([k, v]) => <div key={k}><h3>{k}</h3><p style={{ whiteSpace: "pre-wrap" }}>{v || "Not documented."}</p></div>)}
      <h2>2. Roles</h2>
      {snap.roles.length ? <table className="small"><tbody>{snap.roles.map((r, i) => <tr key={i}><th scope="row" style={{ width: 280 }}>{r.role}</th><td>{r.name}{r.email && ` (${r.email})`}</td></tr>)}</tbody></table> : <p>None assigned.</p>}
      <h2>3. Frameworks the system must meet</h2>
      {snap.frameworks.length ? <table className="small"><thead><tr><th scope="col">Framework</th><th scope="col">Why</th><th scope="col">Standing</th></tr></thead><tbody>{snap.frameworks.map((f, i) => <tr key={i}><td>{f.framework}</td><td>{f.basis}</td><td>{f.standing}</td></tr>)}</tbody></table> : <p>None recorded beyond the RMF baseline.</p>}
      <h2>4. CMMC Assessment Scope</h2>
      <p>Level {snap.scope.level} rules: {snap.scope.summary}.</p>
      {snap.scope.assets.length > 0 && <table className="small"><thead><tr><th scope="col">Asset</th><th scope="col">Kind</th><th scope="col">Category</th><th scope="col">In scope</th><th scope="col">In network diagram</th><th scope="col">Treatment or justification</th></tr></thead>
        <tbody>{snap.scope.assets.map((a, i) => <tr key={i}><td>{a.name}</td><td>{a.kind}</td><td>{a.category}{a.specialized && ` (${a.specialized})`}</td><td>{a.in_scope === null ? "Depends" : a.in_scope ? "Yes" : "No"}</td><td>{a.diagram ? "Yes" : "No"}</td><td>{a.note}</td></tr>)}</tbody></table>}
      <h2>5. External service providers</h2>
      {snap.providers.length ? <table className="small"><thead><tr><th scope="col">Provider</th><th scope="col">CSP</th><th scope="col">Handles</th><th scope="col">FedRAMP</th><th scope="col">CRM on file</th><th scope="col">How it counts</th></tr></thead>
        <tbody>{snap.providers.map((p, i) => <tr key={i}><td>{p.name}{p.vendor && ` (${p.vendor})`}</td><td>{p.csp ? "Yes" : "No"}</td><td>{p.handles}</td><td>{p.fedramp || "—"}</td><td>{p.crm ? "Yes" : "No"}</td><td>{p.treatment}</td></tr>)}</tbody></table> : <p>None recorded.</p>}
      <h2>6. Interconnections</h2>
      {snap.connections.length ? <table className="small"><thead><tr><th scope="col">Connection</th><th scope="col">Partner</th><th scope="col">Direction</th><th scope="col">Agreement</th><th scope="col">Expires</th></tr></thead>
        <tbody>{snap.connections.map((x, i) => <tr key={i}><td>{x.name}</td><td>{x.partner}</td><td>{x.direction}</td><td>{x.agreement}</td><td>{x.expires}</td></tr>)}</tbody></table> : <p>None recorded.</p>}
      {snap.crypto && <>
        <h2>7. Cryptography protecting CUI</h2>
        {snap.crypto.length ? <div className="tx"><table className="small"><thead><tr><th scope="col">Use</th><th scope="col">Algorithms</th><th scope="col">Module</th><th scope="col">Validation</th><th scope="col">CMVP certificate</th></tr></thead>
          <tbody>{snap.crypto.map((c, i) => <tr key={i}><td>{c.name}<div className="mut">{c.use}</div></td><td>{c.algorithms}</td><td>{[c.module, c.vendor].filter(Boolean).join(", ")}</td><td>{c.validation}</td><td>{c.cmvp_cert}{c.cert_status && ` (${c.cert_status.toLowerCase()})`}</td></tr>)}</tbody></table></div>
          : <p>None recorded in the cryptographic inventory.</p>}
      </>}
      <h2>{snap.crypto ? 8 : 7}. Security requirements</h2>
      <p>{snap.summary.documented} of {snap.summary.total} requirements documented: {snap.summary.Implemented} implemented, {snap.summary["Partially implemented"]} partially implemented, {snap.summary.Planned} planned, {snap.summary["Not applicable"]} not applicable.</p>
      {fams.map((f) => (
        <div key={f}>
          <h3>{f}</h3>
          {snap!.requirements.filter((r) => r.family === f).map((r) => (
            <div key={r.id} style={{ breakInside: "avoid", marginBottom: 12 }}>
              <p style={{ margin: "6px 0 2px" }}><b>{r.id}{r.title && ` ${r.title}`}</b>: {r.text}</p>
              <table className="small"><tbody>
                <tr><th scope="row" style={{ width: 200 }}>Status</th><td>{r.status || "Not set"}{r.planned_date && ` (planned completion ${r.planned_date})`}</td></tr>
                <tr><th scope="row">Implementation</th><td style={{ whiteSpace: "pre-wrap" }}>{r.statement || "Not documented."}</td></tr>
                {r.responsible && <tr><th scope="row">Responsible</th><td>{r.responsible}</td></tr>}
                {r.provided_by && <tr><th scope="row">Provided by</th><td>{r.provided_by}{r.provider && `: ${r.provider}`}</td></tr>}
                {!!r.odps?.length && <tr><th scope="row">Organization-defined parameters</th><td><ul style={{ margin: 0, paddingLeft: 18 }}>{r.odps.map((o) => <li key={o.id}><span className="mono">{odpShort(o.id)}</span> {odpLabel(o.text)}: {o.value || <i>not assigned</i>}</li>)}</ul></td></tr>}
              </tbody></table>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
