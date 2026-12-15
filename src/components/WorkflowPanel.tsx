import Link from "next/link";
import { submitWorkflow, decideWorkflow, cancelWorkflow } from "@/app/actions";
import { WORKFLOWS, roleName } from "@/lib/rmf";
import { lastWorkflow, workflowEvents, stageRole, roleHeldByOthers } from "@/lib/systems";
import { hasRole, type User } from "@/lib/auth";
import { reviewProblem } from "@/lib/sod";
import { Back, Chip, Hidden } from "./ui";

export async function WorkflowPanel({ u, systemId, kind, back, refId, note }: { u: User; systemId: number; kind: string; back: string; refId?: number; note?: string | undefined }) {
  const def = WORKFLOWS[kind];
  const w = lastWorkflow(systemId, kind);
  const open = w?.status === "In Review" ? w : undefined;
  const role = open ? stageRole(open) : undefined;
  const canAct = !!role && hasRole(u, systemId, [role]) && !(kind === "authorization" && role === "AO");
  // Separation of duties: the person who submitted it, or approved an earlier stage, sees why they can't act instead of buttons that would refuse.
  const sod = canAct && open ? reviewProblem(u.id, open.id) : null;
  const canSubmit = !open && hasRole(u, systemId, def.submitRoles);
  const nobody = !!open && !!role && !(await roleHeldByOthers(systemId, role, open.submitted_by));
  const events = w ? workflowEvents(w.id) : [];
  return (
    <div className="card" id={w ? `w${w.id}` : undefined}>
      <h2>{def.name} review <span className="mut small" style={{ fontWeight: 400 }}>({def.task})</span></h2>
      <p className="small mut">Route: {def.stages.map((s, i) => <span key={s}>{i ? " → " : ""}<b style={{ color: open && open.stage === i ? "var(--pri)" : undefined }}>{s}</b></span>)}</p>
      {w ? <p>Status: <Chip v={w.status} />{open && role && <> — waiting on <b>{roleName(role)}</b></>}</p> : <p className="mut">Not yet submitted.</p>}
      {events.length > 0 && (
        <table className="small" style={{ marginBottom: 10 }}><thead className="sr-only"><tr><th scope="col">When</th><th scope="col">Event</th></tr></thead><tbody>{events.map((e, i) => (
          <tr key={i}><td className="nowrap mut">{e.at.slice(0, 16)}</td><td><b>{e.action}</b>{e.role ? ` (${e.role})` : ""} by {e.display_name}{e.comment && <div className="mut">“{e.comment}”</div>}</td></tr>
        ))}</tbody></table>
      )}
      {note && <div className="note">{note}</div>}
      {canSubmit && (
        <form action={submitWorkflow}>
          <Back to={back} /><Hidden name="system_id" value={systemId} /><Hidden name="kind" value={kind} />{refId && <Hidden name="ref_id" value={refId} />}
          <label className="f">Comment for reviewers<textarea name="comment" style={{ minHeight: 50 }} /></label>
          <button className="pri">{w ? "Resubmit" : "Submit"} for review</button>
        </form>
      )}
      {nobody && <div className="note">No one {open.submitted_by ? "other than the submitter " : ""}holds the {roleName(role)} role on this system, so this review waits until someone does. Assign one on the <Link href={`/systems/${systemId}/prepare`}>Prepare step</Link>.</div>}
      {sod && <p className="small mut">{sod}</p>}
      {canAct && open && !sod && (
        <form action={decideWorkflow}>
          <Back to={back} /><Hidden name="workflow_id" value={open.id} />
          <label className="f">Review comment<textarea name="comment" style={{ minHeight: 50 }} /></label>
          <div className="actions"><button className="pri" name="decision" value="approve">Approve as {role}</button><button name="decision" value="return" className="danger">Return for changes</button></div>
        </form>
      )}
      {open && (open.submitted_by === u.id || hasRole(u, systemId, ["ISSM", "SO"])) && (
        <form action={cancelWorkflow} style={{ marginTop: 8 }}><Back to={back} /><Hidden name="workflow_id" value={open.id} /><button className="sm">Withdraw submission</button></form>
      )}
    </div>
  );
}
