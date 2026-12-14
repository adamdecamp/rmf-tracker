import Link from "next/link";
import { assessRowsAll } from "@/lib/assess-progress";
import { progressState, progressPct } from "@/lib/assess-progress-core";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { systemStats } from "@/lib/systems";
import { createAssessment } from "@/app/actions";
import { TaskList } from "@/components/TaskList";
import { OscalResultsImport } from "@/components/OscalResultsImport";
import { Back, Chip, Flash, Hidden, Kpi, Select, fmtDate } from "@/components/ui";

import { assessorChoices } from "@/lib/assign";
import { ASSESSMENT_KINDS } from "@/lib/rmf";
import { scopeChoices, assessForecast } from "@/lib/assess-schedule";
export const metadata = { title: "Assess" };

export default async function Assess({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, can, edit } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/assess`;
  const st = systemStats(sys.id);
  const list = all<{ id: number; name: string; kind: string; status: string; start_date: string | null; end_date: string | null; control_ids: string; assessor: string | null; results: number; ots: number }>(
    `SELECT a.*, u.display_name AS assessor, (SELECT COUNT(DISTINCT control_id) FROM assessment_results r WHERE r.assessment_id = a.id) AS results,
       (SELECT COUNT(*) FROM assessment_results r WHERE r.assessment_id = a.id AND r.result = 'Other Than Satisfied') AS ots
     FROM assessments a LEFT JOIN users u ON u.id = a.assessor_id WHERE a.system_id = ? ORDER BY a.id DESC`, sys.id);
  const scas = assessorChoices(sys.id);
  const today = new Date().toISOString().slice(0, 10), prog = new Map(assessRowsAll(sys.id).map((r) => [r.id, r]));
  const fc = assessForecast(sys.id);
  const fcTotal = fc.neverAssessed + fc.overdue + fc.months.reduce((a, m) => a + m.due, 0) + fc.later;
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Satisfied" v={st.satisfied} h={`${st.assessPct}% of selected controls`} />
        <Kpi l="Other than satisfied" v={st.ots} />
        <Kpi l="Not assessed" v={st.notAssessed} />
        <Kpi l="Assessments overdue" v={st.overdueAssessments} h="Past their assessment frequency" />
      </div>
      {fcTotal > 0 && (
        <div className="card">
          <h2>Coming due</h2>
          <p className="small" style={{ marginTop: 0 }}>When each selected control is next due, from its last assessment and its assessment frequency (set on the control, or from the agency baseline on the Select step). Plan an assessment below for the controls due by its end date.</p>
          <div className="tw"><table className="small">
            <thead><tr><th scope="col">Never assessed</th><th scope="col">Overdue</th>{fc.months.map((m) => <th key={m.month} scope="col" className="num nowrap">{m.month}</th>)}<th scope="col" className="num">Later</th></tr></thead>
            <tbody><tr><td className="num">{fc.neverAssessed}</td><td className="num" style={fc.overdue ? { color: "var(--bad)" } : undefined}>{fc.overdue}</td>{fc.months.map((m) => <td key={m.month} className="num">{m.due}</td>)}<td className="num">{fc.later}</td></tr></tbody>
          </table></div>
        </div>
      )}
      <div className="card tight">
        <h2>Assessments</h2>
        <table>
          <thead><tr><th scope="col">Assessment</th><th scope="col">Type</th><th scope="col">Assessor</th><th scope="col">Window</th><th scope="col">Progress</th><th scope="col">Findings</th><th scope="col">Status</th></tr></thead>
          <tbody>{list.map((a) => (
            <tr key={a.id}>
              <td><Link href={`/systems/${sys.id}/assess/${a.id}`}><b>{a.name}</b></Link></td><td>{a.kind}</td><td>{a.assessor ?? <span className="mut">Unassigned</span>}</td>
              <td className="small nowrap">{fmtDate(a.start_date)} – {fmtDate(a.end_date)}</td>
              <td className="small">{(() => { const p = prog.get(a.id); return p ? <>{p.results}/{p.scope} in scope ({progressPct(p)}%)</> : `${a.results}/${JSON.parse(a.control_ids).length} controls`; })()}</td><td>{a.ots}</td><td><Chip v={a.status} />{(() => { const p = prog.get(a.id), st = p && progressState(p, today); return st ? <div><Chip v={st} tone={st === "Past end date" ? "bad" : "warn"} /></div> : null; })()}</td>
            </tr>
          ))}</tbody>
        </table>
        {!list.length && <div className="empty">No assessments planned yet. An assessment tests a set of controls over a time window and records a result for each. Plan one below.</div>}
      </div>
      {can(["SCA", "ISSM", "SO", "AO"]) && (
        <form action={createAssessment} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <h2>Plan an assessment (A-1, A-2)</h2>
          <div className="row">
            <label className="f" style={{ flex: 2 }}>Name<input name="name" defaultValue={`${sys.acronym || sys.name} Security Control Assessment ${new Date().getFullYear()}`} /></label>
            <label className="f">Type<Select name="kind" required value="Initial" options={ASSESSMENT_KINDS} /></label>
            <label className="f">Assessor (SCA)<Select name="assessor_id" options={scas.map((s) => ({ v: s.id, l: s.display_name }))} /></label>
          </div>
          <div className="row">
            <label className="f">Start<input type="date" name="start_date" /></label>
            <label className="f">End<input type="date" name="end_date" /></label>
            <label className="f" style={{ flex: 2 }}>Scope<Select name="scope_mode" required value="all" options={scopeChoices(sys.id)} /></label>
          </div>
          <label className="f">Specific control IDs (when scope is “specific”)<input name="control_ids" placeholder="AC-2, AC-2(7), IA-2(1)" /></label>
          <label className="f">Scope notes / rules of engagement<textarea name="scope" style={{ minHeight: 50 }} /></label>
          <label className="f">Methodology<textarea name="methodology" style={{ minHeight: 50 }} defaultValue="Assessment per NIST SP 800-53A Rev. 5 using examine, interview and test methods." /></label>
          <label className="chk"><input type="checkbox" name="independent" defaultChecked /> Assessor is independent of the system's development and operation</label>
          <button className="pri">Create assessment plan</button>
          {scas.length === 0 && <p className="small mut" style={{ marginTop: 8 }}>No SCA is assigned on this system yet. Assign one under Prepare → Roles.</p>}
        </form>
      )}
      <OscalResultsImport kind="ar" sysId={sys.id} u={u} sp={sp} />
      <TaskList systemId={sys.id} step="assess" back={back} canEdit={edit || can(["SCA", "AO", "AODR"])} />
    </>
  );
}
