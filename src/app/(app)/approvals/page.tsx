import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { myQueue } from "@/lib/systems";
import { closuresWaitingOn } from "@/lib/sod";
import { changesWaitingOn, needsAo } from "@/lib/changes";
import { WORKFLOWS, roleName } from "@/lib/rmf";
import { Chip, fmtDate } from "@/components/ui";
import { UnitFilter } from "@/components/UnitFilter";
import { systemIdsUnder } from "@/lib/orgs";

export const metadata = { title: "Approvals" };

export default async function Approvals({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const unit = Number((await searchParams).unit) || null;
  const u = await requireUser();
  const under = unit ? systemIdsUnder(unit) : null;
  const inUnit = (x: { system_id: number }) => !under || under.has(x.system_id);
  const q = myQueue(u.id, !!u.is_admin).filter(inUnit);
  const closures = closuresWaitingOn(u).filter(inUnit);
  const changes = changesWaitingOn(u).filter(inUnit);
  return (
    <>
      <div className="head"><div><h1>Approvals</h1><div className="sub">Reviews waiting on a role you hold</div></div><UnitFilter unit={unit} /></div>
      <div className="card tight">
        <table>
          <thead><tr><th>Review</th><th>System</th><th>Your stage</th><th>Submitted</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{q.map((w) => {
            const def = WORKFLOWS[w.kind];
            return (
              <tr key={w.id}>
                <td><b>{def.name}</b> <span className="small mut">({def.task})</span></td>
                <td><Link href={`/systems/${w.system_id}`}>{w.system_name}</Link></td>
                <td><Chip v={roleName(def.stages[w.stage])} tone="info" /> <span className="small mut">stage {w.stage + 1} of {def.stages.length}</span></td>
                <td className="small">{fmtDate(w.submitted_at)}</td>
                <td><Link className="btn sm pri" href={`/systems/${w.system_id}/approvals#w${w.id}`}>Review</Link></td>
              </tr>
            );
          })}</tbody>
        </table>
        {!q.length && <div className="empty">No reviews are waiting on you.</div>}
      </div>
      <div className="card tight">
        <h2 style={{ padding: "10px 12px 0" }}>POA&amp;M closures to validate (AC-5)</h2>
        <table>
          <thead><tr><th>Item</th><th>System</th><th>Requested by</th><th>Requested</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{closures.map((c) => (
            <tr key={c.id}>
              <td><b>#{c.poam_id}</b> {c.weakness} <Chip v={c.severity} /></td>
              <td><Link href={`/systems/${c.system_id}`}>{c.system_name}</Link></td>
              <td>{c.requester}</td>
              <td className="small">{fmtDate(c.requested_at)}</td>
              <td><Link className="btn sm pri" href={`/systems/${c.system_id}/poam/${c.poam_id}`}>Validate</Link></td>
            </tr>
          ))}</tbody>
        </table>
        {!closures.length && <div className="empty">No closures are waiting on you.</div>}
      </div>
      <div className="card tight">
        <h2 style={{ padding: "10px 12px 0" }}>Changes to decide (CM-3)</h2>
        <table>
          <thead><tr><th>Change</th><th>System</th><th>Impact</th><th>Requested by</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{changes.map((c) => (
            <tr key={c.id}>
              <td><b>#{c.id}</b> {c.title}{!!c.emergency && <> <Chip v={c.status === "Implemented" ? "Emergency: approve after the fact" : "Emergency"} tone="warn" /></>}</td>
              <td><Link href={`/systems/${c.system_id}`}>{c.system_name}</Link></td>
              <td><Chip v={c.security_impact} />{needsAo(c) && <div className="small mut">AO decision</div>}</td>
              <td>{c.requester}</td>
              <td><Link className="btn sm pri" href={`/systems/${c.system_id}/monitor?change=${c.id}#change`} aria-label={`Decide change ${c.id}: ${c.title}`}>Decide</Link></td>
            </tr>
          ))}</tbody>
        </table>
        {!changes.length && <div className="empty">No changes are waiting on you.</div>}
      </div>
    </>
  );
}
