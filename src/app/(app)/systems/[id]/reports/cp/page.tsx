import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { highWater, roleName } from "@/lib/rmf";
import { profile, functions, tests, gaps, hoursText as hours, recoveredText } from "@/lib/contingency";
import { registrationPicture } from "@/lib/registration";
import { PrintButton } from "@/components/PrintButton";

export const metadata = { title: "Contingency plan summary" };
export const dynamic = "force-dynamic";

const pre = { whiteSpace: "pre-wrap" } as const;

/**
 * Information system contingency plan summary (CP-2), in the order of an SP 800-34 Rev. 1 plan: plan information,
 * the system and its availability impact, the business impact analysis, the recovery strategy, recovery procedures,
 * roles, tests (CP-4) and open gaps. It summarizes the Contingency tab; the approved plan itself stays the authority.
 */
export default async function ContingencyPlan({ params }: { params: Promise<{ id: string }> }) {
  const { sys } = await loadSystem(params);
  const p = profile(sys.id), fs = functions(sys.id), ts = tests(sys.id), gs = gaps(sys.id);
  const team = all<{ role: string; who: string }>("SELECT DISTINCT r.role, u.display_name AS who FROM effective_roles r JOIN users u ON u.id = r.user_id WHERE r.system_id = ? AND u.active = 1 AND r.role IN ('SO','ISSM','ISSO') ORDER BY CASE r.role WHEN 'SO' THEN 0 WHEN 'ISSM' THEN 1 ELSE 2 END, u.display_name", sys.id);
  const impact = highWater(sys.conf, sys.integ, sys.avail);
  const reg = registrationPicture(sys.id).reg;
  return (
    <div style={{ maxWidth: 960 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}><PrintButton /></div>
      <h2 className="doc-title">Information System Contingency Plan Summary</h2>
      <p><b>{sys.name}</b>{sys.acronym && ` (${sys.acronym})`} · availability impact {sys.avail ?? "not set"} · {impact ? `FIPS 199 ${impact}` : "not yet categorized"}</p>

      <h2>1. Plan information</h2>
      <p>{p?.plan_title ? <>Plan document: <b>{p.plan_title}</b>{p.plan_version && `, version ${p.plan_version}`}.</> : "No plan document is linked."} {p?.plan_approved_on ? `Approved ${p.plan_approved_on}.` : "No approval date is recorded."}</p>
      <p className="small">This summary is drawn from the system&apos;s Contingency tab. The approved plan document remains the authority.</p>

      <h2>2. System</h2>
      {sys.description ? <p style={pre}>{sys.description}</p> : <p className="mut">No description recorded.</p>}
      {sys.mission && <><h3>Mission</h3><p style={pre}>{sys.mission}</p></>}
      <p className="small">Mission criticality: {reg.mission_criticality || "not recorded"}. High value asset: {reg.hva ? `yes${reg.hva_id ? ` (${reg.hva_id})` : ""}` : "no"}.</p>

      <h2>3. Business impact analysis</h2>
      {fs.length ? <div className="tx"><table className="small"><thead><tr><th scope="col">Priority</th><th scope="col">Mission function</th><th scope="col">Maximum tolerable downtime</th><th scope="col">Recovery time objective</th><th scope="col">Recovery point objective</th><th scope="col">Dependencies</th></tr></thead>
        <tbody>{fs.map((f) => <tr key={f.id}><td>{f.priority}</td><td>{f.name}</td><td>{hours(f.mtd_hours)}</td><td>{hours(f.rto_hours)}</td><td>{hours(f.rpo_hours)}</td><td style={pre}>{f.dependencies}</td></tr>)}</tbody></table></div>
        : <p className="mut">No mission functions recorded.</p>}

      <h2>4. Recovery strategy</h2>
      <table className="small" style={{ maxWidth: 820 }}>
        <tbody>
          <tr><th scope="row" style={{ width: 240 }}>Alternate storage site (CP-6)</th><td style={pre}>{p?.alt_storage || "Not recorded"}</td></tr>
          <tr><th scope="row">Alternate processing site (CP-7)</th><td style={pre}>{p?.alt_processing || "Not recorded"}</td></tr>
          <tr><th scope="row">Telecommunications (CP-8)</th><td style={pre}>{p?.telecom || "Not recorded"}</td></tr>
          <tr><th scope="row">Backup frequency (CP-9)</th><td style={pre}>{p?.backup_frequency || "Not recorded"}</td></tr>
          <tr><th scope="row">Where backups are kept (CP-9)</th><td style={pre}>{p?.backup_location || "Not recorded"}</td></tr>
        </tbody>
      </table>
      {p?.notes && <p className="small" style={pre}>{p.notes}</p>}

      <h2>5. Recovery procedures</h2>
      {fs.some((f) => f.procedure) ? fs.filter((f) => f.procedure).map((f) => <div key={f.id}><h3>{f.name}</h3><p style={pre}>{f.procedure}</p></div>) : <p className="mut">No recovery procedures recorded.</p>}

      <h2>6. Roles</h2>
      {team.length ? <ul>{team.map((t, i) => <li key={i}>{roleName(t.role)}: {t.who}</li>)}</ul> : <p className="mut">No system roles assigned.</p>}

      <h2>7. Tests and exercises (CP-4)</h2>
      {ts.length ? <div className="tx"><table className="small"><thead><tr><th scope="col">Date</th><th scope="col">Kind</th><th scope="col">Scenario</th><th scope="col">Result</th><th scope="col">Findings</th></tr></thead>
        <tbody>{ts.map((t) => <tr key={t.id}><td className="nowrap">{t.test_date}</td><td>{t.kind}</td><td style={pre}>{t.scenario}</td><td>{t.result ?? "Not measured"}{recoveredText(t.outcomes) && <div className="mut">{recoveredText(t.outcomes)}</div>}</td><td style={pre}>{t.findings}</td></tr>)}</tbody></table></div>
        : <p className="mut">No tests or exercises recorded.</p>}

      <h2>8. Open gaps</h2>
      {gs.length ? <ul>{gs.map((g, i) => <li key={i}><b>{g.control}:</b> {g.text}</li>)}</ul> : <p>No gaps found in the contingency record.</p>}

      <h2>9. Approval</h2>
      <table className="small" style={{ maxWidth: 640 }}>
        <tbody>
          <tr><th scope="row" style={{ width: 220 }}>System owner</th><td style={{ height: 36 }} /></tr>
          <tr><th scope="row">Date</th><td style={{ height: 36 }} /></tr>
        </tbody>
      </table>
    </div>
  );
}
