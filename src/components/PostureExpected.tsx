import { expectedPicture, EXPECT_SOON_DAYS } from "@/lib/posture-report";
import { postureExpectedAction } from "@/app/actions";
import { Back, Chip, Hidden } from "@/components/ui";

/** The organizations expected to send posture reports, how often, and whether each one's latest arrived in time. */
export function PostureExpected({ back, admin }: { back: string; admin: boolean }) {
  const { rows, unexpected } = expectedPicture();
  const to = `${back}#expected`;
  return (
    <section className="card" id="expected" aria-labelledby="h-exp">
      <h2 id="h-exp">Expected reports</h2>
      <p className="small">The organizations that should send a posture report, and how often. Each one&apos;s next report is due that many days after the newest received from it, whether sent directly or passed on by another organization; it shows as due soon {EXPECT_SOON_DAYS} days before. An entry without a unit takes the organization&apos;s newest report under any unit. Late and missing reports are listed on the dashboard and in reminder emails for administrators and posture viewers.</p>
      {rows.length > 0 && (
        <div className="tw"><table className="small">
          <thead><tr><th scope="col">Organization</th><th scope="col">Every</th><th scope="col">Latest report</th><th scope="col">Next due</th><th scope="col">State</th>{admin && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.expected.id}>
              <td><b>{r.expected.organization}</b>{r.expected.unit && <span className="mut"> · {r.expected.unit}</span>}{r.expected.note && <div className="mut">{r.expected.note}</div>}</td>
              <td className="nowrap">{r.expected.every_days} days</td>
              <td className="nowrap">{r.last ? <a href={`/posture-reports/${r.last.id}`}>{r.last.as_of.slice(0, 10)}</a> : <span className="mut">none</span>}</td>
              <td className="nowrap">{r.due ?? "—"}</td>
              <td><Chip v={r.state} tone={r.tone} /></td>
              {admin && <td><form action={postureExpectedAction} style={{ display: "inline" }}>
                <Back to={to} /><Hidden name="op" value="delete" /><Hidden name="id" value={r.expected.id} />
                <button className="sm danger" aria-label={`Stop expecting reports from ${r.expected.organization}${r.expected.unit ? ` (${r.expected.unit})` : ""}`}>Remove</button>
              </form></td>}
            </tr>))}</tbody>
        </table></div>)}
      {rows.length === 0 && <p className="small mut">No organizations listed yet{admin ? "; add each one you oversee below" : ""}.</p>}
      {unexpected.length > 0 && <p className="small">Also reporting, though not listed: {unexpected.map((r) => `${r.organization}${r.unit ? ` (${r.unit})` : ""}`).join("; ")}.</p>}
      {admin && <form action={postureExpectedAction} className="row" style={{ alignItems: "flex-end", flexWrap: "wrap", marginTop: 8 }}>
        <Back to={to} />
        <label className="f">Organization<input name="organization" required maxLength={120} placeholder="As named in its reports" /></label>
        <label className="f">Unit (optional)<input name="unit" maxLength={120} /></label>
        <label className="f" style={{ maxWidth: 130 }}>Every (days)<input name="every_days" type="number" min={1} max={400} defaultValue={30} required /></label>
        <label className="f" style={{ flex: 2 }}>Note (optional)<input name="note" maxLength={500} placeholder="e.g. monthly, by the 5th" /></label>
        <button className="sm" style={{ marginBottom: 10 }}>Add</button>
      </form>}
    </section>
  );
}
