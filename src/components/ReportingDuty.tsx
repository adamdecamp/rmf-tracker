import { dutyPicture } from "@/lib/posture-report";
import { postureDutyAction } from "@/app/actions";
import { Back, Chip, Hidden } from "@/components/ui";

/**
 * When this organization's next posture report to the organization above is due, from the schedule that organization
 * asked for and the last report produced for it (downloaded here, or pulled through the API).
 */
export function ReportingDuty({ back, admin }: { back: string; admin: boolean }) {
  const d = dutyPicture();
  if (!d && !admin) return null;
  const to = d?.duty.to || "the organization above";
  return (
    <section className="card noprint" id="duty" aria-labelledby="h-duty">
      <h2 id="h-duty">Reporting schedule</h2>
      {d ? <>
        <p style={{ marginTop: 0 }}>A posture report to <b>{to}</b> every {d.duty.every_days} days. <Chip v={d.state === "Never sent" ? "None produced yet" : d.state === "On time" ? `Next due ${d.due}` : `${d.state}: due ${d.due}`} tone={d.tone} /></p>
        <p className="small">{d.last ? <>Last produced {d.last.at.slice(0, 16)} UTC, {d.last.how}{d.last.by ? ` (${d.last.by})` : ""}.</> : "No posture report has been downloaded or pulled yet."} Downloading the report above, or their RAMP pulling it, counts as producing it.{d.duty.note && <> <b>Note:</b> {d.duty.note}</>}</p>
      </> : <p className="small" style={{ marginTop: 0 }}>If the organization above expects your posture report on a schedule, set it here: the dashboard and reminders then say when the next one is due.</p>}
      {admin && <details open={!d}>
        <summary className="small">{d ? "Change the schedule" : "Set the schedule"}</summary>
        <form action={postureDutyAction} style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
          <Back to={`${back}#duty`} /><Hidden name="op" value="save" />
          <label className="f" style={{ flex: "2 1 220px" }}>Organization above<input name="to" maxLength={120} defaultValue={d?.duty.to} placeholder="For example: Program Executive Office" /></label>
          <label className="f" style={{ flex: "0 1 120px" }}>Every (days)<input name="every_days" type="number" min={1} max={400} required defaultValue={d?.duty.every_days ?? 30} /></label>
          <label className="f" style={{ flex: "3 1 260px" }}>Note<input name="note" maxLength={500} defaultValue={d?.duty.note} placeholder="For example: by the 5th of each month, unit and FISMA selection" /></label>
          <button className="sm" style={{ marginBottom: 10 }}>Save</button>
        </form>
        {d && <form action={postureDutyAction}><Back to={`${back}#duty`} /><Hidden name="op" value="clear" /><button className="sm danger">Stop tracking the schedule</button></form>}
      </details>}
    </section>
  );
}
