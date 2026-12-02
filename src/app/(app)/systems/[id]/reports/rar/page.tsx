import { loadSystem } from "@/lib/page";
import { getSetting } from "@/lib/db";
import { highWater } from "@/lib/rmf";
import { risksFor, heatMap, LEVELS, acceptanceState, reviewDue, isHigh, type Risk } from "@/lib/risks";
import { posture } from "@/lib/conmon";
import { concerns } from "@/lib/conmon-core";
import { Heat } from "@/components/RiskRegister";
import { PrintButton } from "@/components/PrintButton";

export const metadata = { title: "Risk assessment report" };
export const dynamic = "force-dynamic";

const level = (r: Risk) => r.residual ?? r.risk;
const pre = { whiteSpace: "pre-wrap" } as const;

/**
 * Risk assessment report (RA-3, R-2): the system's risk register at the time of printing, set in the structure of a
 * NIST SP 800-30 Rev. 1 report: purpose and scope, the risk model, the results, and the conditions considered.
 */
export default async function Rar({ params }: { params: Promise<{ id: string }> }) {
  const { sys } = await loadSystem(params);
  const today = new Date().toISOString().slice(0, 10);
  const list = risksFor(sys.id);
  const open = list.filter((r) => r.status !== "Closed"), closed = list.filter((r) => r.status === "Closed");
  const counts = [...LEVELS].reverse().map((l) => [l, open.filter((r) => level(r) === l).length] as const);
  const high = open.filter((r) => isHigh(level(r)));
  const accepted = open.filter((r) => r.response === "Accept");
  const strategy = getSetting("risk_strategy") ?? "", tolerance = getSetting("risk_tolerance") ?? "";
  const cs = concerns(posture(sys.id));
  const impact = highWater(sys.conf, sys.integ, sys.avail);
  return (
    <div style={{ maxWidth: 960 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}><PrintButton /></div>
      <h2 className="doc-title">Risk Assessment Report</h2>
      <p><b>{sys.name}</b>{sys.acronym && ` (${sys.acronym})`} · prepared {today} · {impact ? `FIPS 199 ${impact}` : "not yet categorized"}{sys.ato_status ? ` · authorization: ${sys.ato_status}` : ""}</p>

      <h2>1. Executive summary</h2>
      <p>{open.length ? <>{open.length} open risk{open.length === 1 ? "" : "s"} are recorded for this system ({counts.filter(([, n]) => n).map(([l, n]) => `${n} ${l}`).join(", ")}, after any response where a residual level is set). {high.length ? `${high.length} ${high.length === 1 ? "is" : "are"} High or Very High.` : "None is High or Very High."} {accepted.length ? `${accepted.length} ${accepted.length === 1 ? "is" : "are"} to be accepted, ${accepted.filter((r) => ["Accepted", "Expiring"].includes(acceptanceState(r, today))).length} with a current acceptance.` : ""}</> : "No open risks are recorded for this system."}</p>
      {high.length > 0 && <ul>{high.map((r) => <li key={r.id}><b>{r.title}</b>: {level(r)}{r.response ? `, ${r.response.toLowerCase()}` : ""}{r.owner ? ` (owner ${r.owner})` : ""}.</li>)}</ul>}

      <h2>2. Purpose and scope</h2>
      <p>This report records the assessment of risk to organizational operations, assets and individuals from the operation of {sys.name} (RA-3), as input to the authorization decision (RMF task R-2) and to continuous monitoring. It covers the system within its authorization boundary.</p>
      {sys.description && <><h3>System description</h3><p style={pre}>{sys.description}</p></>}
      {sys.mission && <><h3>Mission</h3><p style={pre}>{sys.mission}</p></>}
      {sys.boundary && <><h3>Authorization boundary</h3><p style={pre}>{sys.boundary}</p></>}
      <p className="small">Security categorization: confidentiality {sys.conf ?? "—"}, integrity {sys.integ ?? "—"}, availability {sys.avail ?? "—"}.</p>

      <h2>3. Risk model and approach</h2>
      <p>Risks are assessed qualitatively with NIST SP 800-30 Rev. 1. Each risk names a threat source (adversarial, accidental, structural or environmental) and threat event, and the vulnerability or predisposing condition it would exploit. The likelihood that the event results in adverse impact and the level of that impact are rated Very Low to Very High, and the level of risk follows from both (SP 800-30 Table I-2). A residual level is rated after the response where one is set.</p>
      <p>Responses are accept, avoid, mitigate, share or transfer. An accepted risk needs the authorizing official&apos;s acceptance with a rationale, for at most a year. Risks are reviewed at least yearly, and High or Very High risks every 90 days.</p>
      {(strategy || tolerance) && <>
        <h3>Organizational risk management strategy (PM-9)</h3>
        {strategy && <p style={pre}>{strategy}</p>}
        {tolerance && <p style={pre}><b>Risk tolerance:</b> {tolerance}</p>}
      </>}

      <h2>4. Results</h2>
      <div className="grid g2" style={{ marginBottom: 12 }}>
        <Heat title="Inherent risk" grid={heatMap(open)} />
        <Heat title="Residual risk (after response)" grid={heatMap(open.map((r) => ({ likelihood: r.residual_likelihood ?? r.likelihood, impact: r.residual_impact ?? r.impact })))} />
      </div>
      {open.length ? (
        <div className="tx"><table className="small">
          <thead><tr><th scope="col">Risk</th><th scope="col">Threat and vulnerability</th><th scope="col">Likelihood, impact, risk</th><th scope="col">Response</th><th scope="col">Residual</th><th scope="col">Acceptance and review</th></tr></thead>
          <tbody>{open.map((r) => {
            const acc = acceptanceState(r, today);
            return (
              <tr key={r.id}>
                <td><b>{r.title}</b>{r.owner && <div className="mut">Owner: {r.owner}</div>}{r.controls && <div className="mut">Controls: {r.controls}</div>}{r.poam_id && <div className="mut">POA&amp;M #{r.poam_id}</div>}</td>
                <td style={pre}>{r.threat_type && <div><i>{r.threat_type}</i></div>}{r.threat}{r.vulnerability && <div style={{ marginTop: 4 }}><i>Vulnerability:</i> {r.vulnerability}</div>}</td>
                <td className="nowrap">{r.likelihood} × {r.impact}<div><b>{r.risk}</b></div></td>
                <td style={pre}><b>{r.response}</b>{r.response_plan && <div>{r.response_plan}</div>}</td>
                <td className="nowrap">{r.residual ? <>{r.residual_likelihood} × {r.residual_impact}<div><b>{r.residual}</b></div></> : <span className="mut">Not rated</span>}</td>
                <td>{acc === "None" ? (r.response === "Accept" ? "Awaiting acceptance" : "—") : <>{acc === "Expired" ? "Expired" : "Accepted"} by {r.accepter ?? "the AO"}{r.accepted_at && ` on ${r.accepted_at.slice(0, 10)}`}{r.acceptance_expires && `, until ${r.acceptance_expires}`}{r.acceptance_rationale && <div className="mut" style={pre}>{r.acceptance_rationale}</div>}</>}
                  <div className="mut">Review due {reviewDue(r)}{r.reviewed_at ? ` (last ${r.reviewed_at.slice(0, 10)})` : ""}</div></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      ) : <p>No open risks are recorded in the risk register.</p>}
      {closed.length > 0 && <p className="small">Closed risks ({closed.length}): {closed.map((r) => r.title).join("; ")}.</p>}

      <h2>5. Conditions considered</h2>
      <p>The system&apos;s current security posture on {today}, from its scans, STIG checklists, POA&amp;M, supply chain, cryptography, directives and other records. Each condition should be reflected in a risk above or in the POA&amp;M.</p>
      {cs.length ? <ul>{cs.map((c, i) => <li key={i}><b>{c.level === "red" ? "Act now" : "Watch"}:</b> {c.text}.</li>)}</ul> : <p>No conditions are flagged.</p>}

      <h2>6. Review</h2>
      <table className="small" style={{ maxWidth: 640 }}>
        <tbody>
          <tr><th scope="row" style={{ width: 180 }}>Prepared by</th><td style={{ height: 36 }} /></tr>
          <tr><th scope="row">Reviewed by (ISSM)</th><td style={{ height: 36 }} /></tr>
          <tr><th scope="row">Date</th><td style={{ height: 36 }} /></tr>
        </tbody>
      </table>
    </div>
  );
}
