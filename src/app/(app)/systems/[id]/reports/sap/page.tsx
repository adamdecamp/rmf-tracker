import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all, get } from "@/lib/db";
import { bareId } from "@/lib/rev";
import { highWater, roleName } from "@/lib/rmf";
import { PrintButton } from "@/components/PrintButton";
import { systemControls } from "@/lib/systems";
import { agencyMarksFor } from "@/lib/agency-frequency";
import { dueBy, nextDue } from "@/lib/assess-schedule-core";

import { owningRolesOf, independenceText } from "@/lib/appointments";
export const metadata = { title: "Security assessment plan" };
export const dynamic = "force-dynamic";

type A = { id: number; name: string; kind: string; status: string; start_date: string | null; end_date: string | null; scope: string; methodology: string; control_ids: string; independent: number; assessor: string | null; assessor_id: number | null };
const pre = { whiteSpace: "pre-wrap" } as const;

/** Security assessment plan (RMF task A-2): what will be assessed, how, when and by whom, with the plan's approval. */
export default async function Sap({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const sp = await searchParams;
  const list = all<{ id: number; name: string }>("SELECT id, name FROM assessments WHERE system_id = ? ORDER BY id DESC", sys.id);
  const aid = Number(sp.a ?? sp.assessment) || list[0]?.id;
  const a = aid ? get<A>("SELECT a.*, u.display_name AS assessor FROM assessments a LEFT JOIN users u ON u.id = a.assessor_id WHERE a.id = ? AND a.system_id = ?", aid, sys.id) : undefined;
  if (!a) return <div className="card empty">No assessments yet. Plan one on the Assess step.</div>;
  const ids = JSON.parse(a.control_ids) as string[];
  const controls = ids.length ? all<{ id: string; label: string; title: string; family_id: string; objectives: string }>(`SELECT id, label, title, family_id, objectives FROM controls WHERE id IN (${ids.map(() => "?").join(",")}) ORDER BY family_id, sort_id`, ...ids) : [];
  const families = [...new Set(controls.map((c) => c.family_id.toUpperCase()))];
  const wf = get<{ id: number; status: string; submitted_at: string }>("SELECT id, status, submitted_at FROM workflows WHERE system_id = ? AND kind = 'sap' ORDER BY id DESC LIMIT 1", sys.id);
  const events = wf ? all<{ role: string | null; action: string; who: string | null; comment: string; at: string }>("SELECT e.role, e.action, u.display_name AS who, e.comment, e.at FROM workflow_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.workflow_id = ? ORDER BY e.id", wf.id) : [];
  const team = all<{ role: string; who: string }>("SELECT DISTINCT r.role, u.display_name AS who FROM effective_roles r JOIN users u ON u.id = r.user_id WHERE r.system_id = ? AND u.active = 1 AND r.role IN ('SO','ISSM','ISSO','SCA','AO') ORDER BY CASE r.role WHEN 'AO' THEN 0 WHEN 'SCA' THEN 1 WHEN 'ISSM' THEN 2 WHEN 'ISSO' THEN 3 ELSE 4 END, u.display_name", sys.id);
  const impact = highWater(sys.conf, sys.integ, sys.avail);
  // Each control's frequency and when it is next due; on a CMS ARS or DHS 4300A baseline, the agency's frequency too.
  const sc = systemControls(sys.id), byId = new Map(sc.map((r) => [r.control_id, r]));
  const am = agencyMarksFor(sys, ids);
  const inScope = new Set(ids);
  const dueOutside = a.end_date ? dueBy(sc, a.end_date).filter((r) => !inScope.has(r.control_id)) : [];
  return (
    <div style={{ maxWidth: 960 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}>
        <PrintButton />
        {list.length > 1 && <span className="small">Other assessments: {list.filter((x) => x.id !== a.id).map((x) => <Link key={x.id} href={`?a=${x.id}`} style={{ marginRight: 8 }}>{x.name}</Link>)}</span>}
      </div>
      <h2 className="doc-title">Security Assessment Plan</h2>
      <p><b>{sys.name}</b>{sys.acronym && ` (${sys.acronym})`} · {a.name} · {a.kind} assessment · {impact ? `FIPS 199 ${impact}` : "not yet categorized"}</p>

      <h2>1. Plan approval (RMF task A-2)</h2>
      {wf ? <>
        <p>Status: <b>{wf.status}</b>, submitted {wf.submitted_at.slice(0, 10)}.</p>
        {events.length > 0 && <div className="tx"><table className="small"><thead><tr><th scope="col">Date</th><th scope="col">Action</th><th scope="col">By</th><th scope="col">Comment</th></tr></thead>
          <tbody>{events.map((e, i) => <tr key={i}><td className="nowrap">{e.at.slice(0, 10)}</td><td>{e.action}{e.role && ` (${e.role})`}</td><td>{e.who ?? "—"}</td><td style={pre}>{e.comment}</td></tr>)}</tbody></table></div>}
      </> : <p>Not yet submitted for SCA and AO approval.</p>}

      <h2>2. Assessment team and schedule</h2>
      <p>Assessor: {a.assessor ?? "not assigned"}{independenceText(a.independent, owningRolesOf(sys.id, a.assessor_id)) || " (not independent)"}. Schedule: {a.start_date ?? "start not set"} to {a.end_date ?? "end not set"}. Status: {a.status}.</p>
      {team.length > 0 && <p className="small">System roles: {team.map((t) => `${roleName(t.role)}: ${t.who}`).join("; ")}.</p>}

      <h2>3. Scope</h2>
      {a.scope ? <p style={pre}>{a.scope}</p> : <p className="mut">No scope statement recorded.</p>}
      {sys.boundary && <><h3>Authorization boundary</h3><p style={pre}>{sys.boundary}</p></>}
      <p className="small">{controls.length} control(s) and {controls.reduce((n, c) => n + (JSON.parse(c.objectives || "[]") as unknown[]).length, 0)} SP 800-53A objective(s) in scope across {families.length} famil{families.length === 1 ? "y" : "ies"}{families.length ? `: ${families.join(", ")}` : ""}.</p>

      <h2>4. Methodology</h2>
      {a.methodology ? <p style={pre}>{a.methodology}</p> : <p className="mut">No methodology recorded.</p>}
      <p className="small">Each control is assessed against its NIST SP 800-53A objectives by examining documents and records, interviewing staff, and testing mechanisms, as the objective calls for. Results are recorded per control or per objective as Satisfied, Other Than Satisfied or Not Applicable, with the evidence.</p>

      <h2>5. Controls in scope</h2>
      {a.end_date && <p className="small">{dueOutside.length ? `${dueOutside.length} selected control(s) not in this assessment come due by its end date (${a.end_date}): ${dueOutside.slice(0, 20).map((r) => bareId(r.control_id).toUpperCase()).join(", ")}${dueOutside.length > 20 ? ", …" : ""}.` : `Every selected control that comes due by the end date (${a.end_date}) is in scope.`}</p>}
      {controls.length ? <div className="tx"><table className="small"><thead><tr><th scope="col">Control</th><th scope="col">Title</th><th scope="col" className="num">SP 800-53A objectives</th><th scope="col" className="num">Assessed every (days)</th>{am && <th scope="col">{am.source}</th>}<th scope="col">Last assessed</th><th scope="col">Next due</th></tr></thead>
        <tbody>{controls.map((c) => { const r = byId.get(c.id), m = am?.marks[c.id]; return <tr key={c.id}><td className="nowrap mono">{bareId(c.id).toUpperCase()}</td><td>{c.title}</td><td className="num">{(JSON.parse(c.objectives || "[]") as unknown[]).length || "—"}</td>
          <td className="num">{r?.assess_frequency_days ?? "—"}</td>{am && <td>{m?.assess ?? ""}</td>}<td className="nowrap">{r?.last_assessed?.slice(0, 10) ?? "Never"}</td><td className="nowrap">{r ? nextDue(r) ?? "Now" : "—"}</td></tr>; })}</tbody></table></div>
        : <p className="mut">No controls selected for this assessment.</p>}

      <h2>6. Approval</h2>
      <table className="small" style={{ maxWidth: 640 }}>
        <tbody>
          <tr><th scope="row" style={{ width: 220 }}>Security control assessor</th><td style={{ height: 36 }} /></tr>
          <tr><th scope="row">Authorizing official</th><td style={{ height: 36 }} /></tr>
          <tr><th scope="row">Date</th><td style={{ height: 36 }} /></tr>
        </tbody>
      </table>
    </div>
  );
}
