import { isOneOf } from "@/lib/guards-core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, hasRole } from "@/lib/auth";
import { all } from "@/lib/db";
import { profileReqs, assessable } from "@/lib/profiles";
import { orgSource, assessmentById, resultsOf, scoreOf, mayAssess, isFormal, assignmentState, linkedPoams, reviewRule, reviewLog, RESULTS, IMPLEMENTATION, EVIDENCE, REMEDIATION } from "@/lib/profile-assess";
import { profileAssessmentAction } from "@/app/actions";
import { reusableFor } from "@/lib/lib-evidence";
import { findingsForRequirement } from "@/lib/lib-findings";
import { relatedResults } from "@/lib/related-results";
import { Discussion } from "@/components/Discussion";
import { requestsForProfileAssessment } from "@/lib/evidence";
import { evidenceAction } from "@/app/actions";
import { hasRole as hasSysRole } from "@/lib/auth";
import { EDITOR_ROLES } from "@/lib/rmf";
import { coverageAndGaps } from "@/lib/profile-package";
import { Back, Chip, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";
import { PeopleList, PersonPicker } from "@/components/PersonPicker";

export const metadata = { title: "Profile assessment" };
const TONE: Record<string, string> = { Satisfied: "ok", "Partially satisfied": "warn", "Not satisfied": "bad", "Not applicable": "", "Not assessed": "warn" };
const SHOW = ["all", "Gaps", "Assigned to me", ...RESULTS] as const;

export default async function ProfileAssessment({ params, searchParams }: { params: Promise<{ aid: string }>; searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const a = assessmentById(u, Number((await params).aid));
  if (!a) notFound();
  const reqs = profileReqs(a.profile_id).filter(assessable), titles = new Map(reqs.map((r) => [r.ref, r]));
  const rows = resultsOf(a.id), sc = scoreOf(a);
  const edit = a.status !== "Completed" && a.status !== "In review" && mayAssess(u, a.system_id);
  const rule = reviewRule(a.system_id), steps = reviewLog(a.id), related = relatedResults(u, a);
  const org = edit ? orgSource(a) : null;
  const evReq = a.system_id ? requestsForProfileAssessment(a.system_id, a.id) : new Map();
  const mayRequest = !!a.system_id && hasSysRole(u, a.system_id, ["SCA", "ISSM"]) && a.status !== "Completed";
  const responders = mayRequest ? all<{ id: number; display_name: string }>(`SELECT DISTINCT u.id, u.display_name FROM users u JOIN effective_roles r ON r.user_id = u.id WHERE r.system_id = ? AND r.role IN (${EDITOR_ROLES.map(() => "?").join(",")}) AND u.active = 1 ORDER BY u.display_name`, a.system_id, ...EDITOR_ROLES) : [];
  const canReview = a.status === "In review" && mayAssess(u, a.system_id) && a.submitted_by !== u.id;
  const submitter = a.submitter ?? null;
  const show = isOneOf(SHOW, sp.show) ? sp.show : "all";
  const cg = coverageAndGaps(u, a), gapBy = new Map(cg.gaps.map((g) => [g.ref, g]));
  const shown = show === "Gaps" ? rows.filter((r) => gapBy.has(r.req_ref)).sort((x, y) => gapBy.get(x.req_ref)!.rank - gapBy.get(y.req_ref)!.rank) : rows.filter((r) => show === "all" || r.result === show || (show === "Assigned to me" && r.owner_id === u.id));
  const arts = a.system_id ? all<{ id: number; title: string }>("SELECT id, title FROM artifacts WHERE system_id = ? AND superseded_at IS NULL ORDER BY uploaded_at DESC LIMIT 200", a.system_id) : [];
  const back = `/frameworks/profiles/assessments/${a.id}`;
  const poams = linkedPoams(a.id);
  const canRaise = !!a.system_id && (u.is_admin || hasRole(u, a.system_id, ["ISSM", "ISSO", "SCA"]));
  const unraised = rows.filter((r) => (r.result === "Not satisfied" || r.result === "Partially satisfied") && !(poams.get(r.req_ref) && ["Open", "Ongoing", "Risk Accepted"].includes(poams.get(r.req_ref)!.status))).length;
  const old = (on: string | null) => !!on && !!a.period_start && on < a.period_start;
  return (
    <>
      <div className="head"><div><h1>{a.name}</h1>
        <div className="sub"><Link href={`/frameworks/profiles/${a.profile_id}`}>{a.profile} {a.edition}</Link> · {a.system ? <Link href={`/systems/${a.system_id}`}>{a.system}</Link> : "Organization"} · {a.type}
          {a.as_of ? ` · as of ${a.as_of}` : a.period_start ? ` · ${a.period_start} to ${a.period_end ?? "…"}` : ""} · <Chip v={a.status} tone={a.status === "Completed" ? "ok" : ""} />{a.status === "Completed" && a.review_rule ? ` (${a.review_rule === "single" ? "single-person" : "two-person"})` : ""} · <a href={`/api/profiles/assessments/${a.id}/csv`}>CSV</a> · <a href={`/api/profiles/assessments/${a.id}/package`}>Evidence package (ZIP)</a> · <Link href={`/frameworks/profiles/assessments/${a.id}/compare`}>Compare</Link> · OSCAL: <a href={`/api/profiles/assessments/${a.id}/oscal/ar`}>results</a>, <a href={`/api/profiles/assessments/${a.id}/oscal/catalog`}>catalog</a></div></div></div>
      <Flash sp={sp} />
      <div className="card">
        <p className="small" style={{ margin: 0 }}><b>Readiness estimate.</b> {sc.explain}</p>
        <p className="small mut" style={{ margin: "6px 0 0" }}>{isFormal(a.type)
          ? (a.formal_ref ? `Formal report or certificate recorded: ${a.formal_ref}. The app records it; it does not issue or verify it.` : "A formal assessment type with no report or certificate reference recorded yet.")
          : "An internal assessment: no audit opinion, attestation, certification or authorization."}{a.assessor ? ` Assessor: ${a.assessor}.` : ""}{a.carried_from ? " Started from an earlier assessment; earlier results show as \"previously\" and were not copied." : ""}{a.reopen_note ? ` Reopened: ${a.reopen_note}` : ""}</p>
      </div>
      <div className="grid g4">
        <Kpi l="Satisfied" v={sc.satisfied} h={`of ${sc.inScope} in scope`} />
        <Kpi l="Partially or not satisfied" v={sc.partial + sc.notSatisfied} />
        <Kpi l="Not assessed" v={sc.notAssessed} h="Counted as not passing" />
        <Kpi l="Evidence gaps" v={sc.evidenceMissing + sc.evidenceStale} h={`${sc.evidenceMissing} missing, ${sc.evidenceStale} stale`} />
      </div>
      <div className="card">
        <p className="small" style={{ margin: 0 }}><b>Coverage, three ways.</b> {cg.coverage.explain}</p>
      </div>
      <div className="grid g4">
        <Kpi l="Assessment coverage" v={cg.coverage.assessed} h={`of ${cg.coverage.total} with a recorded result`} />
        <Kpi l="Control coverage" v={cg.coverage.mapped} h="with an accepted mapping" />
        <Kpi l="Technical coverage" v={cg.coverage.technical} h="tools report on mapped controls; not a result" />
        <Kpi l="Gaps" v={cg.gaps.length} h={<><Link href={`${back}?show=Gaps`}>Gap analysis</Link> · <a href={`/api/profiles/assessments/${a.id}/gaps`}>CSV</a></>} />
      </div>
      {edit && (() => { const people = all<{ id: number; display_name: string; username: string }>(a.system_id
          ? "SELECT DISTINCT u.id, u.display_name, u.username FROM users u WHERE u.active = 1 AND (u.is_admin = 1 OR u.id IN (SELECT user_id FROM effective_roles WHERE system_id = ?)) ORDER BY u.display_name"
          : "SELECT id, display_name, username FROM users WHERE active = 1 ORDER BY display_name", ...(a.system_id ? [a.system_id] : [])); return (
        <form id="assign-form" action={profileAssessmentAction} className="card row" style={{ gap: 8 }}>
          <Back to={`${back}${show !== "all" ? `?show=${encodeURIComponent(show)}` : ""}`} /><Hidden name="assessment_id" value={a.id} />
          <span className="small" style={{ flex: "1 1 220px" }}><b>For the ticked requirements:</b> assign them to someone to assess, with a due date (they see them on My work, and late or nearly due ones in their reminders){a.system_id ? <>{mayRequest ? "; or request evidence from that person" : ""}{org ? "; or inherit the organization-wide results" : ""}</> : null}.</span>
          <PeopleList id="owners" people={people} /><label className="f">Owner<PersonPicker name="owner_id" people={people} list="owners" empty="No one (clear)" /></label>
          <label className="f">Due<input type="date" name="due_date" /></label>
          {mayRequest && <label className="f">Evidence needed (for a request)<input name="evidence_title" maxLength={250} placeholder="e.g. the latest access review" /></label>}
          <button className="sm auto" name="op" value="assign">Assign</button>
          <label className="f">Or record<KeyedSelect name="bulk_result" defaultValue="Not applicable">{RESULTS.filter((x) => x !== "Not assessed").map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
          <label className="f" style={{ flex: "1 1 200px" }}>with the note or justification<input name="bulk_note" maxLength={2000} placeholder="Required for not applicable, not or partially satisfied" /></label>
          <button className="sm" name="op" value="set-results">Record for ticked</button>
          {mayRequest && <button className="sm" name="op" value="request-evidence">Request evidence</button>}
          {org && <button className="sm" name="op" value="inherit">Inherit organization results</button>}
        </form>); })()}
      {canRaise && unraised > 0 && (
        <form action={profileAssessmentAction} className="card row" style={{ gap: 8 }}>
          <Back to={back} /><Hidden name="op" value="raise-poams" /><Hidden name="assessment_id" value={a.id} />
          <span className="small" style={{ flex: 1 }}><b>{unraised} shortfall(s) with no open POA&amp;M item.</b> Raise one POA&amp;M item for each not satisfied or partially satisfied requirement, linked to it, with its owner and due date. Severity starts at Moderate (not satisfied) or Low (partial) for the ISSM to adjust; nothing closes either side automatically.</span>
          <button className="sm auto">Raise POA&amp;M items</button>
        </form>
      )}
      <nav className="row small" aria-label="Filter results" style={{ gap: 10 }}>{SHOW.map((k) => <Link key={k} className={`btn sm ${k === show ? "on" : ""}`} aria-current={k === show ? "page" : undefined} href={k === "all" ? back : `${back}?show=${encodeURIComponent(k)}`}>{k === "all" ? "All" : k}</Link>)}</nav>
      <div className="card tight"><div className="tw"><table>
        <thead><tr><th scope="col">Requirement</th><th scope="col">Result and statuses</th>{edit && <th scope="col"><span className="sr-only">Record</span></th>}</tr></thead>
        <tbody>{shown.map((r) => { const q = titles.get(r.req_ref); return (
          <tr key={r.req_ref} id={`req-${r.req_ref}`}>
            <td style={{ maxWidth: 420 }}>{edit && <input type="checkbox" name="refs" value={r.req_ref} form="assign-form" aria-label={`Choose ${r.req_ref} to assign`} style={{ marginRight: 6 }} />}{show === "Gaps" && gapBy.get(r.req_ref) && <div className="small" style={{ color: "var(--warn)", marginBottom: 2 }}>{gapBy.get(r.req_ref)!.reasons.join(" · ")}</div>}<b className="mono">{r.req_ref}</b> {q?.title}{q?.text && <div className="small mut">{q.text.length > 300 ? q.text.slice(0, 300) + "…" : q.text}</div>}{r.previously && <div className="small">Previously: {r.previously} <span className="mut">(reference only)</span></div>}
              {(() => { const reuse = reusableFor(u, a.profile_id, r.req_ref, a, a.system_id); return reuse.length > 0 && (
                <div className="small" style={{ marginTop: 4 }}><span className="mut">Evidence from mapped controls (suggestions; check scope and period):</span>
                  <ul style={{ paddingLeft: 16, margin: "2px 0 0" }}>{reuse.slice(0, 5).map((e) => <li key={e.id}><Link href={`/control-library/${e.control_id}`}>{e.control_ref}</Link> ({e.relation}): {e.title}{e.collected_on ? `, ${e.collected_on}` : ""}{e.state === "Stale" ? <span style={{ color: "var(--warn)" }}> stale</span> : null}{!e.fit.fits && <span style={{ color: "var(--warn)" }}> ({e.fit.why})</span>}</li>)}</ul></div>); })()}
              {(evReq.get(r.req_ref) ?? []).length > 0 && <div className="small" style={{ marginTop: 4 }}><span className="mut">Evidence requests: </span>{evReq.get(r.req_ref)!.map((x: { id: number; status: string; assignee: string | null; due_date: string | null }) => <span key={x.id} style={{ marginRight: 8 }}><Link href={`/systems/${a.system_id}/evidence?r=${x.id}#request`}>#{x.id}</Link> <Chip v={x.status} tone={x.status === "Accepted" ? "ok" : x.status === "Returned" ? "bad" : "warn"} />{x.assignee ? ` ${x.assignee}` : ""}{x.due_date ? `, due ${x.due_date}` : ""}
                {edit && x.status === "Accepted" && !(r.evidence_ref ?? "").includes(`Evidence request #${x.id}`) && <form action={profileAssessmentAction} style={{ display: "inline" }}><Back to={`${back}#req-${r.req_ref}`} /><Hidden name="op" value="use-request" /><Hidden name="assessment_id" value={a.id} /><Hidden name="request_id" value={x.id} /> <button className="link small">Use as evidence</button></form>}</span>)}</div>}
              {org?.results.get(r.req_ref) && <div className="small" style={{ marginTop: 4 }}><span className="mut">Organization-wide: </span><Chip v={org.results.get(r.req_ref)!.result} tone={TONE[org.results.get(r.req_ref)!.result]} /> <Link href={`/frameworks/profiles/assessments/${org.id}`}>{org.name}</Link><span className="mut"> ({org.status.toLowerCase()}){r.note.startsWith(`Inherited from the organization-wide assessment "${org.name}" (#${org.id}`) ? " · inherited" : ""}</span>
                {r.result === "Not assessed" && <form action={profileAssessmentAction} style={{ display: "inline" }}><Back to={`${back}#req-${r.req_ref}`} /><Hidden name="op" value="inherit" /><Hidden name="assessment_id" value={a.id} /><Hidden name="req_ref" value={r.req_ref} /> <button className="link small">Inherit</button></form>}</div>}
              {related.get(r.req_ref) && <div className="small" style={{ marginTop: 4 }}><span className="mut">Related results{a.system ? ` for ${a.system}` : ""} (through NIST&apos;s CSF 2.0 informative references; context only):</span>
                <ul style={{ paddingLeft: 16, margin: "2px 0 0" }}>{related.get(r.req_ref)!.slice(0, 6).map((x) => <li key={`${x.assessment_id}-${x.req_ref}`}>{x.profile} {x.edition} <b className="mono">{x.req_ref}</b>: <Chip v={x.result} tone={TONE[x.result]} /> <Link href={`/frameworks/profiles/assessments/${x.assessment_id}`}>{x.assessment}</Link><span className="mut"> ({x.status.toLowerCase()})</span></li>)}</ul></div>}
              {(() => { const tf = findingsForRequirement(u, a.profile_id, r.req_ref, a.system_id); return tf.rows.length > 0 && (
                <div className="small" style={{ marginTop: 4 }}><span className="mut">Tool findings on mapped controls{a.system ? ` (${a.system})` : ""}: </span><span style={tf.summary.open ? { color: "var(--warn)" } : undefined}>{tf.summary.text}</span>
                  <ul style={{ paddingLeft: 16, margin: "2px 0 0" }}>{tf.rows.filter((x) => x.status === "Open" || x.status === "Fixed - pending verification").slice(0, 5).map((x) => <li key={x.id}><Link href={`/integrations/findings/${x.finding_id}`}>{x.title}</Link> <span className="mut">({x.control_ref}, {x.status}{x.severity ? `, ${x.severity}` : ""})</span></li>)}</ul></div>); })()}</td>
            <td className="small"><Chip v={r.result} tone={TONE[r.result]} />{poams.get(r.req_ref) && a.system_id && <> <Link href={`/systems/${a.system_id}/poam/${poams.get(r.req_ref)!.poam_id}`}>POA&amp;M #{poams.get(r.req_ref)!.poam_id}</Link> <Chip v={poams.get(r.req_ref)!.status} /></>}{r.owner_name && (() => { const st = assignmentState(r, new Date().toISOString().slice(0, 10)); return <div>Owner: <b>{r.owner_name}</b>{r.due_date ? `, due ${r.due_date}` : ""}{st === "Late" || st === "Due soon" ? <> <Chip v={st} tone={st === "Late" ? "bad" : "warn"} /></> : null}</div>; })()}
              <div>Implementation: {r.implementation} · Evidence: {r.evidence}{old(r.evidence_on) && <span style={{ color: "var(--warn)" }}> (collected before the period)</span>} · Remediation: {r.remediation}</div>
              {(r.evidence_ref || r.artifact) && <div className="mut">Evidence: {r.artifact ? <a href={`/api/artifacts/${r.artifact_id}`}>{r.artifact}</a> : null}{r.artifact && r.evidence_ref ? " · " : ""}{r.evidence_ref}{r.evidence_on ? ` (${r.evidence_on})` : ""}</div>}
              {r.justification && <div className="mut">Not applicable because: {r.justification}</div>}{r.note && <div className="mut">{r.note}</div>}
              {r.assessed_at && <div className="mut">{r.assessor_name ?? "?"} {r.assessed_at.slice(0, 16)}</div>}</td>
            {edit && <td style={{ minWidth: 340 }}>
              <form action={profileAssessmentAction}>
                <Back to={`${back}${show === "all" ? "" : `?show=${encodeURIComponent(show)}`}`} /><Hidden name="op" value="result" /><Hidden name="assessment_id" value={a.id} /><Hidden name="req_ref" value={r.req_ref} />
                <div className="row" style={{ gap: 6 }}>
                  <label className="f">Result<KeyedSelect name="result" defaultValue={r.result}>{RESULTS.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
                  <label className="f">Implementation<KeyedSelect name="implementation" defaultValue={r.implementation}>{IMPLEMENTATION.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <label className="f">Evidence<KeyedSelect name="evidence" defaultValue={r.evidence}>{EVIDENCE.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
                  <label className="f">Remediation<KeyedSelect name="remediation" defaultValue={r.remediation}>{REMEDIATION.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
                  <label className="f">Collected<input type="date" name="evidence_on" defaultValue={r.evidence_on ?? ""} /></label>
                </div>
                {a.system_id ? <label className="f">Artifact<KeyedSelect name="artifact_id" defaultValue={r.artifact_id ?? ""}><option value="">None</option>{arts.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</KeyedSelect></label> : null}
                <label className="f">Evidence reference<input name="evidence_ref" maxLength={500} defaultValue={r.evidence_ref} placeholder="Document, ticket or report" /></label>
                <label className="f">Not applicable because<input name="justification" maxLength={2000} defaultValue={r.justification} /></label>
                <label className="f">Note<input name="note" maxLength={4000} defaultValue={r.note} placeholder="Needed for a partial or not-satisfied result" /></label>
                <button className="sm" aria-label={`Save ${r.req_ref}`}>Save</button>
              </form>
            </td>}
          </tr>); })}</tbody>
      </table></div></div>
      {edit && (
        <form action={profileAssessmentAction} className="card row" style={{ gap: 8 }} encType="multipart/form-data">
          <Back to={back} /><Hidden name="op" value="import-results" /><Hidden name="assessment_id" value={a.id} />
          <label className="f">Results edited offline<input type="file" name="file" accept=".csv,.xlsx" required /></label>
          <label className="row small" style={{ gap: 4 }}><input type="checkbox" name="check_only" defaultChecked /> Check only</label>
          <button className="sm">Import results</button>
          <span className="small mut">Download the results as <a href={`/api/profiles/assessments/${a.id}/xlsx`}>Excel</a> (best for editing in Excel: identifiers and dates keep their form) or <a href={`/api/profiles/assessments/${a.id}/csv`}>CSV</a>, edit them, and import the file here. The same rules apply as recording one by one, every row is checked first, nothing is applied if a row has a problem, and a column you remove keeps what is recorded.</span>
        </form>
      )}
      {edit && (
        <form action={profileAssessmentAction} className="card row" style={{ gap: 8 }}>
          <Back to={back} /><Hidden name="op" value="submit" /><Hidden name="assessment_id" value={a.id} />
          {isFormal(a.type) && <label className="f">Report or certificate reference<input name="formal_ref" maxLength={300} defaultValue={a.formal_ref} /></label>}
          {rule === "single"
            ? <><button className="pri">Complete the assessment</button><span className="small mut">{a.system_id ? "This system" : "Organization-wide assessments"} use the single-person <Link href="/frameworks/profiles/review-rules">review rule</Link>: completing it finalizes it and makes it read-only.</span></>
            : <><button className="pri">Submit for review</button><span className="small mut">Two-person <Link href="/frameworks/profiles/review-rules">review rule</Link>: someone else who may assess it (an administrator, or the system&apos;s ISSM or SCA) then approves it, which completes it and makes it read-only, or returns it with a note.</span></>}
        </form>
      )}
      {a.status === "In review" && (
        <div className="card">
          <p className="small" style={{ marginTop: 0 }}><b>Submitted for review</b>{submitter ? ` by ${submitter}` : ""}{a.submitted_at ? ` on ${a.submitted_at.slice(0, 10)}` : ""}. Read-only until it is approved or returned.{!canReview && (a.submitted_by === u.id ? " Someone else reviews it." : " You can't review it.")}</p>
          {canReview && (
            <div className="row" style={{ gap: 8 }}>
              <form action={profileAssessmentAction} className="row" style={{ gap: 8, flex: 1 }}><Back to={back} /><Hidden name="op" value="complete" /><Hidden name="assessment_id" value={a.id} />
                <label className="f" style={{ flex: 1 }}>Approval note (optional)<input name="note" maxLength={1000} /></label><button className="pri">Approve and complete</button></form>
              <form action={profileAssessmentAction} className="row" style={{ gap: 8, flex: 1 }}><Back to={back} /><Hidden name="op" value="return" /><Hidden name="assessment_id" value={a.id} />
                <label className="f" style={{ flex: 1 }}>What needs changing<input name="note" maxLength={1000} required /></label><button className="sm">Return</button></form>
            </div>
          )}
        </div>
      )}
      {a.status === "In progress" && a.review_note && <div className="flash err" role="status">Returned by the reviewer: {a.review_note}</div>}
      {mayRequest && responders.length > 0 && (
        <form action={evidenceAction} className="card row" style={{ gap: 8 }}>
          <Back to={back} /><Hidden name="op" value="create" /><Hidden name="system_id" value={a.system_id!} /><Hidden name="profile_assessment_id" value={a.id} />
          <label className="f">Request evidence for<KeyedSelect name="profile_req_ref" defaultValue="">{rows.map((r) => <option key={r.req_ref} value={r.req_ref}>{r.req_ref}</option>)}</KeyedSelect></label>
          <label className="f" style={{ flex: 1 }}>What is needed<input name="title" maxLength={300} required placeholder="e.g. the last quarterly access review" /></label>
          <label className="f">From<KeyedSelect name="assignee_id" defaultValue="">{responders.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</KeyedSelect></label>
          <label className="f">Due<input type="date" name="due_date" /></label>
          <label className="f" style={{ flex: 1 }}>Detail<input name="detail" maxLength={4000} /></label>
          <button className="sm">Request</button>
          <span className="small mut">Goes to the system&apos;s <Link href={`/systems/${a.system_id}/evidence`}>evidence requests</Link>, where the system team answers and you accept or return it; it shows on the requirement here.</span>
        </form>
      )}
      {a.system_id && <Discussion u={u} systemId={a.system_id} entity="assessment" record={String(a.id)} back={`${back}#discussion`} label={`the assessment "${a.name}"`} />}
      {steps.length > 0 && (
        <details className="card">
          <summary className="small"><b>Review history</b> ({steps.length} step{steps.length === 1 ? "" : "s"})</summary>
          <table className="small" style={{ marginTop: 8 }}>
            <thead><tr><th scope="col">When</th><th scope="col">Step</th><th scope="col">Who</th><th scope="col">Note</th></tr></thead>
            <tbody>{steps.map((x) => <tr key={x.id}><td>{x.at.slice(0, 16)}</td><td>{x.action}{x.rule ? <span className="mut"> ({x.rule})</span> : null}</td><td>{x.who ?? "?"}</td><td>{x.note}</td></tr>)}</tbody>
          </table>
        </details>
      )}
      {edit && a.status === "Planned" && (
        <form action={profileAssessmentAction} className="card row" style={{ gap: 8 }}>
          <Back to={back} /><Hidden name="op" value="delete" /><Hidden name="assessment_id" value={a.id} />
          <button className="sm danger" aria-label={`Delete the assessment ${a.name}`}>Delete this assessment</button><span className="small mut">Only while no result has been recorded: for an assessment started by mistake.</span>
        </form>
      )}
      {a.status === "Completed" && !!u.is_admin && (
        <form action={profileAssessmentAction} className="card row" style={{ gap: 8 }}>
          <Back to={back} /><Hidden name="op" value="reopen" /><Hidden name="assessment_id" value={a.id} />
          <label className="f">Reason for reopening<input name="reason" required maxLength={1000} /></label><button className="sm">Reopen</button>
        </form>
      )}
    </>
  );
}
