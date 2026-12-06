import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all, get, getSetting } from "@/lib/db";
import { overallImpact, baselineName } from "@/lib/systems";
import { revName } from "@/lib/rev";
import { roleName } from "@/lib/rmf";
import { providersFor } from "@/lib/crm";
import { DECISION_NAMES, poamAt, acceptedAt, validity, fingerprint, conditionList, type DecisionRecord } from "@/lib/decision-core";
import { PrintButton } from "@/components/PrintButton";

export const metadata = { title: "Authorization decision" };

type Auth = DecisionRecord & { created_at: string; ao: string | null; ao_email: string | null; workflow_id: number | null };

export default async function AuthorizationDecision({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const sp = await searchParams;
  const list = all<{ id: number; decision: string; decision_date: string }>("SELECT id, decision, decision_date FROM authorizations WHERE system_id = ? ORDER BY decision_date DESC, id DESC", sys.id);
  const did = Number(sp.d) || list[0]?.id;
  const a = did ? get<Auth>("SELECT a.*, u.display_name AS ao, u.email AS ao_email FROM authorizations a LEFT JOIN users u ON u.id = a.decided_by WHERE a.id = ? AND a.system_id = ?", did, sys.id) : undefined;
  if (!a) return <div className="card empty">No authorization decision has been recorded for this system. The AO records it on the Authorize step.</div>;

  const org = getSetting("org_name") ?? "";
  const banner = getSetting("classification_banner") || "";
  const date = a.decision_date.slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const impact = overallImpact(sys);
  const v = validity(a.termination_date, today);
  const conditions = conditionList(a.conditions);
  const poams = poamAt(all<{ severity: string; created_at: string; completed_at: string | null }>("SELECT severity, created_at, completed_at FROM poam_items WHERE system_id = ?", sys.id), date);
  const risks = acceptedAt(all<{ title: string; residual: string | null; risk: string; accepted_at: string | null; acceptance_expires: string | null }>("SELECT title, residual, risk, accepted_at, acceptance_expires FROM risk_assessments WHERE system_id = ?", sys.id), date);
  const poamAccepted = acceptedAt(all<{ id: number; weakness: string; severity: string; accepted_at: string | null; acceptance_expires: string | null }>("SELECT id, weakness, severity, accepted_at, acceptance_expires FROM poam_items WHERE system_id = ? AND status = 'Risk Accepted'", sys.id), date);
  const reviews = a.workflow_id ? all<{ role: string | null; action: string; at: string; name: string | null; comment: string }>("SELECT e.role, e.action, e.at, u.display_name AS name, e.comment FROM workflow_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.workflow_id = ? ORDER BY e.id", a.workflow_id) : [];
  const internal = all<{ name: string; n: number }>("SELECT s.name, COUNT(*) AS n FROM system_controls sc JOIN systems s ON s.id = sc.inherited_from WHERE sc.system_id = ? AND sc.included = 1 GROUP BY s.id ORDER BY s.name", sys.id);
  const external = providersFor(sys.id).filter((p) => p.controls > 0);
  const fp = fingerprint(a);
  const denied = a.decision === "DATO";
  const mark = banner && <div className="small" style={{ textAlign: "center", fontWeight: 700, letterSpacing: ".04em" }}>{banner}</div>;
  const cell = { padding: "3px 10px 3px 0", verticalAlign: "top" as const };

  return (
    <div style={{ maxWidth: 860 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}>
        <PrintButton />
        {list.length > 1 && <span className="small">Other decisions: {list.filter((x) => x.id !== a.id).map((x) => <Link key={x.id} href={`?d=${x.id}`} style={{ marginRight: 8 }}>{x.decision} {x.decision_date.slice(0, 10)}</Link>)}</span>}
        <span className="small mut">As of today: {v.state}{v.days != null && v.state === "In force" ? `, ${v.days} days remaining` : v.days != null ? `, ${-v.days} days ago` : ""}.</span>
      </div>
      <div className="card">
        {mark}
        <p className="small" style={{ textAlign: "right" }}>{date}</p>
        <p className="small"><b>MEMORANDUM FOR RECORD</b>{org && <><br />{org}</>}</p>
        <p className="small"><b>SUBJECT:</b> {DECISION_NAMES[a.decision] ?? a.decision} for {sys.name}{sys.acronym ? ` (${sys.acronym})` : ""}</p>
        <p className="small">References: (a) NIST SP 800-37 Rev. 2, Risk Management Framework, task R-4 (Authorization Decision); (b) DoDI 8510.01, Risk Management Framework for DoD Systems.</p>

        <h2>1. Decision</h2>
        <p>
          {denied
            ? <>I have reviewed the authorization package for {sys.name} and have determined that the risk to organizational operations, organizational assets, individuals, other organizations and the Nation from operating the system is <b>not acceptable</b>. Authorization to operate is <b>denied</b>.</>
            : <>I have reviewed the authorization package for {sys.name}, including the security and privacy plans, the assessment results and the plan of action and milestones. I have determined that the residual risk to organizational operations, organizational assets, individuals, other organizations and the Nation is <b>{a.risk_level || "as stated"}</b> and is acceptable{a.decision === "ATO with Conditions" ? <>, subject to the conditions below</> : null}. The system is granted an <b>{DECISION_NAMES[a.decision] ?? a.decision}</b>.</>}
        </p>
        <div className="tx"><table className="small"><tbody>
          <tr><th scope="row" style={cell}>Decision</th><td style={cell}>{DECISION_NAMES[a.decision] ?? a.decision}</td></tr>
          <tr><th scope="row" style={cell}>Decision date</th><td style={cell}>{date}</td></tr>
          {!denied && <tr><th scope="row" style={cell}>Authorization termination date</th><td style={cell}>{a.termination_date ?? "—"}</td></tr>}
          <tr><th scope="row" style={cell}>Residual risk level</th><td style={cell}>{a.risk_level || "—"}</td></tr>
        </tbody></table></div>

        {conditions.length > 0 && (<><h2>2. Conditions</h2><ol className="small">{conditions.map((c, i) => <li key={i} style={{ marginBottom: 4 }}>{c}</li>)}</ol><p className="small">Failure to meet these conditions may result in the authorization being revoked.</p></>)}

        <h2>{conditions.length ? 3 : 2}. System</h2>
        <div className="tx"><table className="small"><tbody>
          <tr><th scope="row" style={cell}>System</th><td style={cell}>{sys.name}{sys.acronym ? ` (${sys.acronym})` : ""}{sys.emass_system_id ? ` · eMASS ID ${sys.emass_system_id}` : ""}</td></tr>
          <tr><th scope="row" style={cell}>Type</th><td style={cell}>{sys.system_type}{sys.is_ccp ? " · common control provider" : ""}</td></tr>
          <tr><th scope="row" style={cell}>Security categorization (FIPS 199)</th><td style={cell}>Confidentiality {sys.conf ?? "—"}, Integrity {sys.integ ?? "—"}, Availability {sys.avail ?? "—"}; overall {impact ?? "not categorized"}</td></tr>
          <tr><th scope="row" style={cell}>Control baseline</th><td style={cell}>{revName(sys.control_rev)} · {baselineName(sys.baseline)}</td></tr>
          {(internal.length > 0 || external.length > 0) && <tr><th scope="row" style={cell}>Inherited controls</th><td style={cell}>{[...internal.map((p) => `${p.name} (${p.n} controls)`), ...external.map((p) => `${p.name}${p.authorization ? `, ${p.authorization}` : ""} (${p.controls} controls)`)].join("; ")}</td></tr>}
        </tbody></table></div>

        <h2>{conditions.length ? 4 : 3}. Risk at the time of the decision</h2>
        <p className="small">Plan of action and milestones: <b>{poams.total}</b> item(s) open on {date}{poams.total ? ` (${(["Very High", "High", "Moderate", "Low", "Very Low"] as const).filter((s) => poams.by[s]).map((s) => `${poams.by[s]} ${s}`).join(", ")})` : ""}. Counted from each item&apos;s opening and completion dates.</p>
        {risks.length > 0 && <><p className="small">Risk acceptances in force on {date}:</p><ul className="small">{risks.map((r, i) => <li key={i}>{r.title}: {r.residual ?? r.risk}, accepted until {r.acceptance_expires}</li>)}</ul></>}
        {poamAccepted.length > 0 && <><p className="small">POA&amp;M items risk accepted and in force on {date}:</p><ul className="small">{poamAccepted.map((p) => <li key={p.id}>#{p.id} {p.weakness} ({p.severity}), accepted until {p.acceptance_expires ?? "no expiry set"}</li>)}</ul></>}
        {a.rationale && <><p className="small"><b>Rationale:</b></p><p className="small" style={{ whiteSpace: "pre-wrap" }}>{a.rationale}</p></>}
        {!denied && <p className="small">The system owner will keep the system under continuous monitoring in line with its strategy, report its security status to me monthly, and tell me of any significant change before it is made. A significant change, or a material increase in risk, may require reauthorization before the termination date.</p>}

        {reviews.length > 0 && (<>
          <h2>{conditions.length ? 5 : 4}. Review of the package</h2>
          <div className="tx"><table className="small"><thead><tr><th scope="col" style={cell}>Stage</th><th scope="col" style={cell}>Action</th><th scope="col" style={cell}>By</th><th scope="col" style={cell}>Date</th></tr></thead>
            <tbody>{reviews.map((r, i) => <tr key={i}><td style={cell}>{r.role ? roleName(r.role) : r.action === "Submitted" ? "Submission" : "—"}</td><td style={cell}>{r.action}</td><td style={cell}>{r.name ?? "—"}</td><td style={cell}>{r.at.slice(0, 10)}</td></tr>)}</tbody></table></div>
        </>)}

        <div style={{ marginTop: 36 }}>
          <div style={{ borderTop: "1px solid currentColor", width: 320, paddingTop: 4 }} className="small">
            <b>{a.ao ?? "Authorizing Official"}</b><br />Authorizing Official{a.ao_email ? <><br />{a.ao_email}</> : null}
          </div>
        </div>
        <p className="small mut" style={{ marginTop: 18 }}>
          Recorded in RAMP on {a.created_at.slice(0, 16)} UTC by {a.ao ?? "the AO"} (decision record {a.id}). Record fingerprint (SHA-256): <span className="mono" style={{ overflowWrap: "anywhere" }}>{fp}</span>. The same decision opens this page with the same fingerprint, so a printed copy can be checked against the record; any change to the decision, dates, conditions or rationale changes it.
        </p>
        {mark}
      </div>
    </div>
  );
}
