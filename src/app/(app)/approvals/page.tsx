import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { myQueue } from "@/lib/systems";
import { closuresWaitingOn } from "@/lib/sod";
import { changesWaitingOn, needsAo } from "@/lib/changes";
import { WORKFLOWS, roleName } from "@/lib/rmf";
import { Back, Chip, Hidden, fmtDate } from "@/components/ui";
import { UnitFilter } from "@/components/UnitFilter";
import { systemIdsUnder } from "@/lib/orgs";
import { evidenceWaitingOn, overdue as overdueEvidence } from "@/lib/evidence";
import { mentionsFor, labelFor } from "@/lib/comments";
import { commentAction } from "@/app/actions";
import { accessWaitingOn, roleConflicts } from "@/lib/access";
import { systemRoles } from "@/lib/auth";
import { accessAction } from "@/app/actions";
import { libraryWaitingOn } from "@/lib/lib-evidence";
import { assessmentsToReview } from "@/lib/profile-assess";

export const metadata = { title: "Approvals" };

export default async function Approvals({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const unit = Number((await searchParams).unit) || null;
  const u = await requireUser();
  const under = unit ? systemIdsUnder(unit) : null;
  const inUnit = (x: { system_id: number }) => !under || under.has(x.system_id);
  const q = myQueue(u.id, !!u.is_admin).filter(inUnit);
  const closures = closuresWaitingOn(u).filter(inUnit);
  const changes = changesWaitingOn(u).filter(inUnit);
  const evw = evidenceWaitingOn(u);
  const ev = [...evw.toAnswer.map((r) => ({ r, what: "Respond" })), ...evw.toReview.map((r) => ({ r, what: "Review" }))].filter((x) => inUnit(x.r));
  const today = new Date().toISOString().slice(0, 10);
  const mentions = mentionsFor(u).filter(inUnit);
  const aw = accessWaitingOn(u);
  const access = [...aw.asSupervisor.map((r) => ({ r, as: "Supervisor" })), ...aw.asApprover.map((r) => ({ r, as: "System approver" }))].filter((x) => inUnit(x.r));
  const lib = libraryWaitingOn(u), toReview = assessmentsToReview(u);
  const libCount = u.is_admin ? lib.mappings.length + lib.evidence.length : 0;
  const nothing = !access.length && !mentions.length && !q.length && !closures.length && !changes.length && !ev.length && !toReview.length && !libCount;
  return (
    <>
      <div className="head"><div><h1>Approvals</h1><div className="sub">Reviews waiting on a role you hold</div></div><UnitFilter unit={unit} /></div>
      {nothing && (
        <div className="card">
          <h2>Nothing is waiting on you</h2>
          <p className="small mut" style={{ margin: 0 }}>Items show up here when one of your roles has the next step: workflow reviews, POA&amp;M closures to validate, changes to decide, evidence requests, access requests and mentions{unit ? " in the selected unit" : ""}.</p>
        </div>
      )}
      {access.length > 0 && (
        <div className="card tight">
          <h2 style={{ padding: "10px 12px 0" }}>Access requests (AC-2)</h2>
          <table>
            <thead><tr><th scope="col">Requester</th><th scope="col">System and role</th><th scope="col">Justification</th><th scope="col">Your step</th><th scope="col"><span className="sr-only">Decision</span></th></tr></thead>
            <tbody>{access.map(({ r, as }) => (
              <tr key={r.id}>
                <td><b>{r.requester}</b><div className="small mut">{r.requester_username} · {fmtDate(r.created_at)}</div></td>
                <td><Link href={`/systems/${r.system_id}`}>{r.system_name}</Link><div><Chip v={r.role} tone="info" /> <span className="small">{roleName(r.role)}</span></div></td>
                <td className="small" style={{ maxWidth: 320 }}>{r.justification}{(() => { const c = roleConflicts(r.role, systemRoles(r.user_id, r.system_id)); return c ? <div style={{ color: "var(--warn)" }}><Chip v="Conflict" tone="warn" /> {c}</div> : null; })()}{r.supervisor_decider && <div className="mut">Supervisor approval: {r.supervisor_decider}{r.supervisor_note ? ` — ${r.supervisor_note}` : ""}</div>}</td>
                <td className="small">{as}</td>
                <td>
                  <form action={accessAction} className="actions" style={{ flexWrap: "nowrap" }}>
                    <Back to="/approvals" /><Hidden name="request_id" value={r.id} />
                    <input name="note" aria-label={`Note on the request from ${r.requester}`} placeholder="Note (required to deny)" style={{ minWidth: 160 }} />
                    <button className="sm pri" name="op" value="approve" aria-label={`Approve ${r.role} on ${r.system_name} for ${r.requester}`}>Approve</button>
                    <button className="sm danger" name="op" value="deny" aria-label={`Deny ${r.role} on ${r.system_name} for ${r.requester}`}>Deny</button>
                  </form>
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {mentions.length > 0 && (
        <div className="card tight">
          <div className="actions" style={{ padding: "10px 12px 0" }}>
            <h2 style={{ margin: 0, flex: 1 }}>Mentions</h2>
            <form action={commentAction}><Back to="/approvals" /><Hidden name="op" value="read-all" /><button className="sm">Mark all read</button></form>
          </div>
          <table>
            <thead><tr><th scope="col">Comment</th><th scope="col">On</th><th scope="col">System</th><th scope="col">When</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{mentions.map((m) => (
              <tr key={m.comment_id}>
                <td className="small"><b>{m.author ?? "Former user"}:</b> {m.body.length > 160 ? m.body.slice(0, 160) + "…" : m.body}</td>
                <td className="small nowrap">{labelFor(m.entity, m.ref)}</td>
                <td><Link href={`/systems/${m.system_id}`}>{m.system_name}</Link></td>
                <td className="small nowrap">{fmtDate(m.created_at)}</td>
                <td><form action={commentAction}><Back to="/approvals" /><Hidden name="op" value="read-mention" /><Hidden name="comment_id" value={m.comment_id} /><button className="sm pri" aria-label={`Open comment from ${m.author ?? "former user"} on ${labelFor(m.entity, m.ref)}`}>Open</button></form></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {q.length > 0 && (
        <div className="card tight">
          <h2 style={{ padding: "10px 12px 0" }}>Workflow reviews</h2>
          <table>
            <thead><tr><th scope="col">Review</th><th scope="col">System</th><th scope="col">Your stage</th><th scope="col">Submitted</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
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
        </div>
      )}
      {closures.length > 0 && (
        <div className="card tight">
          <h2 style={{ padding: "10px 12px 0" }}>POA&amp;M closures to validate (AC-5)</h2>
          <table>
            <thead><tr><th scope="col">Item</th><th scope="col">System</th><th scope="col">Requested by</th><th scope="col">Requested</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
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
        </div>
      )}
      {changes.length > 0 && (
        <div className="card tight">
          <h2 style={{ padding: "10px 12px 0" }}>Changes to decide (CM-3)</h2>
          <table>
            <thead><tr><th scope="col">Change</th><th scope="col">System</th><th scope="col">Impact</th><th scope="col">Requested by</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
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
        </div>
      )}
      {ev.length > 0 && (
        <div className="card tight">
          <h2 style={{ padding: "10px 12px 0" }}>Evidence requests (CA-2)</h2>
          <table>
            <thead><tr><th scope="col">Request</th><th scope="col">System</th><th scope="col">Due</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{ev.map(({ r, what }) => (
              <tr key={`${what}-${r.id}`}>
                <td><b>#{r.id}</b> {r.title}{r.control_label && <span className="small mut"> · {r.control_label}</span>}</td>
                <td><Link href={`/systems/${r.system_id}`}>{r.system_name}</Link></td>
                <td className="small nowrap">{r.due_date ?? "—"}{overdueEvidence(r, today) && <> <Chip v="Overdue" tone="bad" /></>}</td>
                <td><Chip v={r.status} /></td>
                <td><Link className="btn sm pri" href={`/systems/${r.system_id}/evidence?r=${r.id}#request`} aria-label={`${what} to evidence request ${r.id}: ${r.title}`}>{what}</Link></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {toReview.length > 0 && (
        <div className="card tight">
          <h2 style={{ padding: "10px 12px 0" }}>Framework assessments to review (two-person)</h2>
          <table>
            <thead><tr><th scope="col">Assessment</th><th scope="col">Scope</th><th scope="col">Submitted</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{toReview.map((a) => (
              <tr key={a.id}><td>{a.name}<div className="small mut">{a.profile} {a.edition} · {a.type}</div></td><td className="small">{a.system ?? "Organization"}</td>
                <td className="small">{a.submitter ?? "?"} {(a.submitted_at ?? "").slice(0, 10)}</td>
                <td><Link className="btn sm pri" href={`/frameworks/profiles/assessments/${a.id}`} aria-label={`Review the assessment ${a.name}`}>Review</Link></td></tr>))}</tbody>
          </table>
        </div>
      )}
      {libCount > 0 && (
        <div className="card tight">
          <h2 style={{ padding: "10px 12px 0" }}>Control library reviews (two-person)</h2>
          <p className="small mut" style={{ padding: "0 12px" }}>Mappings and evidence someone else proposed. Neither counts until an administrator other than its author accepts it. Your own are waiting on someone else and aren&apos;t listed.</p>
          <table>
            <thead><tr><th scope="col">Item</th><th scope="col">Proposed</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {lib.mappings.map((m) => (
                <tr key={`m${m.id}`}><td>Mapping: <b className="mono">{m.control_ref}</b> → {m.profile} {m.edition} <b className="mono">{m.req_ref}</b> <span className="small mut">({m.relation}, {m.origin.toLowerCase()})</span></td>
                  <td className="small">{m.creator ?? "?"} {m.created_at.slice(0, 10)}</td>
                  <td><Link className="btn sm pri" href={`/control-library/${m.control_id}`} aria-label={`Review mapping of ${m.control_ref} to ${m.req_ref}`}>Review</Link></td></tr>))}
              {lib.evidence.map((e) => (
                <tr key={`e${e.id}`}><td>Evidence: {e.title} <span className="small mut">on <b className="mono">{e.control_ref}</b> · {e.kind}{e.system ? ` · ${e.system}` : ""}</span></td>
                  <td className="small">{e.adder ?? "?"} {e.added_at.slice(0, 10)}</td>
                  <td><Link className="btn sm pri" href={`/control-library/${e.control_id}`} aria-label={`Review evidence ${e.title}`}>Review</Link></td></tr>))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
