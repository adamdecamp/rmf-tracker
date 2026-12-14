import Link from "next/link";
import { ownerPicture } from "@/lib/ownership";
import { remediationTimelines } from "@/lib/remediation";
import { beyondTimeline, timelineDue } from "@/lib/remediation-core";
import { poamAcceptance, acceptanceNeedsAction, acceptanceLabel, acceptanceTone } from "@/lib/poam-accept-core";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { bareId } from "@/lib/rev";
import { pendingClosuresForSystem } from "@/lib/sod";
import { PoamForm, type PoamRow } from "@/components/PoamForm";
import { OscalResultsImport } from "@/components/OscalResultsImport";
import { PoamOwnerCard } from "@/components/PoamOwnerCard";
import { poamOwner } from "@/lib/poam-owner";
import { Chip, Flash, Kpi, fmtDate } from "@/components/ui";

import { controlLinker } from "@/lib/page";
export const metadata = { title: "POA&M" };

export default async function Poam({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/poam`;
  const show = sp.show ?? "open";
  const ctl = controlLinker(sys.id);
  const rows = all<PoamRow & { owner: string | null; unselected: number; ext_source: string | null; ms_overdue: number }>(
    `SELECT p.*, (SELECT display_name FROM users WHERE id = p.owner_id) AS owner, (p.control_id IS NOT NULL AND p.control_id <> '' AND NOT EXISTS (SELECT 1 FROM system_controls sc WHERE sc.system_id = p.system_id AND sc.control_id = p.control_id AND sc.included = 1)) AS unselected, (SELECT COUNT(*) FROM poam_milestones m WHERE m.poam_id = p.id) milestones, (SELECT COUNT(*) FROM poam_milestones m WHERE m.poam_id = p.id AND m.status = 'Complete') ms_done, (SELECT COUNT(*) FROM poam_milestones m WHERE m.poam_id = p.id AND m.status <> 'Complete' AND m.due_date IS NOT NULL AND substr(m.due_date, 1, 10) < date('now')) AS ms_overdue
     FROM poam_items p WHERE p.system_id = ? ${show === "open" ? "AND p.status IN ('Open','Ongoing')" : show === "closed" ? "AND p.status NOT IN ('Open','Ongoing')" : ""}
     ORDER BY CASE p.severity WHEN 'Very High' THEN 0 WHEN 'High' THEN 1 WHEN 'Moderate' THEN 2 WHEN 'Low' THEN 3 ELSE 4 END, p.scheduled_completion`, sys.id);
  const counts = all<{ status: string; n: number }>("SELECT status, COUNT(*) n FROM poam_items WHERE system_id = ? GROUP BY status", sys.id);
  const today = new Date().toISOString().slice(0, 10);
  const pending = pendingClosuresForSystem(sys.id);
  const editable = can(["SO", "ISSM", "ISSO", "CCP", "PO", "SCA"]);
  const owner = poamOwner(sys.id);
  const tl = remediationTimelines();
  const gaps = new Map(ownerPicture(sys.id).poam.map((g) => [Number(g.key), g.gap]));
  const shown = sp.own === "gap" ? rows.filter((p) => gaps.has(p.id)) : rows;
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">{["Open", "Ongoing", "Risk Accepted", "Completed"].map((s) => <Kpi key={s} l={s} v={counts.find((c) => c.status === s)?.n ?? 0} />)}</div>
      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Plan of action &amp; milestones</h2>
          {[["open", "Open"], ["closed", "Closed / accepted"], ["all", "All"]].map(([k, l]) => <Link key={k} className={`btn sm ${show === k && sp.own !== "gap" ? "on" : ""}`} href={`${back}?show=${k}`}>{l}</Link>)}
          {(gaps.size > 0 || sp.own === "gap") && <Link className={`btn sm ${sp.own === "gap" ? "on" : ""}`} href={`${back}?own=gap`}>Needs an owner ({gaps.size})</Link>}
          <a className="btn sm" href={`/api/systems/${sys.id}/export/poam.csv`}>CSV</a>
          {counts.some((c) => c.n > 0) ? <a className="btn sm" href={`/api/systems/${sys.id}/oscal/poam`}>OSCAL</a> : <span className="small mut" title="OSCAL requires at least one POA&M item">OSCAL: no items yet</span>}
          {editable && <Link className="btn sm pri" href={`${back}?new=1#new`}>New POA&amp;M item</Link>}
        </div>
        <div className="tw"><table>
          <thead><tr><th scope="col">#</th><th scope="col">Weakness</th><th scope="col">Control</th><th scope="col">Severity</th><th scope="col">Status</th><th scope="col">Scheduled</th><th scope="col">Milestones</th><th scope="col">Owner / POC</th><th scope="col">Source</th></tr></thead>
          <tbody>{shown.map((p) => (
            <tr key={p.id}>
              <td>{p.id}</td>
              <td><Link href={`${back}/${p.id}`}>{p.weakness}</Link></td>
              <td className="mono nowrap">{p.control_id ? <Link href={ctl(p.control_id)}>{bareId(p.control_id).toUpperCase()}</Link> : "—"}{!!p.unselected && <div><Chip v="Not selected" tone="warn" /></div>}</td>
              <td><Chip v={p.severity} /></td><td><Chip v={p.status} />{pending.includes(p.id) && <> <Chip v="Closure pending" tone="warn" /></>}{(() => { const a = poamAcceptance(p, today); return a && acceptanceNeedsAction(a) ? <div title={p.acceptance_expires ? `Expires ${p.acceptance_expires}` : undefined}><Chip v={acceptanceLabel(a)} tone={acceptanceTone(a)} /></div> : null; })()}</td>
              <td className="nowrap">{fmtDate(p.scheduled_completion)}{["Open", "Ongoing"].includes(p.status) && p.scheduled_completion && p.scheduled_completion < today && <> <Chip v="Late" tone="bad" /></>}{(() => { const b = beyondTimeline(p, tl); return b ? <div title={`Due by the remediation timeline on ${timelineDue(p.created_at, p.severity, tl)}`}><Chip v={`${b} days beyond timeline`} tone="warn" /></div> : null; })()}</td>
              <td className="small">{p.ms_done}/{p.milestones}{["Open", "Ongoing"].includes(p.status) && p.ms_overdue > 0 && <div><Chip v={`${p.ms_overdue} overdue`} tone="warn" /></div>}</td><td className="small">{p.owner ? <b>{p.owner}</b> : null}{p.owner && p.poc ? <div className="mut">{p.poc}</div> : !p.owner && p.poc}{gaps.get(p.id) && <div><Chip v={gaps.get(p.id)!} tone="warn" /></div>}</td><td className="small mut">{p.source}{p.ext_source && (owner === p.ext_source ? <div><Chip v={`Owned by ${p.ext_source}`} tone="info" /></div> : <div>Imported</div>)}</td>
            </tr>
          ))}</tbody>
        </table></div>
        {!shown.length && (
          <div className="empty">
            {counts.some((c) => c.n > 0) ? "No POA&M items in this view." : "No POA&M items yet. Each one records a weakness, the control it affects, who fixes it and by when."}
            {editable && !counts.some((c) => c.n > 0) && <div style={{ marginTop: 10 }}><Link className="btn pri" href={`${back}?new=1#new`}>New POA&amp;M item</Link></div>}
          </div>
        )}
      </div>
      {editable && (
        <details id="new" className="card" open={sp.new === "1"}>
          <summary>New POA&amp;M item</summary>
          <div style={{ marginTop: 10 }}><PoamForm sysId={sys.id} back={back} control={sp.control ? bareId(sp.control).toUpperCase().replace(/\.(\d+)/, "($1)") : undefined} canAccept={can(["AO", "AODR"])} /></div>
        </details>
      )}
      <PoamOwnerCard sysId={sys.id} u={u} back={back} />
      <OscalResultsImport kind="poam" sysId={sys.id} u={u} sp={sp} />
    </>
  );
}
