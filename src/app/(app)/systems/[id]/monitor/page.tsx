import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { systemStats, systemControls } from "@/lib/systems";
import { daysUntil } from "@/lib/rmf";
import { raptorEvidence } from "@/lib/raptor";
import { saveChange, disposeSystem } from "@/app/actions";
import { TaskList } from "@/components/TaskList";
import { Back, Chip, Flash, Hidden, Kpi, Select, fmtDate } from "@/components/ui";

export const metadata = { title: "Monitor" };

const AGING_SQL = `SELECT CASE
    WHEN julianday('now') - julianday(created_at) <= 30 THEN '0-30 days'
    WHEN julianday('now') - julianday(created_at) <= 90 THEN '31-90 days'
    WHEN julianday('now') - julianday(created_at) <= 180 THEN '91-180 days'
    ELSE 'over 180 days' END AS bucket, COUNT(*) AS n
  FROM poam_items WHERE system_id = ? AND status IN ('Open', 'Ongoing') GROUP BY bucket`;

export default async function Monitor({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, edit, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/monitor`;
  const st = systemStats(sys.id);
  const now = Date.now();
  const due = systemControls(sys.id).filter((r) => r.included)
    .map((r) => ({ r, next: r.last_assessed ? new Date(r.last_assessed).getTime() + r.assess_frequency_days * 86400000 : null }))
    .filter((x) => x.next == null || x.next < now + 60 * 86400000)
    .sort((a, b) => (a.next ?? 0) - (b.next ?? 0));
  const changes = all<{ id: number; title: string; description: string; security_impact: string; analysis: string; affected_controls: string; status: string; reauth_required: number; created_at: string }>("SELECT * FROM change_requests WHERE system_id = ? ORDER BY id DESC", sys.id);
  const aging = all<{ bucket: string; n: number }>(AGING_SQL, sys.id);
  const rap = raptorEvidence(sys.id);
  const d = daysUntil(sys.ato_expiration);
  const cur = changes.find((c) => c.id === (Number(sp.edit) || 0));
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Authorization" v={<Chip v={d != null && d < 0 ? "Expired" : sys.ato_status} />} h={d != null ? `${d} days to termination` : "No termination date"} />
        <Kpi l="Controls due within 60 days" v={due.length} h={`${st.overdueAssessments} already overdue`} />
        <Kpi l="Open POA&M" v={st.poamOpen} h={aging.map((a) => `${a.bucket}: ${a.n}`).join(" · ") || "None"} />
        <Kpi l="RAPTOR snapshot age" v={rap.oldest ? `${Math.floor((now - Date.parse(rap.oldest)) / 86400000)}d` : "—"} h={rap.snaps.length ? `${rap.snaps.length} organization(s)` : <Link href={`/systems/${sys.id}/raptor`}>Import a snapshot</Link>} />
      </div>
      <div className="grid g2">
        <div className="card tight">
          <h2>Ongoing assessments due (M-2)</h2>
          <div className="tw" style={{ maxHeight: 380 }}><table>
            <thead><tr><th>Control</th><th>Last assessed</th><th>Next due</th></tr></thead>
            <tbody>{due.slice(0, 200).map(({ r, next }) => (
              <tr key={r.control_id}>
                <td><Link href={`/systems/${sys.id}/controls/${r.control_id}`}><span className="mono">{r.label}</span> {r.title}</Link></td>
                <td className="small">{r.last_assessed ?? "Never"}</td>
                <td className="small">{next ? <Chip v={new Date(next).toISOString().slice(0, 10)} tone={next < now ? "bad" : "warn"} /> : <Chip v="Not assessed" tone="bad" />}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <p className="small" style={{ padding: "8px 16px" }}><Link href={`/systems/${sys.id}/assess`}>Plan a continuous monitoring assessment</Link> using the “due within 30 days” scope.</p>
        </div>
        <form action={saveChange} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} />{cur && <Hidden name="change_id" value={cur.id} />}
          <h2>{cur ? `Edit change #${cur.id}` : "Record a system or environment change (M-1)"}</h2>
          <label className="f">Title<input name="title" required defaultValue={cur?.title} disabled={!edit} /></label>
          <label className="f">Description<textarea name="description" defaultValue={cur?.description} disabled={!edit} style={{ minHeight: 50 }} /></label>
          <div className="row">
            <label className="f">Security impact<Select name="security_impact" required value={cur?.security_impact ?? "Not Analyzed"} options={["Not Analyzed", "None", "Low", "Moderate", "High"]} /></label>
            <label className="f">Status<Select name="status" required value={cur?.status ?? "Proposed"} options={["Proposed", "Approved", "Implemented", "Rejected"]} /></label>
          </div>
          <label className="f">Security impact analysis (CM-4)<textarea name="analysis" defaultValue={cur?.analysis} disabled={!edit} style={{ minHeight: 50 }} /></label>
          <label className="f">Affected controls<input name="affected_controls" defaultValue={cur?.affected_controls} disabled={!edit} placeholder="CM-2, SC-7" /></label>
          <label className="chk"><input type="checkbox" name="reauth_required" defaultChecked={!!cur?.reauth_required} disabled={!edit} /> Significant change: reauthorization required (M-4, M-6)</label>
          {edit && <div className="actions"><button className="pri">{cur ? "Save change" : "Record change"}</button>{cur && <Link href={back}>Cancel</Link>}</div>}
        </form>
      </div>
      <div className="card tight">
        <h2>Change log</h2>
        <table>
          <thead><tr><th>#</th><th>Change</th><th>Security impact</th><th>Status</th><th>Reauthorization</th><th>Logged</th></tr></thead>
          <tbody>{changes.map((c) => (
            <tr key={c.id}>
              <td>{c.id}</td><td><Link href={`${back}?edit=${c.id}`}>{c.title}</Link><div className="small mut">{c.affected_controls}</div></td>
              <td><Chip v={c.security_impact} /></td><td><Chip v={c.status} /></td><td>{c.reauth_required ? <Chip v="Required" tone="bad" /> : "—"}</td><td className="small">{fmtDate(c.created_at)}</td>
            </tr>
          ))}</tbody>
        </table>
        {!changes.length && <div className="empty">No changes recorded.</div>}
      </div>
      {can(["SO", "AO"]) && !sys.disposed_at && (
        <details className="card">
          <summary>System disposal (M-7)</summary>
          <form action={disposeSystem} style={{ marginTop: 10 }}>
            <Back to={back} /><Hidden name="system_id" value={sys.id} />
            <p className="small">Decommissioning marks the system disposed and its authorization decommissioned. All records are kept.</p>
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
