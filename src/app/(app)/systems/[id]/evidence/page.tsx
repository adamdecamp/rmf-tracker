import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { EDITOR_ROLES } from "@/lib/rmf";
import { controlAcronym } from "@/lib/emass-core";
import { requestsFor, requestById, requestFiles, tally, overdue, isOpen, reviewProblem } from "@/lib/evidence";
import { evidenceAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi, fmtDate, KeyedSelect } from "@/components/ui";
import { Discussion } from "@/components/Discussion";

import { controlLinker } from "@/lib/page";
export const metadata = { title: "Evidence requests" };

const tone = (s: string) => (s === "Accepted" ? "ok" : s === "Returned" ? "bad" : s === "Submitted" ? "info" : s === "Cancelled" ? undefined : "warn");

export default async function Evidence({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/evidence`;
  const assessment = Number(sp.a) || undefined;
  const list = requestsFor(sys.id, { assessment });
  const today = new Date().toISOString().slice(0, 10);
  const t = tally(list, today);
  const cur = sp.r ? requestById(sys.id, Number(sp.r)) : null;
  const files = cur ? requestFiles(cur.id) : [];
  const canAsk = can(["SCA", "ISSM"]);
  const canAnswer = can([...EDITOR_ROLES]);
  const assessments = all<{ id: number; name: string }>("SELECT id, name FROM assessments WHERE system_id = ? ORDER BY id DESC", sys.id);
  const people = all<{ id: number; display_name: string; role: string }>("SELECT DISTINCT u.id, u.display_name, r.role FROM effective_roles r JOIN users u ON u.id = r.user_id WHERE r.system_id = ? AND r.role IN ('SO','ISSM','ISSO','CCP','PO') AND u.active = 1 ORDER BY u.display_name", sys.id);
  const assignees = [...new Map(people.map((p) => [p.id, { id: p.id, name: p.display_name, roles: people.filter((x) => x.id === p.id).map((x) => x.role).join(", ") }])).values()];
  const F = ({ op, children }: { op: string; children: React.ReactNode }) => <form action={evidenceAction} style={{ marginTop: 8 }}><Back to={`${back}?r=${cur!.id}#request`} /><Hidden name="system_id" value={sys.id} /><Hidden name="request_id" value={cur!.id} /><Hidden name="op" value={op} />{children}</form>;
  const reviewBlock = cur ? reviewProblem(cur, u.id, can(["SCA"]), true, "") : null;
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Open" v={t.open} h={`${t.overdue} overdue`} />
        <Kpi l="Awaiting review" v={t.submitted} h="Submitted by the system team" />
        <Kpi l="Accepted" v={t.accepted} h="Evidence on file" />
        <Kpi l="Requests" v={list.length} h={assessment ? "For this assessment" : "All assessments"} />
      </div>
      {cur && (
        <div className="card" id="request" key={`${cur.id}-${cur.status}`}>
          <h2>Request #{cur.id}: {cur.title} <Chip v={cur.status} tone={tone(cur.status)} />{overdue(cur, today) && <> <Chip v="Overdue" tone="bad" /></>}</h2>
          <p className="small mut">
            Requested by {cur.requester ?? "—"} on {fmtDate(cur.created_at)} from <b>{cur.assignee ?? "—"}</b>{cur.due_date && <>, due {cur.due_date}</>}.
            {cur.control_label && <> Control <Link href={controlLinker(sys.id)(cur.control_id!)}>{cur.control_label}</Link>.</>}
            {cur.assessment && <> Assessment: {cur.assessment}.</>}
            {cur.profile_assessment_id && <> For <Link href={`/frameworks/profiles/assessments/${cur.profile_assessment_id}#req-${encodeURIComponent(cur.profile_req_ref ?? "")}`}>{cur.profile_req_ref}</Link> in the framework assessment {cur.profile_assessment}.</>} <Link href={back}>Close</Link>
          </p>
          {cur.detail && <p className="small" style={{ whiteSpace: "pre-wrap" }}>{cur.detail}</p>}
          {(cur.response || files.length > 0) && (
            <div className="small" style={{ borderLeft: "3px solid var(--line)", paddingLeft: 10, margin: "8px 0" }}>
              <b>Response</b>{cur.responder && <> from {cur.responder} on {fmtDate(cur.responded_at)}</>}
              {cur.response && <p style={{ whiteSpace: "pre-wrap" }}>{cur.response}</p>}
              {files.map((f) => <div key={f.id}><a href={`/api/artifacts/${f.id}`}>{f.filename}</a> <span className="mut mono" title={f.sha256}>{f.sha256.slice(0, 12)}…</span></div>)}
            </div>
          )}
          {cur.review_note && <p className="small"><b>{cur.status === "Returned" ? "Returned" : "Review"}:</b> {cur.review_note}{cur.reviewer && <> ({cur.reviewer}, {fmtDate(cur.reviewed_at)})</>}</p>}
          {isOpen(cur.status) && canAnswer && (
            <F op="respond">
              <label className="f">Response<textarea name="response" defaultValue={cur.status === "Returned" ? cur.response : ""} placeholder="What the evidence shows, where it comes from, and any caveats" style={{ minHeight: 60 }} /></label>
              <label className="f">Evidence files<input type="file" name="file" multiple /></label>
              <button className="pri sm">Submit evidence</button>
            </F>
          )}
          {cur.status === "Submitted" && !reviewBlock && (
            <form action={evidenceAction} style={{ marginTop: 8 }}>
              <Back to={`${back}?r=${cur.id}#request`} /><Hidden name="system_id" value={sys.id} /><Hidden name="request_id" value={cur.id} />
              <label className="f">Note (required to return)<input name="note" placeholder="What is missing or wrong" /></label>
              <div className="actions"><button className="pri sm" name="op" value="accept">Accept evidence</button><button className="sm danger" name="op" value="return">Return to the team</button></div>
            </form>
          )}
          {cur.status === "Submitted" && reviewBlock && can(["SCA"]) && <p className="small mut">{reviewBlock}</p>}
          {(isOpen(cur.status) || cur.status === "Submitted") && canAsk && <F op="cancel"><button className="sm">Cancel request</button></F>}
        </div>
      )}
      {cur && <Discussion u={u} systemId={sys.id} entity="evidence" record={String(cur.id)} back={`${back}?r=${cur.id}#discussion`} label={`request #${cur.id}`} />}
      <div className="card tight">
        <div className="actions" style={{ padding: "12px 12px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Evidence requests (CA-2)</h2>
          {assessments.length > 0 && (
            <form method="get" className="actions">
              <KeyedSelect name="a" aria-label="Assessment" defaultValue={assessment ?? ""}><option value="">All assessments</option>{assessments.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</KeyedSelect>
              <button className="sm">Show</button>
            </form>
          )}
        </div>
        <table>
          <thead><tr><th scope="col">#</th><th scope="col">Request</th><th scope="col">Control</th><th scope="col">Assigned to</th><th scope="col">Due</th><th scope="col">Status</th></tr></thead>
          <tbody>{list.map((r) => (
            <tr key={r.id} className={r.status === "Cancelled" || r.status === "Accepted" ? "dim" : undefined}>
              <td>{r.id}</td>
              <td><Link href={`${back}?r=${r.id}${assessment ? `&a=${assessment}` : ""}#request`}>{r.title}</Link>{r.assessment && <div className="small mut">{r.assessment}</div>}</td>
              <td className="mono small">{r.control_id ? controlAcronym(r.control_id.replace(/^r4_/, "")) : "—"}</td>
              <td className="small">{r.assignee ?? "—"}</td>
              <td className="small nowrap">{r.due_date ?? "—"}{overdue(r, today) && <> <Chip v="Overdue" tone="bad" /></>}</td>
              <td><Chip v={r.status} tone={tone(r.status)} /></td>
            </tr>
          ))}</tbody>
        </table>
        {!list.length && <div className="empty">No evidence requests yet. A request asks someone for proof that a control works, such as a screenshot, config export or log, and tracks it until it is accepted.</div>}
      </div>
      {canAsk && (
        <form action={evidenceAction} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="create" />
          <h2>Request evidence</h2>
          <label className="f">What is needed<input name="title" required placeholder="For example: List of privileged accounts with last review date" /></label>
          <label className="f">Details<textarea name="detail" style={{ minHeight: 50 }} placeholder="Format, period covered, sample size, the assessment objective it supports" /></label>
          <div className="row">
            <label className="f">Control<input name="control_id" placeholder="AC-2(7)" /></label>
            <label className="f">Assessment<KeyedSelect name="assessment_id" defaultValue={assessment ?? ""}><option value="">—</option>{assessments.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</KeyedSelect></label>
            <label className="f">Assign to<KeyedSelect name="assignee_id" required defaultValue=""><option value="" disabled>Choose…</option>{assignees.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.roles})</option>)}</KeyedSelect></label>
            <label className="f">Due<input type="date" name="due_date" min={today} /></label>
          </div>
          <button className="pri sm">Send request</button>
        </form>
      )}
    </>
  );
}
