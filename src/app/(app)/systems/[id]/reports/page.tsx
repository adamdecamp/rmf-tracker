import Link from "next/link";
import { loadSystem } from "@/lib/page";

export default async function Reports({ params }: { params: Promise<{ id: string }> }) {
  const { sys } = await loadSystem(params);
  const b = `/systems/${sys.id}/reports`, api = `/api/systems/${sys.id}`;
  const items: [string, string, string][] = [
    ["System Security & Privacy Plan", `${b}/ssp`, "Printable SSP: description, categorization, roles, control implementations and parameters."],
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
    ["Zero Trust activity roll-up (CSV)", `${api}/export/zt.csv`, "152 ZT activities with status, counts and coverage."],
  ];
  return (
    <div className="grid g2">
      <div className="card"><h2>Reports (print to PDF)</h2>{items.map(([t, h, d]) => <p key={h}><Link href={h}><b>{t}</b></Link><br /><span className="small mut">{d}</span></p>)}</div>
      <div className="card"><h2>Data exports</h2>{data.map(([t, h, d]) => <p key={h}><a href={h}><b>{t}</b></a><br /><span className="small mut">{d}</span></p>)}
        <p className="small mut">Exports carry the system's data; handle them at its sensitivity. Every export is recorded in the history.</p></div>
    </div>
  );
}
