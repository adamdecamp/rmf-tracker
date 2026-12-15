import { readinessGateOn } from "@/lib/readiness";
import { readinessGateAction } from "@/app/actions";
import { Back } from "@/components/ui";

/** Whether the authorization package can be submitted while required readiness checks fail. */
export function ReadinessSettings({ back }: { back: string }) {
  return (
    <form action={readinessGateAction} className="card" id="readiness-gate">
      <Back to={`${back}#readiness-gate`} />
      <h2>Authorization package readiness</h2>
      <p className="small mut" style={{ marginTop: 0 }}>Each system&apos;s Authorize step lists what its package still lacks: registration, approved categorization, SSP and assessment plan, implementation statements, a complete assessment, POA&amp;M coverage and dates, risk assessment, ConMon strategy and privacy analysis, with recommended items such as scans, STIGs and agreements.</p>
      <label className="chk"><input type="checkbox" name="readiness_gate" defaultChecked={readinessGateOn()} /> Don&apos;t allow a package to be submitted for review while a required check fails <span className="mut">(on for new installations)</span></label>
      <button className="pri sm">Save</button>
    </form>
  );
}
