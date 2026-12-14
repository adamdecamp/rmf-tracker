import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { systemStats, activeWorkflow, stageRole } from "@/lib/systems";
import { DECISIONS, daysUntil } from "@/lib/rmf";
import { recordDecision } from "@/app/actions";
import { TaskList } from "@/components/TaskList";
import { WorkflowPanel } from "@/components/WorkflowPanel";
import { Back, Chip, Flash, Hidden, Kpi, Select, fmtDate } from "@/components/ui";
import { PackageReadiness } from "@/components/PackageReadiness";
import { AtoConditions } from "@/components/AtoConditions";
import { ReciprocityCard } from "@/components/ReciprocityCard";
import { reciprocityFor } from "@/lib/reciprocity";
import { conditionsFor } from "@/lib/ato-conditions";

import { ownerChoices } from "@/lib/assign";
import { compare, latestDecision } from "@/lib/ato-baseline";
import { summarize } from "@/lib/ato-baseline-core";
export const metadata = { title: "Authorize" };

export default async function Authorize({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, can, edit } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/authorize`;
  const st = systemStats(sys.id);
  const hist = all<{ id: number; decision: string; risk_level: string; decision_date: string; termination_date: string | null; conditions: string; rationale: string; ao: string }>(
    "SELECT a.*, u.display_name AS ao FROM authorizations a LEFT JOIN users u ON u.id = a.decided_by WHERE a.system_id = ? ORDER BY a.id DESC", sys.id);
  const w = activeWorkflow(sys.id, "authorization");
  const atAo = w && stageRole(w) === "AO";
  const d = daysUntil(sys.ato_expiration);
  const pkg = [
    ["System security & privacy plan", `/systems/${sys.id}/reports/ssp`],
    ["Security assessment report", `/systems/${sys.id}/reports/sar`],
    ["Plan of action & milestones", `/systems/${sys.id}/reports/poam`],
    ["Zero Trust readiness", `/systems/${sys.id}/zero-trust`],
    ["A.U.D.I.T. personnel evidence", `/systems/${sys.id}/audit-status`],
    ["OSCAL SSP / POA&M / assessment results", `/systems/${sys.id}/reports`],
  ];
  const defaultEnd = new Date(Date.now() + 3 * 365 * 86400000).toISOString().slice(0, 10);
  const conds = conditionsFor(sys.id);
  const [since, latest] = await Promise.all([compare(sys.id), latestDecision(sys.id)]);
  const sinceSum = since?.base ? summarize(since.changes) : null;
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Current authorization" v={<Chip v={d != null && d < 0 ? "Expired" : sys.ato_status} />} h={sys.ato_date ? `Granted ${fmtDate(sys.ato_date)}` : undefined} />
        <Kpi l="Termination date" v={<span style={{ fontSize: 18 }}>{fmtDate(sys.ato_expiration)}</span>} h={d != null ? (d < 0 ? `${-d} days ago` : `${d} days remaining`) : undefined} />
        <Kpi l="Residual findings" v={st.ots} h={`${st.poamOpen} open POA&M · ${st.poamHigh} high`} />
        <Kpi l="Assessed satisfied" v={`${st.assessPct}%`} h={`${st.notAssessed} not assessed`} />
      </div>
      {/* The decision, and what it waits on, come first; the readiness checklist follows with passing checks folded away. */}
      <div className="grid g2">
        <div>
          {atAo && can(["AO"]) ? (
            <form action={recordDecision} className="card">
              <Back to={back} /><Hidden name="system_id" value={sys.id} />
              <h2>Authorization decision (R-2 to R-4)</h2>
              <div className="row">
                <label className="f">Decision<Select name="decision" required value="ATO" options={DECISIONS} /></label>
                <label className="f">Risk determination<Select name="risk_level" required value="Moderate" options={["Very Low", "Low", "Moderate", "High", "Very High"]} /></label>
              </div>
              <div className="row">
                <label className="f">Decision date<input type="date" name="decision_date" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
                <label className="f">Authorization termination date<input type="date" name="termination_date" defaultValue={defaultEnd} /></label>
              </div>
              <label className="f">Terms and conditions<textarea name="conditions" placeholder="Required for ATO with conditions, for example: close POA&M items 12 and 14 within 90 days." /></label>
              <label className="f">Risk determination rationale and risk response (R-3)<textarea name="rationale" /></label>
              <button className="pri">Sign authorization decision</button>
            </form>
          ) : (
            <div className="card">
              <h2>Authorization decision</h2>
              <p className="mut small">{atAo ? "Waiting on the Authorizing Official." : "The decision form opens for the AO once the package clears ISSM and SCA review."}</p>
            </div>
          )}
          <AtoConditions sysId={sys.id} list={conds} back={back}
            people={ownerChoices(sys.id, conds.map((c) => c.owner_id)).map((p) => ({ id: p.id, display_name: p.name }))}
            canPlan={can(["ISSM", "SO", "ISSO", "AO", "AODR"])} canAdd={can(["ISSM", "SO", "AO", "AODR"])} isAo={can(["AO", "AODR"])} canReopen={can(["ISSM", "AO", "AODR"])} />
        </div>
        <div>
          <div className="card">
            <h2>Authorization package (R-1)</h2>
            <ul style={{ paddingLeft: 18, margin: 0 }}>{pkg.map(([l, h]) => <li key={h}><Link href={h}>{l}</Link></li>)}</ul>
          </div>
          <WorkflowPanel u={u} systemId={sys.id} kind="authorization" back={back} note="The package routes ISSM, then SCA (risk recommendation), then AO. The AO renders the decision with the form on this page." />
        </div>
      </div>
      <PackageReadiness systemId={sys.id} />
      <div className="grid g2">
        <div>
          <div className="card tight">
            <h2>Decision history (R-5)</h2>
            <table><thead className="sr-only"><tr><th scope="col">Decision</th><th scope="col">Period and risk</th><th scope="col">Conditions and rationale</th></tr></thead><tbody>{hist.map((h) => (
              <tr key={h.id}><td><Chip v={h.decision} /><div className="small mut">{h.ao}</div><Link className="small" href={`/systems/${sys.id}/reports/authorization?d=${h.id}`} aria-label={`Decision document for the ${h.decision} of ${fmtDate(h.decision_date)}`}>Decision document</Link></td><td className="small">{fmtDate(h.decision_date)} to {fmtDate(h.termination_date)}<div>Risk: {h.risk_level}</div></td><td className="small">{h.conditions && <div><b>Conditions:</b> {h.conditions}</div>}{h.rationale}</td></tr>
            ))}</tbody></table>
            {!hist.length && <div className="empty">No decisions recorded. Each authorization decision the AO signs is kept here.</div>}
          </div>
        </div>
        <div>
          <ReciprocityCard sysId={sys.id} list={reciprocityFor(sys.id)} atoExpiration={sys.ato_expiration} back={back} edit={can(["ISSM", "SO", "ISSO", "AO", "AODR"])} />
          {(since || latest) && (
            <div className="card" id="changes">
              <h2>Changes since authorization</h2>
              {sinceSum ? (
                <p className="small">{sinceSum.total ? <>{sinceSum.total} change{sinceSum.total === 1 ? "" : "s"} since the {since!.row.decision} of {fmtDate(since!.row.decision_date)}{sinceSum.review ? <>, <b>{sinceSum.review} of the kinds that commonly need a security impact analysis</b></> : ""}.</> : <>Nothing has changed since the {since!.row.decision} of {fmtDate(since!.row.decision_date)}.</>}{" "}
                  <Link href={`/systems/${sys.id}/authorize/changes`}>See the changes</Link></p>
              ) : (
                <p className="small mut">{since && !since.base ? "The baseline can no longer be read." : "The latest decision has no baseline of what was authorized."} <Link href={`/systems/${sys.id}/authorize/changes`}>Changes since authorization</Link></p>
              )}
            </div>
          )}
        </div>
      </div>
      <TaskList systemId={sys.id} step="authorize" back={back} canEdit={edit || can(["AO", "AODR"])} />
    </>
  );
}
