import { postureTargets, targetableFigures, targetText } from "@/lib/posture-report";
import { postureTargetsAction } from "@/app/actions";
import { Back } from "@/components/ui";

/** Targets for the figures organizations report: administrators set them; posture viewers see them. */
export function PostureTargetsCard({ back, admin }: { back: string; admin: boolean }) {
  const figs = targetableFigures(), t = postureTargets();
  const groups = [...new Set(figs.map((f) => f.group))];
  return (
    <section className="card" id="targets" aria-labelledby="h-tgt">
      <h2 id="h-tgt">Targets</h2>
      <p className="small">What this organization expects of those it oversees. A share&apos;s target is a percentage; other figures are counts. A figure where higher is better takes a minimum, one where lower is better a maximum. Each organization&apos;s latest report is judged against them above, in each report and in the CSV. Only figures the latest reports carry are listed.</p>
      {figs.length === 0 ? <p className="small mut">No reports yet, so no figures to set targets for.</p> : (
        <form action={postureTargetsAction}>
          <Back to={`${back}#targets`} />
          {groups.map((g) => (
            <div key={g} className="tx"><table className="small">
              <thead><tr><th scope="col">{g}</th><th scope="col" style={{ width: 220 }}>Target</th></tr></thead>
              <tbody>{figs.filter((f) => f.group === g).map((f) => (
                <tr key={f.key}><th scope="row" style={{ fontWeight: 400 }}>{f.label}</th>
                  <td>{admin ? <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <span className="mut nowrap">{f.better === "down" ? "at most" : "at least"}</span>
                    <input name={`t_${f.key}`} type="number" min={0} max={f.of !== undefined ? 100 : undefined} step="any" defaultValue={t[f.key] ?? ""} style={{ width: 90 }} aria-label={`Target for ${f.label}`} />
                    <span className="mut">{f.of !== undefined ? "%" : ""}</span>
                    {f.of !== undefined && <input type="hidden" name={`share_${f.key}`} value="1" />}
                  </label> : t[f.key] !== undefined ? targetText(f, t[f.key]) : <span className="mut">none</span>}</td></tr>))}</tbody>
            </table></div>))}
          {admin && <button className="pri" style={{ marginTop: 8 }}>Save targets</button>}
        </form>)}
    </section>
  );
}
