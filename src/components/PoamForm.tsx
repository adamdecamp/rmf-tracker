import { SEVERITIES, POAM_STATUSES } from "@/lib/rmf";
import { bareId } from "@/lib/rev";
import { savePoam } from "@/app/actions";
import { Back, Hidden, Select } from "./ui";
import { MAX_ACCEPT_DAYS } from "@/lib/poam-accept-core";

export type PoamRow = { id: number; control_id: string | null; weakness: string; description: string; source: string; severity: string; likelihood: string | null; impact: string | null; status: string; poc: string; resources: string; scheduled_completion: string | null; remediation_plan: string; risk_acceptance: string; acceptance_expires?: string | null; accepted_by?: number | null; accepted_at?: string | null; completed_at: string | null; created_at: string; milestones: number; ms_done: number };

const SOURCES = ["Security Control Assessment", "Continuous Monitoring", "Vulnerability Scan", "ACAS / Nessus", "STIG / SCAP", "Security tool integration", "Penetration Test", "Zero Trust Gap Analysis", "A.U.D.I.T. Personnel Evidence", "Self-Identified", "Audit / Inspection", "Incident Response", "Contingency Plan Test", "Recurring review", "Supply Chain / SBOM", "Risk Assessment", "Security directive"];
/** The standard sources plus the item's own (e.g. "eMASS export"), so saving never silently changes where an item came from. */
const sourceOptions = (cur?: string | null) => (cur && !SOURCES.includes(cur) ? [cur, ...SOURCES] : SOURCES);

export function PoamForm({ sysId, p, back, control, canAccept, validation }: { sysId: number; p?: Partial<PoamRow>; back: string; control?: string | undefined; canAccept: boolean; validation?: string | undefined }) {
  return (
    <form action={savePoam}>
      <Back to={back} /><Hidden name="system_id" value={sysId} />{p?.id && <Hidden name="poam_id" value={p.id} />}{p?.id && <Hidden name="seen_at" value={(p as { updated_at?: string | null }).updated_at ?? ""} />}
      <div className="row">
        <label className="f" style={{ flex: 3 }}>Weakness<input name="weakness" required defaultValue={p?.weakness} /></label>
        <label className="f">Control<input name="control_id" defaultValue={p?.control_id ? bareId(p.control_id).toUpperCase().replace(/\.(\d+)/, "($1)") : control ?? ""} placeholder="AC-2(7)" /></label>
      </div>
      <label className="f">Description<textarea name="description" defaultValue={p?.description} /></label>
      <div className="row">
        <label className="f">Source<Select name="source" required value={p?.source ?? "Self-Identified"} options={sourceOptions(p?.source)} /></label>
        <label className="f">Severity<Select name="severity" required value={p?.severity ?? "Moderate"} options={SEVERITIES} /></label>
        <label className="f">Likelihood<Select name="likelihood" value={p?.likelihood} options={SEVERITIES} /></label>
        <label className="f">Impact<Select name="impact" value={p?.impact} options={SEVERITIES} /></label>
      </div>
      <div className="row">
        <label className="f">Status<Select name="status" required value={p?.status ?? "Open"} options={canAccept ? POAM_STATUSES : POAM_STATUSES.filter((s) => s !== "Risk Accepted" || p?.status === "Risk Accepted")} /></label>
        <label className="f">Point of contact<input name="poc" defaultValue={p?.poc} /></label>
        <label className="f">Resources required<input name="resources" defaultValue={p?.resources} /></label>
        <label className="f">Scheduled completion<input type="date" name="scheduled_completion" defaultValue={p?.scheduled_completion ?? ""} />{!p && <span className="small mut">Blank: the remediation timeline for its severity</span>}</label>
      </div>
      <label className="f">Remediation plan<textarea name="remediation_plan" defaultValue={p?.remediation_plan} /></label>
      {validation && <label className="f">Closure justification (needed to close: {validation})<textarea name="closure_justification" placeholder="What was fixed, how it was verified, and the evidence (for example the rescan date or an uploaded artifact)" style={{ minHeight: 50 }} /></label>}
      {canAccept && <div className="row">
        <label className="f" style={{ flex: 3 }}>Risk acceptance rationale (AO)<textarea name="risk_acceptance" defaultValue={p?.risk_acceptance} style={{ minHeight: 50 }} /></label>
        <label className="f">Acceptance expires<input type="date" name="acceptance_expires" defaultValue={p?.acceptance_expires ?? ""} /><span className="small mut">Needed to accept; at most {MAX_ACCEPT_DAYS} days out</span></label>
      </div>}
      <button className="pri">{p?.id ? "Save item" : "Create POA&M item"}</button>
    </form>
  );
}

