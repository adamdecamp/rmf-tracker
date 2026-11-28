import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { BRANCHES } from "@/lib/emass-core";

export default async function Reports({ params }: { params: Promise<{ id: string }> }) {
  const { sys } = await loadSystem(params);
  const b = `/systems/${sys.id}/reports`, api = `/api/systems/${sys.id}`;
  const assessments = all<{ id: number; name: string; status: string }>("SELECT id, name, status FROM assessments WHERE system_id = ? ORDER BY id DESC", sys.id);
  const items: [string, string, string][] = [
    ["System Security & Privacy Plan", `${b}/ssp`, "Printable SSP: description, categorization, roles, control implementations and parameters."],
    ["Privacy Threshold Analysis / Privacy Impact Assessment", `${b}/pia`, "Printable PTA and, when PII is handled, PIA: determination, Privacy Act, SORN and PRA answers, requirements and contacts."],
    ["Security Assessment Report", `${b}/sar`, "Printable SAR for the latest (or a chosen) assessment with findings."],
    ["Plan of Action & Milestones", `${b}/poam`, "Printable POA&M with milestones."],
  ];
  const data: [string, string, string][] = [
    ["OSCAL System Security Plan (JSON)", `${api}/oscal/ssp`, "OSCAL 1.1 system-security-plan with implemented requirements and parameter values."],
    ["OSCAL Plan of Action & Milestones (JSON)", `${api}/oscal/poam`, "OSCAL 1.1 plan-of-action-and-milestones."],
    ["OSCAL Assessment Results (JSON)", `${api}/oscal/ar`, "OSCAL 1.1 assessment-results for every assessment."],
    ["Control status (CSV / SCTM)", `${api}/export/controls.csv`, "One row per control: status, type, inheritance, assessment, statement."],
    ["POA&M (CSV)", `${api}/export/poam.csv`, "POA&M items with milestones, for spreadsheet tracking."],
    ["STIG findings (CSV)", `${api}/export/stigs.csv`, "Current STIG rule results by host with CAT, status, CCIs and mapped controls."],
    ["Vulnerability scan findings (CSV)", `${api}/export/scans.csv`, "Current ACAS/Nessus findings by host with CAT, CVEs, IAVM, first-seen and remediation due dates."],
    ["Hardware baseline (CSV)", `${api}/export/hardware.csv`, "Hardware inventory with manufacturer, model, serial, OS, approval and end-of-support dates; columns follow eMASS hardware baseline fields."],
    ["Software baseline (CSV)", `${api}/export/software.csv`, "Software inventory with vendor, version, approval, license and end-of-support dates; columns follow eMASS software baseline fields."],
    ["Interconnections (CSV)", `${api}/export/interconnections.csv`, "Interconnection register: partner, authorization, method, data, ISA/MOU type, signed, expiry and review dates, and agreement status."],
    ["PPSM registry (CSV)", `${api}/export/ppsm.csv`, "Registered ports, protocols and services with boundary, CAL result, justification and the hosts where each was seen listening."],
    ["Zero Trust activity roll-up (CSV)", `${api}/export/zt.csv`, "152 ZT activities with status, counts and coverage."],
  ];
  return (
    <>
      <div className="grid g2">
        <div className="card"><h2>Reports (print to PDF)</h2>{items.map(([t, h, d]) => <p key={h}><Link href={h}><b>{t}</b></Link><br /><span className="small mut">{d}</span></p>)}</div>
        <div className="card"><h2>Data exports</h2>{data.map(([t, h, d]) => <p key={h}><a href={h}><b>{t}</b></a><br /><span className="small mut">{d}</span></p>)}
          <p className="small mut">Exports carry the system&apos;s data; handle them at its sensitivity. Every export is recorded in the history.</p></div>
      </div>
      <div className="card">
        <h2>eMASS import workbooks</h2>
        <p className="small">To send POA&amp;M items and test results straight to eMASS instead, use the <a href={`/systems/${sys.id}/emass`}>eMASS tab</a>.</p>
        <p className="small mut">Excel workbooks laid out for eMASS bulk import. Each includes a Notes sheet; the POA&amp;M workbook also has a Checks sheet listing rows eMASS would reject. Templates vary by DoD Component and eMASS release, so compare with your instance&apos;s template before the first import.</p>
        <div className="grid g2">
          <form method="get" action={`${api}/emass/poam.xlsx`}>
            <h3>POA&amp;M</h3>
            <label className="f">Template layout<select name="branch" defaultValue="navy">{Object.entries(BRANCHES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <button className="pri">Download POA&amp;M workbook</button>
            <p className="small mut" style={{ marginTop: 6 }}>Every POA&amp;M item, one row per milestone, with eMASS status, severity and risk values.</p>
          </form>
          <form method="get" action={`${api}/emass/test-results.xlsx`}>
            <h3>Control test results</h3>
            <label className="f">Results from<select name="assessment" defaultValue=""><option value="">Latest assessment of each control</option>{assessments.map((a) => <option key={a.id} value={a.id}>#{a.id} {a.name} ({a.status})</option>)}</select></label>
            <button className="pri">Download test results workbook</button>
            <p className="small mut" style={{ marginTop: 6 }}>One row per CCI with Compliant, Non-Compliant or Not Applicable, date tested and tester.</p>
          </form>
        </div>
      </div>
    </>
  );
}
