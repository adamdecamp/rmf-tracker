import { postureRemarks, upstreamTargets, checkTarget, STATEMENT_MAX, REMARK_MAX } from "@/lib/posture-report";
import type { PostureMetric } from "@/lib/posture-report";
import { postureRemarksAction } from "@/app/actions";
import { Back, Chip, Hidden, KeyedSelect } from "@/components/ui";

/**
 * The statement and remarks on figures that go with this organization's posture report, so the organization above reads
 * the explanation beside the figure (for example why a target is missed, and the plan). Remarks on figures a report
 * doesn't carry (a module off, or a selection without them) are kept but not sent.
 */
export function PostureRemarksCard({ back, admin, groups }: { back: string; admin: boolean; groups: { title: string; metrics: PostureMetric[] }[] }) {
  const r = postureRemarks(), keys = Object.keys(r.figures);
  if (!admin && !r.statement && !keys.length) return null;
  const all = groups.flatMap((g) => g.metrics), byKey = new Map(all.map((m) => [m.key, m]));
  const upT = upstreamTargets()?.targets ?? {};
  const unexplained = all.map((m) => checkTarget(m, upT)).filter((c) => c && !c.met && !r.figures[c.key]);
  return (
    <section className="card noprint" id="remarks" aria-labelledby="h-rem">
      <h2 id="h-rem">Remarks sent with the posture report</h2>
      <p className="small" style={{ marginTop: 0 }}>Your own words for the organization above: a statement on the report as a whole, and a remark on any figure, such as why a target is missed and the plan to meet it. They go in the posture report file and show beside the figure there.</p>
      {unexplained.length > 0 && <div className="note small"><b>Missed targets with no remark:</b> {unexplained.map((c) => `${c!.label} (${c!.actual}${c!.share ? "%" : ""}, target ${c!.text})`).join("; ")}.</div>}
      {admin ? (
        <form action={postureRemarksAction}>
          <Back to={`${back}#remarks`} /><Hidden name="op" value="statement" />
          <label className="f">Statement (optional)<textarea name="statement" rows={3} maxLength={STATEMENT_MAX} defaultValue={r.statement} placeholder="For example: figures exclude the two systems in decommissioning; the CAT I backlog is funded for Q2." /></label>
          <button className="sm">Save statement</button>
        </form>
      ) : r.statement && <p style={{ whiteSpace: "pre-wrap" }}><b>Statement:</b> {r.statement}</p>}
      {keys.length > 0 && (
        <div className="tx" style={{ marginTop: 10 }}><table className="small">
          <thead><tr><th scope="col">Figure</th><th scope="col">Remark</th>{Object.keys(upT).length > 0 && <th scope="col">Target</th>}{admin && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
          <tbody>{keys.map((k) => {
            const m = byKey.get(k), c = m ? checkTarget(m, upT) : null, label = m?.label ?? k;
            return (
              <tr key={k}>
                <td>{label}{!m && <div className="mut">not in these figures, so not sent</div>}</td>
                <td style={{ whiteSpace: "pre-wrap" }}>{r.figures[k]}</td>
                {Object.keys(upT).length > 0 && <td>{c ? <Chip v={c.met ? "Met" : "Missed"} tone={c.met ? "ok" : "bad"} /> : ""}</td>}
                {admin && <td>
                  <details><summary className="small">Change</summary>
                    <form action={postureRemarksAction}>
                      <Back to={`${back}#remarks`} /><Hidden name="op" value="remark" /><Hidden name="key" value={k} />
                      <label className="f">Remark on {label}<textarea name="remark" rows={2} maxLength={REMARK_MAX} defaultValue={r.figures[k]} /></label>
                      <button className="sm">Save</button>
                    </form>
                  </details>
                  <form action={postureRemarksAction}><Back to={`${back}#remarks`} /><Hidden name="op" value="remark" /><Hidden name="key" value={k} /><Hidden name="remark" value="" />
                    <button className="sm danger" aria-label={`Remove the remark on ${label}`}>Remove</button></form>
                </td>}
              </tr>);
          })}</tbody>
        </table></div>)}
      {admin && (
        <form action={postureRemarksAction} style={{ marginTop: 10 }}>
          <Back to={`${back}#remarks`} /><Hidden name="op" value="remark" />
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
            <label className="f" style={{ flex: "1 1 220px" }}>Figure
              <KeyedSelect name="key" required defaultValue={unexplained[0]?.key ?? ""}>
                <option value="" disabled>Choose a figure</option>
                {groups.map((g) => <optgroup key={g.title} label={g.title}>{g.metrics.map((m) => <option key={m.key} value={m.key}>{m.label}{r.figures[m.key] ? " (has a remark)" : ""}</option>)}</optgroup>)}
              </KeyedSelect></label>
            <label className="f" style={{ flex: "3 1 320px" }}>Remark<textarea name="remark" rows={2} required maxLength={REMARK_MAX} placeholder="For example: 3 CAT I items wait on the vendor patch due 2027-01-15; mitigated by network isolation." /></label>
            <button className="sm" style={{ marginBottom: 10 }}>Add remark</button>
          </div>
          <p className="small mut" style={{ margin: 0 }}>A remark on a figure that already has one replaces it.</p>
        </form>)}
    </section>
  );
}
