import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { myWork } from "@/lib/assign";
import { Chip, Kpi } from "@/components/ui";

export const metadata = { title: "My work" };

const TONE: Record<string, string> = { Late: "bad", "Due soon": "warn", "No date": "", Open: "info", "Not implemented": "warn", "Assessment overdue": "bad", "Never assessed": "" };

export default async function MyWork() {
  const u = await requireUser();
  const w = myWork(u);
  const sys = (x: { system: string; acronym: string | null }) => x.acronym || x.system;
  return (
    <>
      <div className="head"><div><h1>My work</h1><div className="sub">POA&amp;M items and controls you own, and evidence requests assigned to you. Reviews and approvals waiting on your role are under <Link href="/approvals">Approvals</Link>.</div></div></div>
      <div className="grid g4">
        <Kpi l="POA&M items I own" v={w.poams.length} h={`${w.poams.filter((p) => p.state === "Late").length} late · ${w.poams.filter((p) => p.state === "Due soon").length} due within 14 days`} />
        <Kpi l="Controls I own" v={w.ownedControls} h={`${w.controls.length} need attention`} />
        <Kpi l="Evidence requests" v={w.evidence.length} h="Waiting for your response" />
        <Kpi l="Needs attention now" v={<span style={{ color: w.attention ? "var(--bad)" : undefined }}>{w.attention}</span>} h="Late or due-soon items and overdue assessments" />
      </div>
      <section className="card tight" aria-labelledby="h-poam">
        <h2 id="h-poam" style={{ padding: "10px 12px 0" }}>POA&amp;M items</h2>
        <table>
          <thead><tr><th>System</th><th>Item</th><th>Severity</th><th>Scheduled</th><th>State</th></tr></thead>
          <tbody>{w.poams.map((p) => (
            <tr key={p.id}><td className="small"><Link href={`/systems/${p.system_id}/poam`}>{sys(p)}</Link></td><td><Link href={`/systems/${p.system_id}/poam/${p.id}`}>#{p.id} {p.weakness}</Link></td><td><Chip v={p.severity} /></td><td className="small nowrap">{p.scheduled_completion ?? "—"}</td><td><Chip v={p.state} tone={TONE[p.state]} /></td></tr>
          ))}</tbody>
        </table>
        {!w.poams.length && <div className="empty">You don&apos;t own any open POA&amp;M items.</div>}
      </section>
      <section className="card tight" aria-labelledby="h-ctl">
        <h2 id="h-ctl" style={{ padding: "10px 12px 0" }}>Controls needing attention</h2>
        <table>
          <thead><tr><th>System</th><th>Control</th><th>Implementation</th><th>Assessment</th><th>Needs</th></tr></thead>
          <tbody>{w.controls.map((c) => (
            <tr key={`${c.system_id}-${c.control_id}`}><td className="small"><Link href={`/systems/${c.system_id}/controls?mine=1`}>{sys(c)}</Link></td><td><Link href={`/systems/${c.system_id}/controls/${c.control_id}`}><b className="mono">{c.label}</b> {c.title}</Link></td><td><Chip v={c.impl} /></td><td><Chip v={c.assess} /></td><td><Chip v={c.need!} tone={TONE[c.need!]} /></td></tr>
          ))}</tbody>
        </table>
        {!w.controls.length && <div className="empty">{w.ownedControls ? "Every control you own is implemented and its assessment is current." : "You don't own any controls."}</div>}
      </section>
      {w.evidence.length > 0 && (
        <section className="card tight" aria-labelledby="h-ev">
          <h2 id="h-ev" style={{ padding: "10px 12px 0" }}>Evidence requests</h2>
          <table>
            <thead><tr><th>System</th><th>Request</th><th>Due</th><th>Status</th></tr></thead>
            <tbody>{w.evidence.map((e) => (
              <tr key={e.id}><td className="small">{e.system_name}</td><td><Link href={`/systems/${e.system_id}/evidence?r=${e.id}#request`}>#{e.id} {e.title}</Link></td><td className="small nowrap">{e.due_date ?? "—"}</td><td><Chip v={e.status} /></td></tr>
            ))}</tbody>
          </table>
        </section>
      )}
    </>
  );
}
