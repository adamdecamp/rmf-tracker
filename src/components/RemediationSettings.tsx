import { remediationTimelines, timelineReferences } from "@/lib/remediation";
import { POAM_SEVERITIES, FINDING_SEVERITIES, DEFAULT_TIMELINES, MAX_DAYS } from "@/lib/remediation-core";
import { remediationTimelinesAction } from "@/app/actions";
import { Back } from "@/components/ui";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Days to remediate a weakness of each severity (RA-5 d, SI-2), with the agency baselines' own values for reference. */
export function RemediationSettings({ back }: { back: string }) {
  const t = remediationTimelines(), refs = timelineReferences();
  const field = (name: string, label: string, v: number, def: number) => (
    <td key={name}><input type="number" name={name} min={1} max={MAX_DAYS} step={1} defaultValue={v} required aria-label={`${label} (days)`} style={{ width: 90 }} />{v !== def && <div className="small mut">Default {def}</div>}</td>
  );
  return (
    <form action={remediationTimelinesAction} className="card" id="remediation">
      <Back to={`${back}#remediation`} />
      <h2>Remediation timelines (RA-5 d, SI-2)</h2>
      <p className="small mut" style={{ marginTop: 0 }}>Days a weakness of each severity has to be remediated. The POA&amp;M row sets the scheduled completion of POA&amp;M items RAMP generates (from an assessment&apos;s findings, STIG checklists, interconnection and cryptography checks) and the remediation windows of ACAS/Nessus scan findings, with CAT I as High, CAT II as Moderate and CAT III as Low. The finding row sets the due date of new vulnerability and configuration findings from security tools. An earlier IAVM or CISA KEV date still wins. Dates already set on POA&amp;M items and findings stay as they are.</p>
      <div className="tw"><table className="small">
        <thead><tr><th scope="col">POA&amp;M severity</th>{POAM_SEVERITIES.map((s) => <th key={s} scope="col">{s}</th>)}</tr></thead>
        <tbody><tr><th scope="row">Days</th>{POAM_SEVERITIES.map((s) => field(`poam:${s}`, `POA&M ${s}`, t.poam[s], DEFAULT_TIMELINES.poam[s]))}</tr></tbody>
      </table></div>
      <div className="tw"><table className="small">
        <thead><tr><th scope="col">Finding severity</th>{FINDING_SEVERITIES.map((s) => <th key={s} scope="col">{cap(s)}</th>)}</tr></thead>
        <tbody><tr><th scope="row">Days</th>{FINDING_SEVERITIES.map((s) => field(`findings:${s}`, `Finding ${s}`, t.findings[s], DEFAULT_TIMELINES.findings[s]))}</tr></tbody>
      </table></div>
      {refs.length > 0 && <div className="small" style={{ marginTop: 8 }}>
        <b>For reference</b>, as the bundled agency baselines word them; your agency or Component may set others:
        {refs.map((r) => <div key={r.source} style={{ marginTop: 4 }}><span className="mut">{r.source}:</span><div className="mono" style={{ whiteSpace: "pre-wrap" }}>{r.lines.join("\n")}</div></div>)}
      </div>}
      <button className="pri sm" style={{ marginTop: 8 }}>Save</button>
    </form>
  );
}
