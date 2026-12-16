import Link from "next/link";
import { remediationTimelines } from "@/lib/remediation";
import { beyondTimeline, timelineDue, poamDays } from "@/lib/remediation-core";
import { poamAcceptance, acceptanceLabel, acceptanceTone, MAX_ACCEPT_DAYS } from "@/lib/poam-accept-core";
import { notFound } from "next/navigation";
import { loadSystem } from "@/lib/page";
import { all, get } from "@/lib/db";
import { saveMilestone, uploadArtifact, decidePoamClosure } from "@/app/actions";
import { requireUser } from "@/lib/auth";
import { pendingClosure, closureHistory, needsValidation, closureDecisionProblem, isClosed, VALIDATOR_ROLES } from "@/lib/sod";
import { PoamForm, type PoamRow } from "@/components/PoamForm";
import { fwPoamOrigin } from "@/lib/frameworks";
import { Back, Chip, Flash, Hidden, fmtDate } from "@/components/ui";
import { Discussion } from "@/components/Discussion";
import { OwnerPicker } from "@/components/OwnerPicker";
import { CollabLinks } from "@/components/CollabLinks";
import { poamLock } from "@/lib/poam-owner";
import { frVulnsForPoam } from "@/lib/fedramp-ver";
import { poamMismatch } from "@/lib/fedramp-ver-core";

export async function generateMetadata({ params }: { params: Promise<{ pid: string }> }) { return { title: `POA&M #${Number((await params).pid)}` }; }

export default async function PoamItem({ params, searchParams }: { params: Promise<{ id: string; pid: string }>; searchParams: Promise<Record<string, string>> }) {
  const { pid } = await params;
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const p = get<PoamRow & { owner_id: number | null; updated_at: string }>("SELECT p.*, 0 milestones, 0 ms_done FROM poam_items p WHERE p.id = ? AND p.system_id = ?", Number(pid), sys.id);
  if (!p) notFound();
  const back = `/systems/${sys.id}/poam/${p.id}`;
  const ms = all<{ id: number; description: string; due_date: string | null; status: string; completed_at: string | null }>("SELECT * FROM poam_milestones WHERE poam_id = ? ORDER BY due_date", p.id);
  const arts = all<{ id: number; title: string; uploaded_at: string }>("SELECT * FROM artifacts WHERE poam_id = ? AND system_id = ? AND superseded_at IS NULL ORDER BY id DESC", p.id, sys.id);
  const locked = poamLock(p.id);
  const canWork = can(["SO", "ISSM", "ISSO", "CCP", "PO", "SCA"]);
  // An item owned by a GRC tool keeps RAMP-side work (evidence, assigned owner, discussion) but not its own fields.
  const edit = !locked && canWork;
  const me = await requireUser();
  const pending = pendingClosure(p.id);
  const history = closureHistory(p.id).filter((c) => c.status !== "Pending");
  const validator = can([...VALIDATOR_ROLES]);
  const blocked = pending ? closureDecisionProblem({ userId: me.id, requestedBy: pending.requested_by, hasValidatorRole: validator }) : null;
  const linked = all<{ id: number; title: string; status: string }>("SELECT id, title, status FROM integ_findings WHERE poam_id = ? AND system_id = ?", p.id, sys.id);
  const fw = fwPoamOrigin(p.id);
  const validation = !isClosed(p.status) && !pending && needsValidation(p.severity) ? "validated by the ISSM or SCA, not you" : undefined;
  return (
    <>
      <Flash sp={sp} />
      {(() => { const tl = remediationTimelines(), b = beyondTimeline(p, tl); return b ? <div className="note small">Scheduled {b} days beyond the remediation timeline: a {p.severity} item recorded on {p.created_at.slice(0, 10)} is due by {timelineDue(p.created_at, p.severity, tl)} ({poamDays(tl, p.severity)} days, set under Settings &amp; data). Record why in the remediation plan, or have the AO accept the risk.</div> : null; })()}
      <p className="small"><Link href={`/systems/${sys.id}/poam`}>← POA&amp;M</Link></p>
      <h2>#{p.id} {p.weakness} <Chip v={p.status} /> <Chip v={p.severity} /></h2>
      {fw && (
        <p className="small">
          Raised for <Link className="mono" href={`/systems/${sys.id}/frameworks/${fw.assessment.id}/${encodeURIComponent(fw.req_id)}`}>{fw.req_id}</Link> {fw.title.replace(/[.\s]+$/, "")} in the {fw.target.label} assessment{" "}
          <Link href={`/systems/${sys.id}/frameworks/${fw.assessment.id}`}>&ldquo;{fw.assessment.name}&rdquo;</Link>; the requirement is now <Chip v={fw.result ?? "Not assessed"} tone={fw.result === "NOT MET" ? "bad" : fw.result ? "ok" : ""} />.
          {fw.target.level && fw.target.level > 1 && <> {fw.problem ? <>It does not count toward Conditional status: {fw.problem}</> : "It may count toward Conditional status."}</>}
          {fw.closeoutDue && <> The POA&amp;M closeout is due by <b>{fw.closeoutDue}</b> (32 CFR 170.21(b)).</>}
        </p>
      )}
      {frVulnsForPoam(sys.id, p.id).map(({ v }) => { const mm = poamMismatch(v, p.status); return <p key={`fr-${v.id}`} className="small">FedRAMP vulnerability record <Link href={`/systems/${sys.id}/fedramp/vulns/${v.id}`}>VULN-{v.id}</Link>{v.pain != null && <> · N{v.pain}</>} <Chip v={v.disposition || (v.accepted ? "Accepted" : "Open")} tone={v.disposition ? "ok" : v.accepted ? "warn" : "info"} />{mm && <span style={{ color: "var(--warn)" }}> {mm}</span>}</p>; })}
      {linked.map((x) => <p key={x.id} className="small">From integration finding <Link href={`/integrations/findings/${x.id}`}>#{x.id} {x.title}</Link> <Chip v={x.status} tone={x.status === "Closed - verified" ? "ok" : x.status === "Open" ? "warn" : "info"} /></p>)}
      {pending && (
        <div className="card" style={{ borderColor: "var(--warn)" }}>
          <h2>Closure waiting for validation (AC-5)</h2>
          <p className="small"><b>{pending.requester}</b> asked on {fmtDate(pending.requested_at)} to mark this item <b>{pending.to_status}</b>:</p>
          <p className="small" style={{ whiteSpace: "pre-wrap", borderLeft: "3px solid var(--line)", paddingLeft: 10 }}>{pending.justification}</p>
          {!blocked ? (
            <form action={decidePoamClosure}>
              <Back to={back} /><Hidden name="closure_id" value={pending.id} />
              <label className="f">Validation note (required to reject)<input name="decision_note" placeholder="What you checked, or what is missing" /></label>
              <div className="actions"><button className="pri sm" name="op" value="approve">Validate and close</button><button className="sm danger" name="op" value="reject">Reject</button></div>
            </form>
          ) : <p className="small mut">{blocked}</p>}
          {(pending.requested_by === me.id || can(["ISSM"])) && <form action={decidePoamClosure} style={{ marginTop: 6 }}><Back to={back} /><Hidden name="closure_id" value={pending.id} /><button className="sm" name="op" value="withdraw">Withdraw request</button></form>}
        </div>
      )}
      {locked && <p className="small" style={{ borderLeft: "3px solid var(--info, var(--line))", paddingLeft: 10 }}><Chip v="Read-only" tone="info" /> {locked} Evidence, the person assigned and the discussion can still be added here.</p>}
      {(() => {
        const a = poamAcceptance(p, new Date().toISOString().slice(0, 10));
        if (!a) return null;
        const by = p.accepted_by ? get<{ n: string }>("SELECT display_name AS n FROM users WHERE id = ?", p.accepted_by)?.n : null;
        return (
          <p className="small"><Chip v={acceptanceLabel(a)} tone={acceptanceTone(a)} />{" "}
            {a === "No expiry" ? <>Risk accepted with no expiry date. The AO sets one, at most {MAX_ACCEPT_DAYS} days out, as for the risk register.</>
              : <>Risk accepted{by && <> by {by}</>}{p.accepted_at && <> on {fmtDate(p.accepted_at)}</>}; {a === "Expired" ? <>the acceptance expired on <b>{p.acceptance_expires}</b>. The AO renews it with a new expiry, or the item goes back to Open for remediation.</> : <>the acceptance expires on <b>{p.acceptance_expires}</b>.{a === "Expiring" && " Renew it or remediate before then."}</>}</>}
          </p>
        );
      })()}
      <p className="small mut">Opened {fmtDate(p.created_at)}{p.completed_at && ` · completed ${fmtDate(p.completed_at)}`}</p>
      <div className="grid g-21">
        <div className="card">{!locked && (edit || can(["AO", "AODR"])) ? <PoamForm key={`${p.status}|${p.updated_at}`} sysId={sys.id} p={p} back={back} canAccept={can(["AO", "AODR"])} validation={validation} /> : <><p style={{ whiteSpace: "pre-wrap" }}>{p.description}</p><p style={{ whiteSpace: "pre-wrap" }}>{p.remediation_plan}</p></>}</div>
        <div>
          <div className="card">
            <h2>Milestones</h2>
            <table><tbody>{ms.map((m) => (
              <tr key={m.id}><td>{m.description}<div className="small mut">Due {fmtDate(m.due_date)}</div>{m.status !== "Complete" && ["Open", "Ongoing"].includes(p.status) && m.due_date && p.scheduled_completion && m.due_date.slice(0, 10) > p.scheduled_completion.slice(0, 10) && <div className="small" style={{ color: "var(--warn)" }}>After the item&apos;s scheduled completion ({p.scheduled_completion.slice(0, 10)})</div>}</td><td><Chip v={m.status === "Complete" ? "Complete" : m.due_date && m.due_date < new Date().toISOString().slice(0, 10) ? "Overdue" : "Pending"} /></td>
                <td>{edit && m.status !== "Complete" && <form action={saveMilestone} className="actions"><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="poam_id" value={p.id} /><Hidden name="milestone_id" value={m.id} /><button className="sm" name="op" value="complete" aria-label={`Mark milestone done: ${m.description}`}>Done</button><button className="sm danger" name="op" value="delete" aria-label={`Delete milestone: ${m.description}`}>×</button></form>}</td></tr>
            ))}</tbody></table>
            {edit && (
              <form action={saveMilestone} style={{ marginTop: 8 }}>
                <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="poam_id" value={p.id} /><Hidden name="op" value="add" />
                <label className="f">Milestone<input name="description" required /></label>
                <div className="row"><label className="f">Due<input type="date" name="due_date" /></label><button className="auto" style={{ marginBottom: 10 }}>Add</button></div>
              </form>
            )}
          </div>
          <div className="card">
            <h2>Closure evidence</h2>
            {arts.map((a) => <div key={a.id} className="small"><a href={`/api/artifacts/${a.id}`}>{a.title}</a> <span className="mut">{fmtDate(a.uploaded_at)}</span></div>)}
            {history.length > 0 && <div className="small" style={{ marginTop: 8 }}><b>Closure decisions</b>{history.map((c) => <div key={c.id}>{fmtDate(c.decided_at)}: {c.status} by {c.decider ?? "—"} (requested by {c.requester}){c.decision_note ? ` — ${c.decision_note}` : ""}</div>)}</div>}
            {canWork && <form action={uploadArtifact} style={{ marginTop: 8 }}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="poam_id" value={p.id} /><Hidden name="category" value="POA&M Evidence" /><input type="file" name="file" aria-label="POA&M closure evidence files" multiple required style={{ marginBottom: 6 }} /><button className="sm">Upload</button></form>}
          </div>
          <OwnerPicker systemId={sys.id} back={back} kind="poam" poamId={p.id} ownerId={p.owner_id} canEdit={canWork} what="POA&M item" />
          <CollabLinks systemId={sys.id} recordType="poam" recordId={p.id} back={back} canPush={canWork} />
          <Discussion u={me} systemId={sys.id} entity="poam" record={String(p.id)} back={back} label={`POA&M #${p.id}`} />
        </div>
      </div>
    </>
  );
}
