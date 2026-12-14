import Link from "next/link";
import type { portfolio } from "@/lib/portfolio";
import { STEPS } from "@/lib/rmf";
import { Bar, Chip, fmtDate } from "./ui";

/** The systems a person can see, one row each with its RMF step, authorization and progress: on the dashboard and the Systems page. */
export function SystemsTable({ rows, isAdmin, zt }: { rows: ReturnType<typeof portfolio>; isAdmin: boolean; zt: boolean }) {
  return (
    <>
          {rows.length === 0 ? <div className="empty">{isAdmin ? <>No systems yet. <Link href="/systems/new">Register the first system</Link> to start the RMF.</> : <>You don&apos;t hold a role on any system yet. <Link href="/access">Request access</Link>.</>}</div> : (
            <div className="tw"><table>
              <thead><tr><th scope="col">System</th><th scope="col">RMF step</th><th scope="col">Impact</th><th scope="col">Authorization</th><th scope="col">Expires</th><th scope="col">Implemented</th><th scope="col">Assessed</th><th scope="col" className="num">Open POA&amp;M</th>{zt && <th scope="col" className="num">ZT Target</th>}<th scope="col" className="num">A.U.D.I.T.</th><th scope="col">Frameworks</th></tr></thead>
              <tbody>{rows.map(({ s, st, impact, atoDays, ztTarget, auditPct, auditAge, fws }) => (
                <tr key={s.id}>
                  <td><Link href={`/systems/${s.id}`}><b>{s.name}</b></Link>{s.acronym && <span className="mut"> ({s.acronym})</span>}{!!s.is_ccp && <> <Chip v="CCP" tone="info" /></>}</td>
                  <td>{s.disposed_at ? <Chip v="Disposed" /> : STEPS.find((x) => x.id === s.current_step)?.name}</td>
                  <td><Chip v={impact ?? "Not categorized"} tone="" /></td>
                  <td><Chip v={atoDays != null && atoDays < 0 ? "Expired" : s.ato_status} /></td>
                  <td className="nowrap">{fmtDate(s.ato_expiration)}{atoDays != null && atoDays >= 0 && atoDays <= 90 && <span className="chip warn" style={{ marginLeft: 6 }}>{atoDays}d</span>}</td>
                  <td style={{ minWidth: 110 }}>{st.total ? <>{st.implPct}%<Bar parts={[{ v: st.implPct, cls: "ok" }, { v: 100 - st.implPct }]} /></> : <span className="mut">No baseline</span>}</td>
                  <td style={{ minWidth: 110 }}>{st.total ? <>{st.assessPct}%<Bar parts={[{ v: st.satisfied, cls: "ok" }, { v: st.ots, cls: "bad" }, { v: st.notAssessed }]} /></> : "—"}</td>
                  <td className="num">{st.poamOpen}{st.poamLate > 0 && <span className="chip bad" style={{ marginLeft: 6 }}>{st.poamLate} late</span>}</td>
                  {zt && <td className="num">{ztTarget == null ? "—" : `${ztTarget}%`}</td>}
                  <td className="num">{auditPct == null ? "—" : <span title={`Oldest snapshot ${auditAge} days old`}>{auditPct}%{auditAge != null && auditAge > 30 && <span className="chip warn" style={{ marginLeft: 6 }}>stale</span>}</span>}</td>
                  <td>{fws.length ? fws.map((x) => <span key={x.target} title={`${x.t.label}: ${x.standing.detail}`}><Chip v={`${x.t.short}: ${x.standing.state}`} tone={x.standing.tone} />{" "}</span>) : <span className="mut small">RMF only</span>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
    </>
  );
}
