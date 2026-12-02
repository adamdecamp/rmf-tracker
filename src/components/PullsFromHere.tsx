import { pullsFromHere, PULL_LATE_HOURS } from "@/lib/posture-report";
import { Chip } from "@/components/ui";

/**
 * The accounts the organizations below use to pull targets and passed-on directives from this RAMP (connected networks),
 * from the audit log: when each last read them, and which have stopped. Shown to administrators once anyone has pulled.
 */
export function PullsFromHere() {
  const ps = pullsFromHere();
  if (!ps.length) return null;
  const when = (x: string | null) => (x ? `${x.slice(0, 16)} UTC` : "never");
  return (
    <section className="card tight" id="pulls" aria-labelledby="h-pulls">
      <h2 id="h-pulls" style={{ padding: "10px 12px 0" }}>Pulled from here by the organizations below</h2>
      <p className="small mut" style={{ padding: "0 12px", marginTop: 0 }}>Each read token you issued to an organization below, by its account, and when its RAMP last pulled the targets and the passed-on directives. Their pull runs daily, so one with nothing for {PULL_LATE_HOURS} hours has stopped: its token may have expired or been revoked, or their connection is down. From the audit log, as far back as it is kept.</p>
      <div className="tw"><table className="small">
        <thead><tr><th scope="col">Account</th><th scope="col">Targets read</th><th scope="col">Directives read</th><th scope="col" className="num">Reads</th><th scope="col">State</th></tr></thead>
        <tbody>{ps.map((p) => (
          <tr key={`${p.user_id ?? p.name}`}>
            <td>{p.name}{!p.active && <div className="mut">Account disabled</div>}</td>
            <td className="nowrap">{when(p.targets)}</td>
            <td className="nowrap">{when(p.directives)}</td>
            <td className="num">{p.reads}</td>
            <td>{p.late ? <Chip v={`No pull in ${PULL_LATE_HOURS} h`} tone="bad" /> : <Chip v="Pulling" tone="ok" />}</td>
          </tr>))}</tbody>
      </table></div>
    </section>
  );
}
