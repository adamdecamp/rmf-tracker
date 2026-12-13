import { loadSystem } from "@/lib/page";
import { PENDING } from "@/lib/impl-plan-core";
import { all, getSetting } from "@/lib/db";
import { getControl, statementText, type Param, type StatementItem } from "@/lib/catalog";
import { systemControls, overallImpact, baselineName, effImpl } from "@/lib/systems";
import { roleName } from "@/lib/rmf";
import { revName } from "@/lib/rev";
import { PrintButton } from "@/components/PrintButton";
import Link from "next/link";
import { agencyMarksFor } from "@/lib/agency-frequency";
import { assessedTooRarely, type AgencyMark } from "@/lib/agency-marks-core";

/** One line per control on what the agency baseline requires. */
function agencyLine(m: AgencyMark, kind: "cms" | "dhs") {
  return [
    m.assess && `Assess: ${m.assess}.`, m.review && `Review: ${m.review}.`,
    m.core && kind === "dhs" && !m.assess && "DHS core control.", m.hva && "In CMS's HVA overlay.", m.supplemental && "CMS supplemental (optional).",
    m.notInBaseline && "Not in the agency's baseline at this level.",
  ].filter(Boolean).join(" ");
}
import { ppsEntries, portText } from "@/lib/ppsm";
import { privacyPicture } from "@/lib/privacy";
import { interconnectPicture } from "@/lib/interconnect";
import { reviews as recurringReviews, controlAcronymForSsp } from "@/lib/reviews";
import { profile as cpProfile, functions as cpFunctions, tests as cpTests } from "@/lib/contingency";
import { risksFor } from "@/lib/risks";
import { registrationPicture } from "@/lib/registration";

import { cryptoPicture } from "@/lib/crypto";
import { iaPicture } from "@/lib/niap";
import { facilityPicture, facilityState } from "@/lib/facility";
import { appointments, appointmentKey } from "@/lib/appointments";
import { diagram } from "@/lib/boundary-diagram";
import { BoundaryDiagram } from "@/components/BoundaryDiagram";
export const metadata = { title: "System security plan" };

export default async function Ssp({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const boundary = await diagram(sys.id);
  const showValues = (await searchParams).values === "1";
  const roles = all<{ role: string; user_id: number; display_name: string; email: string | null }>("SELECT r.role, r.user_id, u.display_name, u.email FROM (SELECT DISTINCT system_id, user_id, role FROM effective_roles) r JOIN users u ON u.id = r.user_id WHERE r.system_id = ? AND u.active = 1 ORDER BY r.role", sys.id);
  const types = all<{ code: string; name: string; conf: string; integ: string; avail: string; justification: string }>("SELECT t.code, t.name, s.conf, s.integ, s.avail, s.justification FROM system_info_types s JOIN info_types t ON t.id = s.info_type_id WHERE s.system_id = ?", sys.id);
  const comps = all<{ name: string; kind: string; vendor: string; version: string; location: string; model: string; os: string; eol_date: string | null }>("SELECT * FROM components WHERE system_id = ? ORDER BY kind, name", sys.id);
  const ctrls = systemControls(sys.id);
  const am = agencyMarksFor(sys, ctrls.map((c) => c.control_id));
  const pps = ppsEntries(sys.id, false);
  const priv = privacyPicture(sys.id);
  const ics = interconnectPicture(sys.id);
  const rvs = recurringReviews(sys.id).filter((r) => r.active);
  const cp = cpProfile(sys.id), cpf = cpFunctions(sys.id), cpt = cpTests(sys.id).slice(0, 5);
  const rks = risksFor(sys.id).filter((r) => r.status !== "Closed");
  const cry = cryptoPicture(sys.id);
  const ia = iaPicture(sys.id);
  const fac = facilityPicture(sys.id);
  const facLive = fac.rows.filter((r) => r.f.status !== "Retired");
  const appts = appointments(sys.id);
  const cryUsed = cry.list.filter((c) => c.status !== "Retired");
  const ident: [string, string][] = [
    ["System type", sys.system_type], ["Life cycle phase", sys.lifecycle], ["Control catalog", revName(sys.control_rev)], ["Baseline", baselineName(sys.baseline)],
    ["Authorization status", sys.ato_status + (sys.ato_expiration ? ` (terminates ${sys.ato_expiration})` : "")], ["Common control provider", sys.is_ccp ? "Yes" : "No"], ["Processes PII", sys.privacy_pii ? "Yes" : "No"],
  ];
  const rg = registrationPicture(sys.id);
  const yn = (b: boolean) => (b ? "Yes" : "No");
  if (rg.reg.updated_at) ident.push(
    ["Classification", rg.reg.classification || "Not recorded"], ["National security system", yn(rg.reg.nss)], ["Networks", rg.reg.networks.join(", ") || "Not recorded"],
    ["Mission criticality", rg.reg.mission_criticality || "Not recorded"], ["Operated by", rg.reg.operated_by || "Not recorded"], ["High value asset", rg.reg.hva ? `Yes${rg.reg.hva_id ? ` (${rg.reg.hva_id})` : ""}` : "No"], ["FISMA reportable", yn(rg.reg.fisma_reportable)],
    ...(rg.reg.cloud_model || rg.reg.cloud_level ? [["Cloud", [rg.reg.cloud_model, rg.reg.cloud_level, rg.reg.cloud_provider].filter(Boolean).join(" · ")] as [string, string]] : []),
    ...(rg.reg.cssp_provider ? [["CSSP alignment", `${rg.reg.cssp_provider}${rg.reg.cssp_expires ? `, agreement expires ${rg.reg.cssp_expires}` : ""}`] as [string, string]] : []),
    ...(rg.reg.connection_approval ? [["DISN connection approval", `${rg.reg.connection_approval}${rg.reg.connection_ref ? ` (${rg.reg.connection_ref})` : ""}${rg.reg.connection_expires ? `, expires ${rg.reg.connection_expires}` : ""}`] as [string, string]] : []),
    ...(rg.reg.dod_component ? [["DoD Component", rg.reg.dod_component] as [string, string]] : []),
    ...(rg.reg.ditpr_id ? [["DITPR ID", rg.reg.ditpr_id] as [string, string]] : []),
    ...(rg.reg.inventory_id ? [["Inventory ID", rg.reg.inventory_id] as [string, string]] : []),
  );
  const desc: [string, string][] = [["Description", sys.description], ["Mission and business functions", sys.mission], ["Authorization boundary", sys.boundary], ["Operating environment", sys.environment], ["Interconnections", sys.interconnections], ["Users", sys.users_description]];
  return (
    <div style={{ maxWidth: 960 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}><PrintButton /></div>
      <h2 className="doc-title">System Security and Privacy Plan</h2>
      <p><b>{sys.name}</b>{sys.acronym && ` (${sys.acronym})`} · {getSetting("org_name")} · generated {new Date().toISOString().slice(0, 10)}</p>
      <h2>1. System identification</h2>
      <div className="tx"><table className="small"><tbody>{ident.map(([k, v]) => <tr key={k}><th scope="row" style={{ width: 220 }}>{k}</th><td>{v}</td></tr>)}</tbody></table></div>
      <h2>2. Roles</h2>
      <div className="tx"><table className="small"><tbody>{roles.map((r, i) => { const a = appts.get(appointmentKey(r.user_id, r.role)); return <tr key={i}><th scope="row" style={{ width: 280 }}>{roleName(r.role)}</th><td>{r.display_name}{r.email ? ` (${r.email})` : ""}</td><td>{a ? `Appointed in writing ${a.signed_on}${a.appointed_by ? ` by ${a.appointed_by}` : ""}${a.reference ? ` (${a.reference})` : ""}${a.expires_on ? `, ${a.expires_on < new Date().toISOString().slice(0, 10) ? "ended" : "ends"} ${a.expires_on}` : ""}` : ""}</td></tr>; })}</tbody></table></div>
      <h2>3. System description</h2>
      {desc.map(([k, v]) => <div key={k}><h3>{k}</h3><p style={{ whiteSpace: "pre-wrap" }}>{v || "Not documented."}</p></div>)}
      <h2>4. Security categorization (FIPS 199)</h2>
      <p>Confidentiality <b>{sys.conf ?? "—"}</b>, integrity <b>{sys.integ ?? "—"}</b>, availability <b>{sys.avail ?? "—"}</b>; overall <b>{overallImpact(sys) ?? "—"}</b> (status: {sys.categorization_status}).</p>
      <div className="tx"><table className="small"><thead><tr><th scope="col">Information type</th><th scope="col">C</th><th scope="col">I</th><th scope="col">A</th><th scope="col">Rationale</th></tr></thead><tbody>{types.map((t) => <tr key={t.code}><td>{t.code} {t.name}</td><td>{t.conf}</td><td>{t.integ}</td><td>{t.avail}</td><td>{t.justification}</td></tr>)}</tbody></table></div>
      {sys.categorization_justification && <p style={{ whiteSpace: "pre-wrap" }}>{sys.categorization_justification}</p>}
      <h3>Privacy</h3>
      {priv.rec ? <p className="small">{priv.det.headline}. PTA/PIA status {priv.p.status}{priv.p.approved_at ? `, approved ${priv.p.approved_at}` : ""}{priv.p.next_review ? `, next review ${priv.p.next_review}` : ""}.{priv.p.pii_impact && ` PII confidentiality impact level ${priv.p.pii_impact}.`}{priv.p.sorn_id && ` System of records notice ${priv.p.sorn_id}.`}{priv.p.omb_control && ` OMB control number ${priv.p.omb_control}.`} See the PTA/PIA report for detail.</p> : <p className="small">No privacy threshold analysis recorded.</p>}
      <h2>5. Components</h2>
      {boundary && <><h3>Authorization boundary and data flows</h3><p className="small">Drawn from the records below on the day this plan was generated; the engineering diagram is kept under Artifacts.</p><BoundaryDiagram sc={boundary} /></>}
      <div className="tx"><table className="small"><thead><tr><th scope="col">Name</th><th scope="col">Kind</th><th scope="col">Vendor / model / version</th><th scope="col">Operating system</th><th scope="col">Location</th><th scope="col">End of support</th></tr></thead><tbody>{comps.map((c, i) => <tr key={i}><td>{c.name}</td><td>{c.kind}</td><td>{[c.vendor, c.model, c.version].filter(Boolean).join(" ")}</td><td>{c.os}</td><td>{c.location}</td><td>{c.eol_date ?? ""}</td></tr>)}</tbody></table></div>
      <h3>Interconnections</h3>
      {ics.list.some((c) => c.status !== "Disconnected") ? <div className="tx"><table className="small"><thead><tr><th scope="col">Interconnection</th><th scope="col">Partner</th><th scope="col">Partner authorization</th><th scope="col">Direction / method</th><th scope="col">Data</th><th scope="col">Agreement</th><th scope="col">Signed</th><th scope="col">Expires</th><th scope="col">Status</th></tr></thead><tbody>{ics.list.filter((c) => c.status !== "Disconnected").map((c) => <tr key={c.id}><td>{c.name}</td><td>{[c.partner_system, c.partner_org].filter(Boolean).join(", ")}</td><td>{c.partner_ato}</td><td>{c.direction}, {c.method}{c.cds_product && <div>CDS: {c.cds_product}{c.cds_baseline ? ` (${c.cds_baseline})` : ""}</div>}</td><td>{c.data_types}{c.pii_shared ? " (PII)" : ""}</td><td>{c.agreement_type} {c.agreement_ref}</td><td>{c.signed_date ?? ""}</td><td>{c.expiration_date ?? ""}</td><td>{c.status} · {ics.check.get(c.id)!.state}</td></tr>)}</tbody></table></div> : <p className="small">None recorded.</p>}
      <h3>Ports, protocols and services</h3>
      {pps.length ? <div className="tx"><table className="small"><thead><tr><th scope="col">Protocol</th><th scope="col">Port(s)</th><th scope="col">Service</th><th scope="col">Direction</th><th scope="col">Boundary</th><th scope="col">PPSM CAL</th><th scope="col">Purpose</th><th scope="col">Status</th></tr></thead><tbody>{pps.map((e) => <tr key={e.id}><td>{e.protocol}</td><td>{portText(e)}</td><td>{e.service}</td><td>{e.direction}</td><td>{e.boundary}</td><td>{e.cal}</td><td>{e.purpose}</td><td>{e.status}</td></tr>)}</tbody></table></div> : <p>None registered.</p>}
      <h3>Cryptographic protection (SC-13)</h3>
      {cryUsed.length ? <div className="tx"><table className="small"><thead><tr><th scope="col">Use</th><th scope="col">Algorithms</th><th scope="col">Module</th><th scope="col">Validation</th><th scope="col">Protects CUI</th><th scope="col">Quantum exposure</th><th scope="col">Migration plan</th><th scope="col">Status</th></tr></thead>
        <tbody>{cryUsed.map((c) => { const k = cry.check.get(c.id)!; return <tr key={c.id}><td>{c.name}<div className="mut">{c.use}{c.component_name ? `, ${c.component_name}` : ""}</div></td><td>{c.algorithms}</td><td>{[c.module, c.vendor].filter(Boolean).join(", ")}</td>
          <td>{c.validation || "Unknown"}{c.cmvp_cert && `, CMVP ${c.cmvp_cert}`}{c.cert_status && ` (${c.cert_status.toLowerCase()})`}</td><td>{c.protects_cui ? "Yes" : "No"}</td><td>{k.quantum}</td><td>{c.pq_plan}{c.pq_target && ` (by ${c.pq_target})`}</td><td>{c.status}</td></tr>; })}</tbody></table></div>
        : <p>None recorded.</p>}
      <h3>IA and IA-enabled products (SA-4(7))</h3>
      {ia.list.length ? <div className="tx"><table className="small"><thead><tr><th scope="col">Product</th><th scope="col">Role and technology</th><th scope="col">NIAP</th><th scope="col">Where it stands</th></tr></thead>
        <tbody>{ia.list.map((p) => { const k = ia.check.get(p.component_id)!; return <tr key={p.component_id}><td>{p.name}<div className="mut">{[p.vendor, p.model || p.version].filter(Boolean).join(" ")}</div></td><td>{p.role}{p.technology && `, ${p.technology}`}</td>
          <td>{p.niap || "Not recorded"}{p.pcl_id && `, PCL ${p.pcl_id}`}{p.waiver && <div className="mut">Waiver: {p.waiver}</div>}</td><td>{k.state}</td></tr>; })}</tbody></table></div>
        : <p className="small">No IA or IA-enabled products are listed{ia.required ? "; NIAP evaluation is required for this system (CNSSP 11, DoDI 8500.01)" : ""}.</p>}
      <h3>Facilities (PE-2, PE-3)</h3>
      {facLive.length ? <div className="tx"><table className="small"><thead><tr><th scope="col">Facility</th><th scope="col">Kind</th><th scope="col">Approved for</th><th scope="col">Approval</th><th scope="col">Review due</th><th scope="col">Where it stands</th></tr></thead>
        <tbody>{facLive.map(({ f, k }) => <tr key={f.id}><td>{f.name}{f.location && <div className="mut">{f.location}</div>}</td><td>{f.kind || "Not recorded"}</td><td>{f.approved_level || "Not recorded"}</td>
          <td>{[f.approval_ref, f.approved_by, f.approved_on].filter(Boolean).join(", ")}</td><td>{f.review_due ?? ""}</td><td>{facilityState(f, k)}{k.problems.length > 0 && <div className="mut">{k.problems.join(" ")}</div>}</td></tr>)}</tbody></table></div>
        : <p className="small">{fac.problems[0] ?? "No facilities recorded."}</p>}
      <h2>6. Continuous monitoring strategy</h2>
      <p style={{ whiteSpace: "pre-wrap" }}>{sys.conmon_strategy || "Not documented."}</p>
      <h3>Recurring tests and reviews</h3>
      {rvs.length ? <div className="tx"><table className="small"><thead><tr><th scope="col">Activity</th><th scope="col">Control</th><th scope="col">Frequency</th><th scope="col">Owner</th><th scope="col">Last done</th><th scope="col">Next due</th></tr></thead><tbody>{rvs.map((r) => <tr key={r.id}><td>{r.title}</td><td>{r.control_id ? controlAcronymForSsp(r.control_id) : ""}</td><td>Every {r.months} month(s)</td><td>{r.owner_role}</td><td>{r.last_done ?? "Not yet recorded"}</td><td>{r.state.due}</td></tr>)}</tbody></table></div> : <p className="small">None tracked.</p>}
      <h3>Risk register (RA-3)</h3>
      {rks.length ? <div className="tx"><table className="small"><thead><tr><th scope="col">Risk</th><th scope="col">Inherent</th><th scope="col">Response</th><th scope="col">Residual</th><th scope="col">Accepted until</th></tr></thead><tbody>{rks.map((r) => <tr key={r.id}><td>{r.title}</td><td>{r.risk}</td><td>{r.response}</td><td>{r.residual ?? "—"}</td><td>{r.acceptance_expires ?? "—"}</td></tr>)}</tbody></table></div> : <p className="small">No open risks recorded.</p>}
      <h3>Contingency planning</h3>
      {cp || cpf.length ? (
        <>
          <p className="small">Plan: {cp?.plan_title ?? "not linked"}{cp?.plan_version ? `, version ${cp.plan_version}` : ""}{cp?.plan_approved_on ? `, approved ${cp.plan_approved_on}` : ""}. Alternate storage: {cp?.alt_storage || "not recorded"}. Alternate processing: {cp?.alt_processing || "not recorded"}. Backups: {cp?.backup_frequency || "not recorded"}{cp?.backup_location ? `, kept at ${cp.backup_location}` : ""}.</p>
          {cpf.length > 0 && <div className="tx"><table className="small"><thead><tr><th scope="col">Mission / business function</th><th scope="col">MTD (h)</th><th scope="col">RTO (h)</th><th scope="col">RPO (h)</th></tr></thead><tbody>{cpf.map((f) => <tr key={f.id}><td>{f.name}</td><td>{f.mtd_hours ?? "—"}</td><td>{f.rto_hours ?? "—"}</td><td>{f.rpo_hours ?? "—"}</td></tr>)}</tbody></table></div>}
          {cpt.length > 0 && <p className="small">Recent tests: {cpt.map((t) => `${t.test_date} ${t.kind.toLowerCase()} (${t.result ?? "not measured"})`).join("; ")}.</p>}
        </>
      ) : <p className="small">Not documented.</p>}
      <h2>7. Control implementations ({ctrls.filter((c) => c.included).length})</h2>
      {am && <p className="small">Each control shows what {am.source} requires of it: how often it is assessed{am.kind === "cms" ? " and reviewed, and whether it is in CMS's HVA overlay" : ", for DHS core controls"}.{showValues ? ` The ${am.kind === "cms" ? "CMS statements" : "DHS values"} are shown as the agency gives them.` : ""} <Link className="noprint" href={`/systems/${sys.id}/reports/ssp${showValues ? "" : "?values=1"}`}>{showValues ? "Hide" : "Show"} the {am.kind === "cms" ? "CMS statements" : "DHS values"}</Link></p>}
      {ctrls.map((r) => {
        const c = getControl(r.control_id)!;
        const ps: Param[] = JSON.parse(c.params);
        const state = r.included ? `${effImpl(r)}${r.control_type !== "Common" && PENDING.includes(effImpl(r)) && r.planned_date ? ` (planned ${r.planned_date.slice(0, 10)})` : ""} · ${r.control_type}${r.provider_name ? ` (inherited from ${r.provider_name})` : ""}` : `Tailored out: ${r.tailoring_justification}`;
        return (
          <div key={r.control_id} style={{ breakInside: "avoid", borderTop: "1px solid var(--line)", paddingTop: 8, marginTop: 8 }}>
            <h3>{c.label} {c.title} <span className="mut small">— {state}</span></h3>
            <div className="stmt small">{statementText(JSON.parse(c.statement) as StatementItem, ps, JSON.parse(r.param_values))}</div>
            {am && am.marks[r.control_id] && (() => { const m = am.marks[r.control_id], line = agencyLine(m, am.kind); return (
              <div className="small" style={{ marginTop: 6 }}>
                {line && <><b>{am.source}:</b> {line}{assessedTooRarely(m, r.assess_frequency_days, !!r.included) && <span style={{ color: "var(--warn)" }}> This system assesses it every {r.assess_frequency_days} days.</span>}</>}
                {showValues && m.values && <><div className="mut" style={{ marginTop: 4 }}>{am.valuesLabel}</div><div className="mono" style={{ whiteSpace: "pre-wrap" }}>{m.values}</div></>}
              </div>
            ); })()}
            {!!r.included && (
              <p className="small" style={{ whiteSpace: "pre-wrap", marginTop: 6 }}>
                <b>Implementation:</b> {r.impl_statement || "Not documented."}
                {r.responsible_role && <><br /><b>Responsible:</b> {r.responsible_role}</>}
                {r.provider_statement && <><br /><b>Provider implementation:</b> {r.provider_statement}</>}
                {r.customer_responsibility && <><br /><b>Customer responsibility:</b> {r.customer_responsibility}</>}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
