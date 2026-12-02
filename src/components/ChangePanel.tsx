import Link from "next/link";
import { changeAction } from "@/app/actions";
import { decisionProblem, implementProblem, deciderRoles, needsAo, nextStep, emergencyOverdue, affectedControls, IMPACTS, EMERGENCY_DAYS, type ChangeRow } from "@/lib/changes";
import { controlAcronym } from "@/lib/emass-core";
import { Back, Chip, Hidden, fmtDate, KeyedSelect } from "@/components/ui";
import { frRelevant } from "@/lib/fedramp26";
import { parseScn, scnSchedule, SCN_TYPES, SCN_TYPE_NOTE } from "@/lib/fedramp-scn-core";

const SCN_TONE: Record<string, string> = { Sent: "ok", Overdue: "bad", Due: "warn", Waiting: "", Retroactive: "warn" };

type Can = (roles: string[]) => boolean;

export function ChangePanel({ sysId, c, back, can, userId, sod }: { sysId: number; c: ChangeRow; back: string; can: Can; userId: number; sod: boolean }) {
  const today = new Date().toISOString().slice(0, 10);
  const editor = can(["SO", "ISSM", "ISSO", "CCP", "PO"]);
  const analyzable = ["Proposed", "Analyzed"].includes(c.status) || (!!c.emergency && c.status === "Implemented" && !c.decided_at);
  const decideBlock = decisionProblem(c, userId, can([...deciderRoles(c)]), sod);
  const decidable = c.status === "Analyzed" || (!!c.emergency && c.status === "Implemented" && !c.decided_at);
  const F = ({ op, children }: { op?: string; children: React.ReactNode }) => <form action={changeAction} style={{ marginTop: 8 }}><Back to={back} /><Hidden name="system_id" value={sysId} /><Hidden name="change_id" value={c.id} />{op && <Hidden name="op" value={op} />}{children}</form>;
  const ctrls = affectedControls(c.affected_controls);
  const fr = frRelevant(sysId).show;
  const scn = parseScn(c.scn);
  const sched = fr ? scnSchedule(scn, { implemented_at: c.implemented_at, verified_at: c.verified_at, emergency: !!c.emergency }, today) : [];
  return (
    <div className="card" id="change">
      <h2>Change #{c.id}: {c.title} <Chip v={c.status} tone={c.status === "Rejected" ? "bad" : c.status === "Verified" ? "ok" : "info"} />{!!c.emergency && <> <Chip v="Emergency" tone="warn" /></>}{!!c.reauth_required && <> <Chip v="Reauthorization" tone="bad" /></>}</h2>
      <p className="small mut">Requested {fmtDate(c.created_at)} by {c.requester ?? "—"}. {nextStep(c) && <>Next: <b>{nextStep(c)}</b>.</>} <Link href={`/systems/${sysId}/reports/sia?change=${c.id}`}>Print the security impact analysis</Link> · <Link href={back.split("?")[0]}>Close</Link></p>
      {emergencyOverdue(c, today) && <p className="small" style={{ color: "var(--bad)" }}>This emergency change was implemented more than {EMERGENCY_DAYS} days ago and has not been approved.</p>}
      {c.description && <p className="small" style={{ whiteSpace: "pre-wrap" }}>{c.description}</p>}

      <h3>Security impact analysis (CM-4)</h3>
      {c.analyzed_at ? (
        <div className="small"><Chip v={`${c.security_impact} impact`} tone={c.security_impact === "High" ? "bad" : c.security_impact === "Moderate" ? "warn" : undefined} /> by {c.analyst} on {fmtDate(c.analyzed_at)}
          <p style={{ whiteSpace: "pre-wrap" }}>{c.analysis}</p>
          {ctrls.length > 0 && <p>Affected controls: {ctrls.map(controlAcronym).join(", ")}</p>}
        </div>
      ) : <p className="small mut">Not analyzed yet.</p>}
      {analyzable && can(["SO", "ISSM", "ISSO", "CCP", "PO", "SCA"]) && (
        <details open={!c.analyzed_at}><summary className="small">{c.analyzed_at ? "Revise the analysis" : "Record the analysis"}</summary>
          <F op="analyze">
            <div className="row">
              <label className="f">Security impact<KeyedSelect name="security_impact" defaultValue={IMPACTS.includes(c.security_impact as never) ? c.security_impact : "Low"}>{IMPACTS.map((i) => <option key={i}>{i}</option>)}</KeyedSelect></label>
              <label className="f" style={{ flex: 2 }}>Affected controls<input name="affected_controls" defaultValue={c.affected_controls} placeholder="CM-2, SC-7(4)" /></label>
            </div>
            <label className="f">Analysis<textarea name="analysis" required minLength={20} defaultValue={c.analysis} placeholder="What the change touches, which controls and how, new risks, and how they are handled" /></label>
            <label className="chk"><input type="checkbox" name="reauth_required" defaultChecked={!!c.reauth_required} /> <span>Significant change: reauthorization required (M-4, M-6). The AO then decides the change.</span></label>
            <button className="sm">Save analysis</button>
          </F>
        </details>
      )}

      <h3>Decision (CM-3)</h3>
      {c.decided_at ? <p className="small"><Chip v={c.status === "Rejected" ? "Rejected" : "Approved"} tone={c.status === "Rejected" ? "bad" : "ok"} /> by {c.decider} on {fmtDate(c.decided_at)}{c.decision_note && <> — {c.decision_note}</>}</p>
        : <p className="small mut">{decidable ? `Waiting for the ${needsAo(c) ? "AO or AODR (High impact or reauthorization)" : "change board: ISSM or system owner"}.` : "After the analysis."}</p>}
      {decidable && !decideBlock && (
        <F>
          <label className="f">Note (required to reject)<input name="note" placeholder="Conditions, or the reason for rejecting" /></label>
          <div className="actions"><button className="pri sm" name="op" value="approve">Approve</button><button className="sm danger" name="op" value="reject">Reject</button></div>
        </F>
      )}
      {decidable && decideBlock && (can(["ISSM", "SO", "AO", "AODR"])) && <p className="small mut">{decideBlock}</p>}

      <h3>Implementation and verification</h3>
      <p className="small">{c.implemented_at ? <>Implemented {fmtDate(c.implemented_at)} by {c.implementer}.{ctrls.length > 0 && " Affected controls were queued for reassessment on the Monitor step."}</> : <span className="mut">Not implemented.</span>}{c.verified_at && <> Verified {fmtDate(c.verified_at)} by {c.verifier}.</>}</p>
      {editor && !implementProblem(c) && !c.implemented_at && <F op="implement"><button className="sm">{c.emergency && c.status !== "Approved" ? "Record as implemented (emergency, before approval)" : "Record as implemented"}</button></F>}
      {c.status === "Implemented" && !(c.emergency && !c.decided_at) && can(["ISSM", "ISSO", "SCA"]) && (
        <F op="verify"><div className="row"><label className="f" style={{ flex: 3 }}>Verification note<input name="note" placeholder="Made as approved; affected controls checked" /></label><button className="auto sm" style={{ marginBottom: 10 }}>Verify</button></div></F>
      )}

      {fr && <>
        <h3>FedRAMP significant change (SCN)</h3>
        {scn.type ? <p className="small"><Chip v={scn.type} tone={scn.type === "Transformative" || scn.type === "Certification class change" ? "warn" : "info"} /> {SCN_TYPE_NOTE[scn.type]}{scn.explanation && <span className="mut"> Why: {scn.explanation}</span>}</p>
          : <p className="small mut">Not evaluated yet. Every potential significant change is evaluated for its type (SCN-CSO-EVA).</p>}
        {sched.length > 0 && <table className="small"><thead><tr><th scope="col">Notice</th><th scope="col">Due</th><th scope="col">State</th>{editor && <th scope="col">Sent on</th>}</tr></thead>
          <tbody>{sched.map((n) => <tr key={n.key}><th scope="row" style={{ fontWeight: 400 }}>{n.label} <span className="mono mut">{n.rule}</span></th><td>{n.due ?? "—"}</td><td><Chip v={n.state} tone={SCN_TONE[n.state]} />{n.note && <div className="mut">{n.note}</div>}</td>
            {editor && <td><F op="scn_sent"><Hidden name="notice" value={n.key} /><div className="row"><input type="date" name="date" defaultValue={n.sent ?? ""} aria-label={`${n.label}: date sent`} /><button className="sm auto">Save</button></div></F></td>}</tr>)}</tbody></table>}
        {sched.length > 0 && <p className="small mut">Business days are Monday to Friday without the federal holidays of 5 U.S.C. 6103; the rules don&apos;t define them further. <Link href={`/systems/${sysId}/reports/scn?change=${c.id}`}>Print the notification</Link> · <a href={`/api/systems/${sysId}/changes/${c.id}/scn`}>Download JSON</a></p>}
        {editor && <details open={!scn.type}><summary className="small">{scn.type ? "Edit the evaluation and notification details" : "Evaluate the change"}</summary>
          <F op="scn">
            <div className="row">
              <label className="f">Type<KeyedSelect name="scn_type" defaultValue={scn.type}><option value="">— not evaluated</option>{SCN_TYPES.map((t) => <option key={t}>{t}</option>)}</KeyedSelect></label>
              <label className="f" style={{ flex: 3 }}>Why this type<input name="scn_explanation" defaultValue={scn.explanation} placeholder="Explanation of the categorization (SCN-CSO-INF)" /></label>
            </div>
            <label className="f">Reason for the change<textarea name="scn_reason" rows={2} defaultValue={scn.reason} /></label>
            <label className="f">Customer impact<textarea name="scn_customer_impact" rows={2} defaultValue={scn.customerImpact} placeholder="Changes to services and to customers' configuration responsibilities" /></label>
            <label className="f">Plan and timeline<textarea name="scn_plan" rows={2} defaultValue={scn.plan} placeholder="Including verification, assessment or validation of the affected KSIs or controls" /></label>
            <div className="row">
              <label className="f">Planned start<input type="date" name="scn_start" defaultValue={scn.plannedStart ?? ""} /></label>
              <label className="f">Planned completion<input type="date" name="scn_end" defaultValue={scn.plannedCompletion ?? ""} /></label>
              <label className="f">Assessor (if any)<input name="scn_assessor" defaultValue={scn.assessor} /></label>
              <label className="f">Related vulnerability (if any)<input name="scn_vuln" defaultValue={scn.relatedVulnerability} placeholder="CVE or description" /></label>
            </div>
            <label className="f">New risks or vulnerabilities from the change<textarea name="scn_new_risks" rows={2} defaultValue={scn.newRisks} placeholder="For the notices after finishing (SCN-ADP-NTF, SCN-TRF-NAV)" /></label>
            <label className="f">Approver (name and title)<input name="scn_approver" defaultValue={scn.approver || (c.decider ?? "")} /></label>
            <button className="sm">Save evaluation</button>
          </F>
        </details>}
      </>}
    </div>
  );
}
