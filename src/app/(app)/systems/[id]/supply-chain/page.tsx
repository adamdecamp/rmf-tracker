import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { scrmPicture, sbomPackages, supplierDue, isOpenVuln, SCRM_ROLES, CRITICALITY, ASSESSMENT_RESULTS, type Supplier } from "@/lib/scrm";
import { uploadSbom, sbomAction, saveSupplierAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi, fmtDate, KeyedSelect } from "@/components/ui";

import { artifactChoices } from "@/lib/artifacts";
export const metadata = { title: "Supply chain" };

const sevTone = (s: string) => (s === "critical" || s === "high" ? "bad" : s === "medium" ? "warn" : undefined);

export default async function SupplyChain({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/supply-chain`;
  const edit = can([...SCRM_ROLES]);
  const x = scrmPicture(sys.id);
  const today = new Date().toISOString().slice(0, 10);
  const software = all<{ id: number; name: string; version: string }>("SELECT id, name, version FROM components WHERE system_id = ? AND kind = 'Software' ORDER BY name", sys.id);
  const arts = artifactChoices(sys.id, x.suppliers.map((s) => s.attestation_artifact_id));
  const Sys = () => <><Back to={back} /><Hidden name="system_id" value={sys.id} /></>;
  // SBOMs past 180 days may not describe the software as installed now (SR-4; NTIA: a new SBOM with each release).
  const staleBefore = new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10);
  const isStale = (d: { created: string; imported_at: string }) => (d.created || d.imported_at).slice(0, 10) < staleBefore;
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Prohibited sources" v={x.prohibited.length} h={x.prohibited.length ? "Act now: see below" : "None found"} />
        <Kpi l="SBOMs" v={x.docs.length} h={`${x.packages} packages · ${x.docs.filter(isStale).length ? `${x.docs.filter(isStale).length} over 180 days old · ` : ""}${x.softwareWithoutSbom.length} software component(s) without one`} />
        <Kpi l="Open SBOM vulnerabilities" v={x.openVulns} h={`${x.openSevere} critical or high`} />
        <Kpi l="Supplier assessments due" v={x.suppliersOverdue} h={`${x.suppliers.length} supplier(s) in the register`} />
      </div>
      {x.prohibited.length > 0 && (
        <div className="card" style={{ borderColor: "var(--bad)" }}>
          <h2>Prohibited sources (SR-3, SR-5)</h2>
          <table className="small"><thead><tr><th scope="col">Where</th><th scope="col">Item</th><th scope="col">Matches</th><th scope="col">Basis</th></tr></thead>
            <tbody>{x.prohibited.map((p, i) => <tr key={i}><td>{p.where}</td><td><b>{p.what}</b></td><td>{p.match.name}</td><td>{p.match.basis}</td></tr>)}</tbody></table>
          <p className="small mut">Matches are by name, so confirm each one: remove or replace the item, or document a waiver. The list is set under Settings &amp; data.</p>
        </div>
      )}
      <div className="card">
        <h2>Software bills of materials (SR-4, CM-8)</h2>
        <p className="small">Import CycloneDX (JSON or XML) or SPDX 2.x (JSON or tag-value). Each SBOM is checked against the NTIA minimum elements. Vulnerabilities come only from data inside the SBOM (CycloneDX vulnerabilities and VEX analysis); RAMP does not look them up online. Re-importing a newer version of the same document replaces the old one. <Link href="/packages">Find a package across all systems</Link>.</p>
        {edit && (
          <form action={uploadSbom} className="actions" style={{ marginBottom: 10 }}>
            <Sys />
            <input type="file" name="file" aria-label="SBOM file (CycloneDX or SPDX)" required accept=".json,.xml,.spdx,.txt" />
            <KeyedSelect name="component_id" aria-label="Software component (optional)"><option value="">— Software component (optional) —</option>{software.map((c) => <option key={c.id} value={c.id}>{c.name} {c.version}</option>)}</KeyedSelect>
            <button className="sm">Import SBOM</button>
          </form>
        )}
        {x.docs.length > 0 && (
          <table className="small">
            <thead><tr><th scope="col">SBOM</th><th scope="col">Component</th><th scope="col" className="num">Packages</th><th scope="col">NTIA minimum elements</th><th scope="col">Imported</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{x.docs.map((d) => {
              const q = JSON.parse(d.quality) as { issues: string[]; meetsMinimum: boolean };
              return (
                <tr key={d.id}>
                  <td><b>{d.subject || d.filename}</b><div className="mut">{d.format} {d.spec_version} · {d.filename}{d.authors ? ` · by ${d.authors}` : ""}{d.created ? ` · ${d.created.slice(0, 10)}` : ""}</div></td>
                  <td>{d.component ?? <span className="mut">—</span>}</td>
                  <td className="num">{d.packages}</td>
                  <td>{q.meetsMinimum ? <Chip v="Meets" tone="ok" /> : <><Chip v="Gaps" tone="warn" />{q.issues.map((i, k) => <div key={k} className="mut">{i}</div>)}</>}</td>
                  <td className="nowrap">{fmtDate(d.imported_at)}<div className="mut">{d.importer}</div>{isStale(d) && <div style={{ color: "var(--warn)", whiteSpace: "normal" }}>Over 180 days old: ask for a current SBOM</div>}</td>
                  <td>{edit && <form action={sbomAction}><Sys /><Hidden name="op" value="delete" /><Hidden name="sbom_id" value={d.id} /><button className="sm danger" aria-label={`Delete SBOM ${d.subject || d.filename}`}>Delete</button></form>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
        {x.docs.map((d) => (
          <details key={d.id} id={`sbom-${d.id}`} open={sp.sbom === String(d.id)} style={{ marginTop: 6 }}><summary className="small">Packages in {d.subject || d.filename} ({d.packages})</summary>
            <table className="small"><thead><tr><th scope="col">Package</th><th scope="col">Version</th><th scope="col">Supplier</th><th scope="col">Identifier</th><th scope="col">License</th></tr></thead>
              <tbody>{sbomPackages(d.id).map((p) => <tr key={p.id}><td>{p.name}</td><td>{p.version || <span style={{ color: "var(--warn)" }}>missing</span>}</td><td>{p.supplier || <span style={{ color: "var(--warn)" }}>missing</span>}</td><td className="mono" style={{ overflowWrap: "anywhere" }}>{p.purl || p.cpe || p.hash || <span style={{ color: "var(--warn)" }}>missing</span>}</td><td>{p.licenses}</td></tr>)}</tbody></table>
          </details>
        ))}
        {x.softwareWithoutSbom.length > 0 && <p className="small" style={{ marginTop: 8 }}>Software components without an SBOM: {x.softwareWithoutSbom.map((c) => `${c.name}${c.version ? ` ${c.version}` : ""}`).join(", ")}. Ask the supplier for one (EO 14028; OMB M-22-18).</p>}
      </div>
      {x.vulns.length > 0 && (
        <div className="card tight">
          <h2 style={{ padding: "10px 12px 0" }}>Vulnerabilities reported in SBOMs</h2>
          <table>
            <thead><tr><th scope="col">Vulnerability</th><th scope="col">Severity</th><th scope="col">VEX state</th><th scope="col">In</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{x.vulns.map((v) => (
              <tr key={v.id}>
                <td><b className="mono">{v.vuln_id}</b><div className="small mut">{v.source}{v.detail ? ` · ${v.detail}` : ""}</div></td>
                <td><Chip v={v.severity} tone={sevTone(v.severity)} /></td>
                <td><Chip v={v.state.replace(/_/g, " ")} tone={isOpenVuln(v) ? "warn" : "ok"} /></td>
                <td className="small">{v.subject}</td>
                <td>{v.poam_id ? <Link href={`/systems/${sys.id}/poam/${v.poam_id}`}>POA&amp;M #{v.poam_id}</Link> : edit && isOpenVuln(v) && <form action={sbomAction}><Sys /><Hidden name="op" value="poam" /><Hidden name="vuln_id" value={v.id} /><button className="sm">Open POA&amp;M item</button></form>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <div className="card">
        <h2>Supplier register (SR-6)</h2>
        <p className="small mut">Assess suppliers by criticality: High every 12 months, Moderate every 24, Low every 36. Keep each software supplier&apos;s secure software development attestation (the CISA common form, OMB M-22-18 and M-23-16) as an artifact and link it here.</p>
        {x.suppliers.length > 0 && (
          <table className="small">
            <thead><tr><th scope="col">Supplier</th><th scope="col">Criticality</th><th scope="col">Assessment</th><th scope="col">Next due</th><th scope="col">Attestation</th></tr></thead>
            <tbody>{x.suppliers.map((s) => {
              const due = supplierDue(s);
              return (
                <tr key={s.id}>
                  <td><b>{s.name}</b>{s.country && <span className="mut"> · {s.country}</span>}<div className="mut">{s.products}</div></td>
                  <td><Chip v={s.criticality} tone={s.criticality === "High" ? "bad" : s.criticality === "Moderate" ? "warn" : undefined} /></td>
                  <td>{s.result}{s.last_assessed && <div className="mut">{fmtDate(s.last_assessed)}</div>}</td>
                  <td>{due ? <Chip v={due} tone={due < today ? "bad" : undefined} /> : <Chip v="Not assessed" tone={s.criticality === "Low" ? undefined : "bad"} />}</td>
                  <td>{s.attestation ? <a href={`/api/artifacts/${s.attestation_artifact_id}`}>{s.attestation}</a> : <span className="mut">None</span>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
        {x.vendorsNotInRegister.length > 0 && <p className="small">Vendors in the inventory but not in the register: {x.vendorsNotInRegister.join(", ")}.</p>}
        {edit && x.suppliers.map((s) => <details key={s.id}><summary className="small">Edit {s.name}</summary><SupplierForm sysId={sys.id} back={back} s={s} arts={arts} /></details>)}
        {edit && <details open={!x.suppliers.length}><summary className="small"><b>Add a supplier</b></summary><SupplierForm sysId={sys.id} back={back} arts={arts} /></details>}
      </div>
    </>
  );
}

function SupplierForm({ sysId, back, s, arts }: { sysId: number; back: string; s?: Supplier; arts: { id: number; title: string }[] }) {
  return (
    <form action={saveSupplierAction} style={{ marginTop: 6 }}>
      <Back to={back} /><Hidden name="system_id" value={sysId} />{s && <Hidden name="supplier_id" value={s.id} />}
      <div className="row">
        <label className="f" style={{ flex: 2 }}>Supplier<input name="name" required defaultValue={s?.name} /></label>
        <label className="f">Country<input name="country" defaultValue={s?.country} /></label>
        <label className="f">Criticality<KeyedSelect name="criticality" defaultValue={s?.criticality ?? "Moderate"}>{CRITICALITY.map((c) => <option key={c}>{c}</option>)}</KeyedSelect></label>
      </div>
      <label className="f">Products or services<input name="products" defaultValue={s?.products} /></label>
      <div className="row">
        <label className="f">Last assessed<input type="date" name="last_assessed" defaultValue={s?.last_assessed ?? ""} /></label>
        <label className="f">Result<KeyedSelect name="result" defaultValue={s?.result ?? "Not assessed"}>{ASSESSMENT_RESULTS.map((c) => <option key={c}>{c}</option>)}</KeyedSelect></label>
        <label className="f" style={{ flex: 2 }}>Attestation (artifact)<KeyedSelect name="attestation_artifact_id" defaultValue={s?.attestation_artifact_id ?? ""}><option value="">— none —</option>{arts.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</KeyedSelect></label>
      </div>
      <label className="f">Notes<input name="notes" defaultValue={s?.notes} placeholder="Foreign ownership, single source, open findings" /></label>
      <div className="actions"><button className="sm">{s ? "Save" : "Add supplier"}</button>{s && <button className="sm danger" name="op" value="delete" aria-label={`Remove supplier ${s.name}`}>Remove</button>}</div>
    </form>
  );
}
