import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { myQueue } from "@/lib/systems";
import { WORKFLOWS, roleName } from "@/lib/rmf";
import { Chip, fmtDate } from "@/components/ui";

export default async function Approvals() {
  const u = await requireUser();
  const q = myQueue(u.id, !!u.is_admin);
  return (
    <>
      <div className="head"><div><h1>Approvals</h1><div className="sub">Reviews waiting on a role you hold</div></div></div>
      <div className="card tight">
        <table>
          <thead><tr><th>Review</th><th>System</th><th>Your stage</th><th>Submitted</th><th></th></tr></thead>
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
        {!q.length && <div className="empty">Nothing is waiting on you.</div>}
      </div>
    </>
  );
}
