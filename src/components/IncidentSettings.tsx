import { reportHours, CATEGORIES, PII_REPORT_HOURS } from "@/lib/incidents";
import { saveIncidentHours } from "@/app/actions";
import { Back } from "@/components/ui";

export function IncidentSettings({ back }: { back: string }) {
  const h = reportHours();
  return (
    <div className="card" id="incidents">
      <h2>Incident reporting deadlines (IR-6)</h2>
      <p className="small">Hours from detection to the initial external report, per DoD category (CJCSM 6510.01B). The defaults are 1 hour for incident categories, in line with the federal 1-hour report to CISA, and 24 hours for reportable events. They are only defaults: set them to your CSSP&apos;s or component&apos;s requirements. Enter 0 where no external report is required. Possible PII breaches are always due within {PII_REPORT_HOURS} hour.</p>
      <form action={saveIncidentHours}>
        <Back to={back} />
        <div className="grid g3" style={{ gap: 8 }}>
          {CATEGORIES.map((c) => <label key={c.cat} className="f">CAT {c.cat} — {c.name}<input type="number" name={`h_${c.cat}`} min={0} max={720} step="0.25" defaultValue={h[c.cat]} /></label>)}
        </div>
        <button className="sm">Save deadlines</button>
      </form>
    </div>
  );
}
