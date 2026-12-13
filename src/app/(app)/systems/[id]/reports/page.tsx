import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { BRANCHES } from "@/lib/emass-core";
import { fwAssessments } from "@/lib/frameworks";
import { sspVersions } from "@/lib/ssp171";
import { target as fwTarget } from "@/lib/frameworks-core";

import { KeyedSelect } from "@/components/ui";
import { enabledModules, linkOff } from "@/lib/modules";
import { activePrograms } from "@/lib/accred";
export const metadata = { title: "Reports & export" };

export default async function Reports({ params }: { params: Promise<{ id: string }> }) {
  const { sys } = await loadSystem(params);
  const b = `/systems/${sys.id}/reports`, api = `/api/systems/${sys.id}`;
  const mods = enabledModules(), anyProgram = activePrograms().length > 0;
  const shown = (h: string) => !linkOff(h, mods) && (anyProgram || !/\/(reports|export)\/accreditation/.test(h));
  const assessments = all<{ id: number; name: string; status: string }>("SELECT id, name, status FROM assessments WHERE system_id = ? ORDER BY id DESC", sys.id);
  const packages = all<{ id: number; at: string; sha256: string; bytes: number; files: number; artifacts: number; assessment_id: number | null; display_name: string | null }>(
    "SELECT p.*, u.display_name FROM package_log p LEFT JOIN users u ON u.id = p.user_id WHERE p.system_id = ? ORDER BY p.id DESC LIMIT 10", sys.id);
  const poamCount = all<{ n: number }>("SELECT COUNT(*) AS n FROM poam_items WHERE system_id = ?", sys.id)[0].n;
  const artCount = all<{ n: number; b: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS b FROM artifacts WHERE system_id = ?", sys.id)[0];
  const items: [string, string, string][] = [
    ["System Security & Privacy Plan", `${b}/ssp`, "Printable SSP: description, categorization, roles, control implementations and parameters."],
    ["Boundary and data flow diagram", `/systems/${sys.id}/diagram`, "Drawn from the inventory, interconnections, ports and external providers; prints, or downloads as SVG."],
    ["Security Categorization", `${b}/categorization`, "Printable FIPS 199 (or CNSSI 1253) categorization: information types with provisional and selected levels and the rationale for adjustments, the categorization, and the review and approval record (C-1 to C-3)."],
    ["Privacy Threshold Analysis / Privacy Impact Assessment", `${b}/pia`, "Printable PTA and, when PII is handled, PIA: determination, Privacy Act, SORN and PRA answers, requirements and contacts."],
    ["Security Assessment Plan", `${b}/sap`, "Printable SAP for the latest (or a chosen) assessment: approval history, team and schedule, scope, methodology and the controls in scope (A-2)."],
    ["Security Assessment Report", `${b}/sar`, "Printable SAR for the latest (or a chosen) assessment with findings."],
    ["Accreditation Workflow", `${b}/accreditation`, "Printable status of one accreditation program (FedRAMP, GovRAMP, TX-RAMP, ICD 503, JSIG): every step with its citations, status, what was recorded and by whom, due dates, and the record of changes."],
    ["Certification Package Overview (FedRAMP)", `${b}/cpo`, "The FedRAMP Certification Package Overview (FRC-CSO-PKG) the other FedRAMP documents point to: identification, certification profile, service properties, contacts, assessor and third-party resources, printable, with a JSON download following FedRAMP's draft schema."],
    ["Ongoing Certification Report (FedRAMP)", `${b}/ocr`, "The 3-monthly FedRAMP Ongoing Certification Report (CCM-OCR-AVL): changes, planned changes, accepted vulnerabilities, transformative changes, recommendations, agencies and reportable incidents, drawn from RAMP where it can be, printable, with a JSON download following FedRAMP's draft schema."],
    ["Incident Report (FedRAMP)", `${b}/iec`, "A FedRAMP Initial, Ongoing or Final Incident Report for a FedRAMP Reportable Incident (IEC-CSO-IIR, -OIR, -FIR), printable, with a JSON download following FedRAMP's draft schema."],
    ["Significant Change Notification (FedRAMP)", `${b}/scn`, "A FedRAMP Significant Change Notification for an adaptive or transformative change (SCN-CSO-INF), printable, with its notices and deadlines and a JSON download following FedRAMP's draft schema."],
    ["Security Decision Record (FedRAMP)", `${b}/sdr`, "The FedRAMP Security Decision Record (SDR-CSO-FRR) from the recorded responses to the 2026 rules and KSIs, the Rev5 controls and the PPSM registry, printable, with a JSON download following FedRAMP's draft schema. Needs a FedRAMP certification profile."],
    ["Interconnection Agreement Summary", `${b}/isa`, "Printable summary of one interconnection (CA-3, SP 800-47 Rev. 1): both systems, the connection, the data exchanged, the controls, the agreement's terms, open issues and signature lines. It can serve as the draft ISA or MOU."],
    ["Security Impact Analysis", `${b}/sia`, "Printable CM-4 analysis for the latest (or a chosen) change: the proposed change, its impact, controls affected, the reauthorization finding, the decision, implementation, verification and the record of actions."],
    ["Contingency Plan Summary", `${b}/cp`, "Printable summary of the Contingency tab in SP 800-34 order: plan information, business impact analysis, recovery strategy and procedures, roles, tests and open gaps (CP-2)."],
    ["Risk Assessment Report", `${b}/rar`, "Printable RAR from the risk register (RA-3): threats, vulnerabilities, likelihood, impact, responses, residual risk and acceptances, with the conditions in the current posture."],
    ["Authorization decision document", `${b}/authorization`, "Memorandum for the AO's decision (R-4): decision, termination date, conditions, residual risk, the package review and the risk as it stood on the decision date."],
    ["Plan of Action & Milestones", `${b}/poam`, "Printable POA&M with milestones."],
    ...(["r2", "r3"] as const).filter((rev) => sspVersions(sys.id, rev).length || rev === "r2").map((rev): [string, string, string] => {
      const v = sspVersions(sys.id, rev)[0];
      return [`System security plan, NIST SP 800-171 Rev ${rev === "r2" ? 2 : 3}`, v ? `/systems/${sys.id}/frameworks/ssp/print?v=${v.id}` : `/systems/${sys.id}/frameworks/ssp/print?rev=${rev}`,
        v ? `Published version ${v.version} (${v.published_on}), with its SHA-256. Other versions and the draft are on the Frameworks tab.` : "The current draft; no version is published yet. Write and publish it on the Frameworks tab."];
    }),
    ...fwAssessments(sys.id).slice(0, 6).map((a): [string, string, string] => [`${fwTarget(a.target)?.label ?? "800-171 / CMMC"} assessment report: ${a.name}`, `/systems/${sys.id}/frameworks/${a.id}/report`,
      `${a.status}${a.assessed_on ? ` ${a.assessed_on}` : ""}. Result, score, deductions, affirmations and every requirement.`]),
  ];
  const data: [string, string, string][] = [
    ["OSCAL System Security Plan (JSON)", `${api}/oscal/ssp`, "OSCAL 1.1 system-security-plan with implemented requirements and parameter values."],
    ["OSCAL Plan of Action & Milestones (JSON)", poamCount ? `${api}/oscal/poam` : "", poamCount ? "OSCAL 1.1 plan-of-action-and-milestones." : "Not available yet: OSCAL requires at least one POA&M item, and this system has none."],
    ["OSCAL Assessment Results (JSON)", assessments.length ? `${api}/oscal/ar` : "", assessments.length ? "OSCAL 1.1 assessment-results for every assessment." : "Not available yet: OSCAL requires at least one result, and this system has no assessments."],
    ["Control status (CSV / SCTM)", `${api}/export/controls.csv`, "One row per control: status, type, inheritance, assessment, statement."],
    ["POA&M (CSV)", `${api}/export/poam.csv`, "POA&M items with milestones, for spreadsheet tracking."],
    ["STIG findings (CSV)", `${api}/export/stigs.csv`, "Current STIG rule results by host with CAT, status, CCIs and mapped controls."],
    ["Vulnerability scan findings (CSV)", `${api}/export/scans.csv`, "Current ACAS/Nessus findings by host with CAT, CVEs, IAVM, first-seen and remediation due dates."],
    ["Hardware baseline (CSV)", `${api}/export/hardware.csv`, "Hardware inventory with manufacturer, model, serial, OS, approval and end-of-support dates; columns follow eMASS hardware baseline fields."],
    ["Software baseline (CSV)", `${api}/export/software.csv`, "Software inventory with vendor, version, approval, license and end-of-support dates; columns follow eMASS software baseline fields."],
    ["Interconnections (CSV)", `${api}/export/interconnections.csv`, "Interconnection register: partner, authorization, method, data, ISA/MOU type, signed, expiry and review dates, and agreement status."],
    ["Cryptographic inventory (CSV)", `${api}/export/crypto.csv`, "Each use of cryptography with its algorithms, module, FIPS 140 validation, CMVP certificate and status, quantum exposure, and what needs attention."],
    ["IA products and NIAP evaluation (CSV)", `${api}/export/ia-products.csv`, "Each IA or IA-enabled product with its NIAP status, Product Compliant List entry, protection profile, maintenance date, waiver and where it stands against SA-4(7)."],
    ["Media sanitization log (CSV)", `${api}/export/sanitization.csv`, "Each sanitized or destroyed item with its SP 800-88 method, technique, who did and verified it, destination and certificate (MP-6)."],
    ["Maintenance log (CSV)", `${api}/export/maintenance.csv`, "Each maintenance action with where it was done, who did, approved and escorted it, remote-session and off-site media checks, and the check of the controls afterward (MA-2, MA-4, MA-5)."],
    ["PKI certificates (CSV)", `${api}/export/certificates.csv`, "Each certificate with its subject, issuer, validity dates, key, fingerprint, and where it stands on expiry, key strength and issuer (SC-12, SC-17)."],
    ["Facilities (CSV)", `${api}/export/facilities.csv`, "Each facility the system runs in with its kind, the classification it is approved for, the approval reference and review date, and where it stands (PE-3)."],
    ["Authorized maintenance personnel (CSV)", `${api}/export/maintenance-personnel.csv`, "The organizations and people allowed to maintain the system, the access each holds, whether they may work without an escort, and until when (MA-5)."],
    ["Security directives (CSV)", `${api}/export/directives.csv`, "Each TASKORD, FRAGORD or CISA directive that applies to this system, with its dates, this system's response and where it stands (SI-5)."],
    ["PPSM registry (CSV)", `${api}/export/ppsm.csv`, "Registered ports, protocols and services with boundary, CAL result, justification and the hosts where each was seen listening."],
    ["Zero Trust activity roll-up (CSV)", `${api}/export/zt.csv`, "152 ZT activities with status, counts and coverage."],
    ["Accreditation workflows (CSV)", `${api}/export/accreditation.csv`, "Every step of the accreditation programs that apply (FedRAMP, GovRAMP, TX-RAMP, ICD 503, JSIG): stage, citations, status, the check's detail, due date, and who recorded it."],
    ["FedRAMP 2026 rules (CSV)", `${api}/export/fedramp-rules.csv`, "The FedRAMP Consolidated Rules for 2026 that apply to the recorded certification type, path and class, with force, effective dates and JSON path. A header alone until the profile is recorded."],
    ...fwAssessments(sys.id).slice(0, 6).flatMap((a): [string, string, string][] => [
      [`${a.name}: results (CSV)`, `${api}/frameworks/${a.id}/results.csv`, "Summary for SPRS or the CMMC instance of eMASS, and every requirement's result, points, POA&M and evidence."],
      [`${a.name}: artifact hashes (CSV)`, `${api}/frameworks/${a.id}/artifacts.csv`, "Evidence artifacts with their SHA-256 hash values and the hashing algorithm (32 CFR 170.17(a)(1)(i)(J))."],
    ]),
  ];
  return (
    <>
      <div className="card">
        <h2>Authorization package</h2>
        <p className="small">One ZIP with everything an AO, SCA or receiving enclave needs: the SSP, SAR, POA&amp;M and PTA/PIA as standalone pages (open in any browser, print to PDF), every CSV export, OSCAL SSP, POA&amp;M and assessment results, the eMASS import workbooks, and the evidence artifacts. An index page lists every file with its SHA-256, and <span className="mono">manifest.json</span> and <span className="mono">SHA256SUMS.txt</span> let the receiver check nothing changed in transit, including across an air gap.</p>
        <form method="get" action={`${api}/package`} className="row">
          <label className="f auto">Evidence artifacts<KeyedSelect name="artifacts" defaultValue="1"><option value="1">Include ({artCount.n}, {(artCount.b / 1048576).toFixed(1)} MB)</option><option value="0">Leave out (listed only)</option></KeyedSelect></label>
          <label className="f auto">Security assessment report<KeyedSelect name="assessment" defaultValue=""><option value="">Latest assessment</option>{assessments.map((a) => <option key={a.id} value={a.id}>#{a.id} {a.name} ({a.status})</option>)}</KeyedSelect></label>
          <button className="pri auto" style={{ alignSelf: "end", marginBottom: 10 }}>Download package</button>
        </form>
        <p className="small mut">The package carries the system&apos;s data and evidence; mark and handle it at the system&apos;s sensitivity. Packages are limited to 500 MB; larger evidence sets are listed but left out. Each download is recorded below and in the history with the ZIP&apos;s SHA-256, so the receiver can confirm it with you through a separate channel.</p>
        {packages.length > 0 && (
          <table className="small"><thead><tr><th scope="col">Generated (UTC)</th><th scope="col">By</th><th scope="col" className="num">Files</th><th scope="col" className="num">Evidence</th><th scope="col" className="num">Size</th><th scope="col">ZIP SHA-256</th></tr></thead>
            <tbody>{packages.map((p) => <tr key={p.id}><td className="nowrap">{p.at}</td><td>{p.display_name ?? "—"}</td><td className="num">{p.files}</td><td className="num">{p.artifacts}</td><td className="num nowrap">{(p.bytes / 1048576).toFixed(2)} MB</td><td className="mono" style={{ fontSize: 11, wordBreak: "break-all" }}>{p.sha256}</td></tr>)}</tbody></table>
        )}
      </div>
      <div className="grid g2">
        <div className="card"><h2>Reports (print to PDF)</h2>{items.filter(([, h]) => shown(h)).map(([t, h, d]) => <p key={h}><Link href={h}><b>{t}</b></Link><br /><span className="small mut">{d}</span></p>)}</div>
        <div className="card"><h2>Data exports</h2>{data.filter(([, h]) => !h || shown(h)).map(([t, h, d]) => <p key={t}>{h ? <a href={h}><b>{t}</b></a> : <b>{t}</b>}<br /><span className="small mut">{d}</span></p>)}
          <p className="small mut">Exports carry the system&apos;s data; handle them at its sensitivity. Every export is recorded in the history.</p></div>
      </div>
      <div className="card">
        <h2>eMASS import workbooks</h2>
        <p className="small">To send POA&amp;M items and test results straight to eMASS instead, use the <a href={`/systems/${sys.id}/emass`}>eMASS tab</a>.</p>
        <p className="small mut">Excel workbooks laid out for eMASS bulk import. Each includes a Notes sheet; the POA&amp;M workbook also has a Checks sheet listing rows eMASS would reject. Templates vary by DoD Component and eMASS release, so compare with your instance&apos;s template before the first import.</p>
        <div className="grid g2">
          <form method="get" action={`${api}/emass/poam.xlsx`}>
            <h3>POA&amp;M</h3>
            <label className="f">Template layout<KeyedSelect name="branch" defaultValue="navy">{Object.entries(BRANCHES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</KeyedSelect></label>
            <button className="pri">Download POA&amp;M workbook</button>
            <p className="small mut" style={{ marginTop: 6 }}>Every POA&amp;M item, one row per milestone, with eMASS status, severity and risk values.</p>
          </form>
          <form method="get" action={`${api}/emass/test-results.xlsx`}>
            <h3>Control test results</h3>
            <label className="f">Results from<KeyedSelect name="assessment" defaultValue=""><option value="">Latest assessment of each control</option>{assessments.map((a) => <option key={a.id} value={a.id}>#{a.id} {a.name} ({a.status})</option>)}</KeyedSelect></label>
            <button className="pri">Download test results workbook</button>
            <p className="small mut" style={{ marginTop: 6 }}>One row per CCI with Compliant, Non-Compliant or Not Applicable, date tested and tester.</p>
          </form>
        </div>
      </div>
    </>
  );
}
