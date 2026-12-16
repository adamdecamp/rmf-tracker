import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { systemStats, systemControls } from "@/lib/systems";
import { daysUntil, EDITOR_ROLES } from "@/lib/rmf";
import { auditEvidence } from "@/lib/audit-status";
import { changeAction, disposeSystem } from "@/app/actions";
import { changesFor, changeById, nextStep, emergencyOverdue, EMERGENCY_DAYS } from "@/lib/changes";
import { sodSettings } from "@/lib/sod";
import { ChangePanel } from "@/components/ChangePanel";
import { CollabLinks } from "@/components/CollabLinks";
import { TaskList } from "@/components/TaskList";
import { disposalPicture } from "@/lib/disposal";
import { Back, Chip, Flash, Hidden, Kpi, fmtDate } from "@/components/ui";

export const metadata = { title: "Monitor" };

const AGING_SQL = `SELECT CASE
    WHEN julianday('now') - julianday(created_at) <= 30 THEN '0-30 days'
    WHEN julianday('now') - julianday(created_at) <= 90 THEN '31-90 days'
    WHEN julianday('now') - julianday(created_at) <= 180 THEN '91-180 days'
    ELSE 'over 180 days' END AS bucket, COUNT(*) AS n
  FROM poam_items WHERE system_id = ? AND status IN ('Open', 'Ongoing') GROUP BY bucket`;

export default async function Monitor({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, edit, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/monitor`;
  const st = systemStats(sys.id);
  const now = Date.now();
  const due = systemControls(sys.id).filter((r) => r.included)
    .map((r) => ({ r, next: r.last_assessed ? new Date(r.last_assessed).getTime() + r.assess_frequency_days * 86400000 : null }))
    .filter((x) => x.next == null || x.next < now + 60 * 86400000 || x.r.reassess_change_id)
    .sort((a, b) => Number(!!b.r.reassess_change_id) - Number(!!a.r.reassess_change_id) || (a.next ?? 0) - (b.next ?? 0));
  const changes = changesFor(sys.id);
  const today = new Date().toISOString().slice(0, 10);
  const aging = all<{ bucket: string; n: number }>(AGING_SQL, sys.id);
  const rap = auditEvidence(sys.id);
  const d = daysUntil(sys.ato_expiration);
  const cur = sp.change ? changeById(sys.id, Number(sp.change)) : null;
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Authorization" v={<Chip v={d != null && d < 0 ? "Expired" : sys.ato_status} />} h={d != null ? `${d} days to termination` : "No termination date"} />
        <Kpi l="Controls due within 60 days" v={due.length} h={`${st.overdueAssessments} already overdue`} />
        <Kpi l="Open POA&M" v={st.poamOpen} h={aging.map((a) => `${a.bucket}: ${a.n}`).join(" · ") || "None"} />
        <Kpi l="A.U.D.I.T. snapshot age" v={rap.oldest ? `${Math.floor((now - Date.parse(rap.oldest)) / 86400000)}d` : "—"} h={rap.snaps.length ? `${rap.snaps.length} organization(s)` : <Link href={`/systems/${sys.id}/audit-status`}>Import a snapshot</Link>} />
      </div>
      <div className="grid g2">
        <div className="card tight">
          <h2>Ongoing assessments due (M-2)</h2>
          <div className="tw" style={{ maxHeight: 380 }}><table>
            <thead><tr><th scope="col">Control</th><th scope="col">Last assessed</th><th scope="col">Next due</th></tr></thead>
            <tbody>{due.slice(0, 200).map(({ r, next }) => (
              <tr key={r.control_id}>
                <td><Link href={`/systems/${sys.id}/controls/${r.control_id}`}><span className="mono">{r.label}</span> {r.title}</Link></td>
                <td className="small">{r.last_assessed ?? "Never"}{r.reassess_change_id && <div><Link href={`${back}?change=${r.reassess_change_id}#change`}>Changed by #{r.reassess_change_id}</Link></div>}</td>
                <td className="small">{next ? <Chip v={new Date(next).toISOString().slice(0, 10)} tone={next < now ? "bad" : "warn"} /> : <Chip v="Not assessed" tone="bad" />}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <p className="small" style={{ padding: "8px 16px" }}><Link href={`/systems/${sys.id}/assess`}>Plan a continuous monitoring assessment</Link> using the “due within 30 days” scope.</p>
        </div>
        {cur ? <><ChangePanel sysId={sys.id} c={cur} back={`${back}?change=${cur.id}#change`} can={(r) => can(r as never)} userId={u.id} sod={sodSettings().reviews} /><CollabLinks systemId={sys.id} recordType="change" recordId={cur.id} back={`${back}?change=${cur.id}#change`} canPush={can([...EDITOR_ROLES, "SCA"])} /></> : edit ? (
          <form action={changeAction} className="card" id="change">
            <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="create" />
            <h2>Request a change (M-1, CM-3)</h2>
            <label className="f">Title<input name="title" required /></label>
            <label className="f">Description<textarea name="description" style={{ minHeight: 50 }} placeholder="What will change, where, and why" /></label>
            <label className="chk"><input type="checkbox" name="emergency" /> <span>Emergency change: may be implemented before approval, then approved by the board within {EMERGENCY_DAYS} days</span></label>
            <p className="small mut">Each change then needs a security impact analysis (CM-4) and a decision: the ISSM or system owner decides, or the AO when the impact is High or reauthorization is needed. The person deciding cannot be the requester or the analyst.</p>
            <button className="pri">Request change</button>
          </form>
        ) : <div className="card"><h2>Changes</h2><p className="small mut">Choose a change to see its details.</p></div>}
      </div>
      <div className="card tight">
        <h2>Change log (CM-3)</h2>
        <table>
          <thead><tr><th scope="col">#</th><th scope="col">Change</th><th scope="col">Impact</th><th scope="col">Status</th><th scope="col">Next step</th><th scope="col">Requested</th></tr></thead>
          <tbody>{changes.map((c) => (
            <tr key={c.id} className={["Verified", "Rejected"].includes(c.status) ? "dim" : undefined}>
              <td>{c.id}</td>
              <td><Link href={`${back}?change=${c.id}#change`}>{c.title}</Link>{!!c.emergency && <> <Chip v="Emergency" tone="warn" /></>}{!!c.reauth_required && <> <Chip v="Reauthorization" tone="bad" /></>}<div className="small mut">{c.affected_controls}</div></td>
              <td><Chip v={c.analyzed_at ? c.security_impact : "Not analyzed"} /></td>
              <td><Chip v={c.status} /></td>
              <td className="small">{emergencyOverdue(c, today) ? <span style={{ color: "var(--bad)" }}>Approval overdue</span> : nextStep(c) || "—"}</td>
              <td className="small">{fmtDate(c.created_at)}</td>
            </tr>
          ))}</tbody>
        </table>
        {!changes.length && <div className="empty">No changes recorded. Record each proposed change to the system so its security impact is analyzed and decided before it is made.</div>}
      </div>
      {can(["SO", "AO"]) && !sys.disposed_at && (
        <details className="card">
          <summary>System disposal (M-7)</summary>
          <h3 style={{ marginBottom: 4 }}>Before decommissioning</h3>
          <ul className="small" style={{ paddingLeft: 18, margin: "0 0 10px" }}>
            {disposalPicture(sys.id).map((x) => <li key={x.id}><Chip v={x.done ? "Done" : "To do"} tone={x.done ? "ok" : "warn"} /> <Link href={x.path.startsWith("/") ? x.path : `/systems/${sys.id}/${x.path}`}>{x.title}</Link>: {x.detail}</li>)}
          </ul>
          <form action={disposeSystem} style={{ marginTop: 10 }}>
            <Back to={back} /><Hidden name="system_id" value={sys.id} />
            <p className="small">Decommissioning marks the system disposed and its authorization decommissioned. All records are kept. Record each drive and device sanitized or destroyed in the <Link href={`/systems/${sys.id}/inventory/sanitization`}>media sanitization log</Link> first.</p>
            <label className="f">Disposal notes (media sanitization, data retention, interconnection termination)<textarea name="notes" /></label>
            <label className="f">Type the system name to confirm<input name="confirm" required /></label>
            <button className="danger">Decommission system</button>
          </form>
        </details>
      )}
      <TaskList systemId={sys.id} step="monitor" back={back} canEdit={edit || can(["AO", "SCA"])} />
    </>
  );
}
