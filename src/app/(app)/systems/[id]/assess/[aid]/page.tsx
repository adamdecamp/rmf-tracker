import Link from "next/link";
import { assessRowsAll } from "@/lib/assess-progress";
import { progressState, progressLines, progressSummary } from "@/lib/assess-progress-core";
import { notFound } from "next/navigation";
import { loadSystem } from "@/lib/page";
import { all, get } from "@/lib/db";
import { ASSESS_RESULTS, SEVERITIES, ASSESSMENT_KINDS, ASSESSMENT_STATUSES } from "@/lib/rmf";
import { renderProse, type Objective, type Param, type Method } from "@/lib/catalog";
import { updateAssessment, recordResult, generatePoams, uploadArtifact, importAssessmentWorkbook } from "@/app/actions";
import { WorkflowPanel } from "@/components/WorkflowPanel";
import { Back, Chip, Flash, Hidden, Select } from "@/components/ui";
import { requestsFor, tally } from "@/lib/evidence";

import { owningRolesOf, roleWord } from "@/lib/appointments";
import { assessorChoices } from "@/lib/assign";
export async function generateMetadata({ params }: { params: Promise<{ aid: string }> }) { return { title: `Assessment #${Number((await params).aid)}` }; }

type Res = { control_id: string; objective_id: string; result: string; methods: string; evidence: string; finding: string; severity: string | null };

function ResultForm({ aid, sysId, cid, objective, cur, back, disabled }: { aid: number; sysId: number; cid: string; objective: string; cur?: Res | undefined; back: string; disabled: boolean }) {
  return (
    <form action={recordResult}>
      <Back to={back} /><Hidden name="assessment_id" value={aid} /><Hidden name="control_id" value={cid} /><Hidden name="objective_id" value={objective} /><Hidden name="system_id" value={sysId} />
      <div className="row">
        <label className="f auto" style={{ width: 190 }}>Result<Select name="result" value={cur?.result} options={ASSESS_RESULTS} /></label>
        <div className="auto" style={{ marginBottom: 10 }}>{["Examine", "Interview", "Test"].map((m) => <label key={m} className="chk" style={{ display: "inline-flex", marginRight: 8, marginBottom: 0 }}><input type="checkbox" name="methods" value={m} defaultChecked={cur?.methods.includes(m)} disabled={disabled} />{m}</label>)}</div>
        <label className="f auto" style={{ width: 130 }}>Severity<Select name="severity" value={cur?.severity} options={SEVERITIES} /></label>
      </div>
      <div className="row">
        <label className="f">Evidence examined<textarea name="evidence" defaultValue={cur?.evidence} style={{ minHeight: 40 }} disabled={disabled} /></label>
        <label className="f">Finding (required if other than satisfied)<textarea name="finding" defaultValue={cur?.finding} style={{ minHeight: 40 }} disabled={disabled} /></label>
        {!disabled && <button className="auto sm" style={{ marginBottom: 10 }}>Save</button>}
      </div>
    </form>
  );
}

export default async function AssessmentPage({ params, searchParams }: { params: Promise<{ id: string; aid: string }>; searchParams: Promise<Record<string, string>> }) {
  const { aid } = await params;
  const { u, sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const a = get<{ id: number; system_id: number; name: string; kind: string; status: string; assessor_id: number | null; independent: number; start_date: string | null; end_date: string | null; scope: string; methodology: string; summary: string; control_ids: string }>("SELECT * FROM assessments WHERE id = ? AND system_id = ?", Number(aid), sys.id);
  if (!a) notFound();
  const owning = owningRolesOf(sys.id, a.assessor_id);
  const back = `/systems/${sys.id}/assess/${a.id}`;
  const ids: string[] = JSON.parse(a.control_ids);
  const ctrls = ids.length ? all<{ id: string; label: string; title: string; objectives: string; params: string; methods: string }>(`SELECT id, label, title, objectives, params, methods FROM controls WHERE id IN (${ids.map(() => "?").join(",")}) ORDER BY family_id, sort_id`, ...ids) : [];
  const res = all<Res>("SELECT * FROM assessment_results WHERE assessment_id = ?", a.id);
  const byCtl = new Map<string, Res[]>();
  for (const r of res) (byCtl.get(r.control_id) ?? byCtl.set(r.control_id, []).get(r.control_id)!).push(r);
  const scas = assessorChoices(sys.id, a.assessor_id);
  const isSca = can(["SCA"]);
  const locked = a.status === "Complete" || !isSca;
  const done = ctrls.filter((c) => byCtl.has(c.id)).length;
  const ots = res.filter((r) => r.result === "Other Than Satisfied").length;
  const ev = tally(requestsFor(sys.id, { assessment: a.id }), new Date().toISOString().slice(0, 10));
  const open = sp.c;
  const filter = sp.f ?? "all";
  const shown = ctrls.filter((c) => filter === "all" || (filter === "todo" ? !byCtl.has(c.id) : filter === "ots" ? byCtl.get(c.id)?.some((r) => r.result === "Other Than Satisfied") : true));
  return (
    <>
      <Flash sp={sp} />
      {(() => { const p = assessRowsAll(sys.id).find((r) => r.id === a.id); const today = new Date().toISOString().slice(0, 10); return p && progressState(p, today) ? <div className="note small">{progressLines(progressSummary([p], today))[0]}. Finish it, move its dates and record why, or reopen it for the missing results (CA-2).</div> : null; })()}
      <p className="small"><Link href={`/systems/${sys.id}/assess`}>← Assessments</Link></p>
      <div className="grid g-21">
        <form action={updateAssessment} className="card">
          <Back to={back} /><Hidden name="assessment_id" value={a.id} />
          <h2>{a.name} <Chip v={a.status} /></h2>
          <div className="row">
            <label className="f" style={{ flex: 2 }}>Name<input name="name" defaultValue={a.name} /></label>
            <label className="f">Type<Select name="kind" required value={a.kind} options={ASSESSMENT_KINDS} /></label>
            <label className="f">Status<Select name="status" required value={a.status} options={ASSESSMENT_STATUSES} /></label>
          </div>
          <div className="row">
            <label className="f">Assessor<Select name="assessor_id" value={a.assessor_id} options={scas.map((s) => ({ v: s.id, l: s.display_name }))} /></label>
            <label className="f">Start<input type="date" name="start_date" defaultValue={a.start_date ?? ""} /></label>
            <label className="f">End<input type="date" name="end_date" defaultValue={a.end_date ?? ""} /></label>
          </div>
          {owning.length > 0 && <p className="small" style={{ color: "var(--warn)", marginTop: 0 }}>The assessor is also the {owning.map(roleWord).join(" and ")} on this system, so this assessment is not independent{a.independent ? ", although it is marked independent" : ""} (CA-2(1)).</p>}
          <label className="f">Scope<textarea name="scope" defaultValue={a.scope} style={{ minHeight: 50 }} /></label>
          <label className="f">Methodology<textarea name="methodology" defaultValue={a.methodology} style={{ minHeight: 50 }} /></label>
          <label className="f">Executive summary (security assessment report, A-4)<textarea name="summary" defaultValue={a.summary} /></label>
          {can(["SCA", "ISSM"]) && <div className="actions"><button className="pri">Save</button><span className="small mut">Setting status to Complete rolls results up to each control's assessment status.</span></div>}
        </form>
        <div>
          <div className="card">
            <h2>Progress</h2>
            <p><b>{done}</b> of {ctrls.length} controls have results · <b>{ots}</b> other than satisfied</p>
            <div className="actions">
              <Link className="btn sm" href={`/systems/${sys.id}/reports/sar?a=${a.id}`}>Assessment report (SAR)</Link>
              {ots > 0 && can(["SCA", "ISSM", "ISSO", "SO"]) && <form action={generatePoams}><Back to={back} /><Hidden name="assessment_id" value={a.id} /><button className="sm">Create POA&amp;M items from findings</button></form>}
            </div>
          </div>
          <div className="card">
            <h2>Work offline</h2>
            <p className="small mut" style={{ marginTop: 0 }}>Download a workbook with a row for each control and SP 800-53A objective in scope, fill in results away from the app, then import it here. Blank results are left alone, and results someone changed in the app after you downloaded are kept unless you choose to overwrite them.</p>
            <a className="btn sm" href={`/api/systems/${sys.id}/assessments/${a.id}`}>Download workbook (.xlsx)</a>
            {!locked && (
              <form action={importAssessmentWorkbook} style={{ marginTop: 10 }}>
                <Back to={back} /><Hidden name="assessment_id" value={a.id} />
                <input type="file" name="file" accept=".xlsx" required aria-label="Filled-in assessment workbook (.xlsx)" style={{ marginBottom: 6 }} />
                <label className="chk"><input type="checkbox" name="overwrite" /> Overwrite results changed in the app since the workbook was downloaded</label>
                <button className="sm pri">Import results</button>
              </form>
            )}
          </div>
          <WorkflowPanel u={u} systemId={sys.id} kind="sap" back={back} refId={a.id} note="Route the assessment plan to the AO (or designee) for approval before testing begins (A-2)." />
          <div className="card">
            <h2>Evidence requests</h2>
            <p className="small">{ev.open} open{ev.overdue ? ` (${ev.overdue} overdue)` : ""}, {ev.submitted} awaiting review, {ev.accepted} accepted.</p>
            <Link className="btn sm" href={`/systems/${sys.id}/evidence?a=${a.id}`}>Open evidence requests</Link>
          </div>
          <form action={uploadArtifact} className="card">
            <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="assessment_id" value={a.id} /><Hidden name="category" value="Assessment" />
            <h2>Attach assessment artifacts</h2>
            <input type="file" name="file" aria-label="Assessment evidence files" multiple required style={{ marginBottom: 6 }} />
            <button className="sm">Upload</button>
          </form>
        </div>
      </div>

      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Controls in scope</h2>
          {[["all", "All"], ["todo", "Not yet assessed"], ["ots", "Other than satisfied"]].map(([k, l]) => <Link key={k} className={`btn sm ${filter === k ? "on" : ""}`} href={`${back}?f=${k}`}>{l}</Link>)}
        </div>
        {!isSca && <p className="small mut" style={{ padding: "8px 16px 0" }}>Only users with the SCA role on this system can record results.</p>}
        {/* Layout only: one control's whole assessment block per row, so no header cells. */}
        <table role="presentation">
          <tbody>{shown.map((c) => {
            const rs = byCtl.get(c.id) ?? [];
            const whole = rs.find((r) => !r.objective_id);
            const objs: Objective[] = JSON.parse(c.objectives);
            const ps: Param[] = JSON.parse(c.params);
            const methods: Method[] = JSON.parse(c.methods);
            const expanded = open === c.id;
            return (
              <tr key={c.id} id={c.id}>
                <td>
                  <div className="actions" style={{ marginBottom: 6 }}>
                    <b className="mono">{c.label}</b> {c.title}
                    {whole ? <Chip v={whole.result} /> : rs.length ? <Chip v={`${rs.length} objective result(s)`} tone="info" /> : <Chip v="Not assessed" />}
                    <Link className="small" href={`/systems/${sys.id}/controls/${c.id}`}>control</Link>
                    {objs.length > 0 && <Link className="small" href={expanded ? `${back}?f=${filter}#${c.id}` : `${back}?f=${filter}&c=${c.id}#${c.id}`}>{expanded ? "hide objectives" : `assess by objective (${objs.filter((o) => o.prose).length})`}</Link>}
                  </div>
                  <ResultForm aid={a.id} sysId={sys.id} cid={c.id} objective="" cur={whole} back={`${back}?f=${filter}#${c.id}`} disabled={locked} />
                  {expanded && (
                    <div style={{ borderLeft: "3px solid var(--line)", paddingLeft: 12, marginTop: 6 }}>
                      {methods.map((m) => <details key={m.method}><summary className="small">{m.method} — assessment objects</summary><p className="small" style={{ whiteSpace: "pre-wrap" }}>{m.objects}</p></details>)}
                      {objs.filter((o) => o.prose).map((o) => (
                        <div key={o.id} style={{ marginBottom: 8, paddingLeft: o.depth * 12 }}>
                          <div className="small"><b className="mono">{o.label}</b> {renderProse(o.prose, ps)} {rs.find((r) => r.objective_id === o.id) && <Chip v={rs.find((r) => r.objective_id === o.id)!.result} />}</div>
                          <ResultForm aid={a.id} sysId={sys.id} cid={c.id} objective={o.id} cur={rs.find((r) => r.objective_id === o.id)} back={`${back}?f=${filter}&c=${c.id}#${c.id}`} disabled={locked} />
                        </div>
                      ))}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </>
  );
}
