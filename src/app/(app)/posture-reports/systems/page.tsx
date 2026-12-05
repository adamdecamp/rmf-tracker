import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { canViewPosture, latestPostureReports, reportedSystems, filterSystems, SYSTEM_SHOWS, type SystemShow } from "@/lib/posture-report";
import { Chip, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Reported systems" };
export const dynamic = "force-dynamic";

/**
 * Every system the organizations below reported, from the latest report of each that included a summary per system,
 * with what needs attention, so headquarters can find (say) every expired authorization across them.
 */
export default async function ReportedSystems({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  if (!canViewPosture(u)) notFound();
  const sp = await searchParams;
  const show = (SYSTEM_SHOWS.find(([k]) => k === sp.show)?.[0] ?? "all") as SystemShow, q = (sp.q ?? "").slice(0, 100);
  const today = new Date().toISOString().slice(0, 10);
  const { rows, without } = reportedSystems(latestPostureReports().map((o) => o.latest), today);
  const shown = filterSystems(rows, show, q);
  const hasCtl = shown.some((r) => r.system.controls), hasFw = shown.some((r) => r.system.frameworks?.length);
  const qs = new URLSearchParams(Object.entries({ show: show === "all" ? "" : show, q }).filter(([, v]) => v)).toString();
  return (
    <>
      <p className="small"><Link href="/posture-reports">← Reported posture</Link></p>
      <div className="head"><div><h1>Reported systems</h1>
        <div className="sub">Every system in the latest posture report of each organization that included a summary per system, as that organization reported it, most in need of attention first.</div></div>
        {rows.length > 0 && <a className="btn" href={`/api/posture-reports/systems${qs ? `?${qs}` : ""}`}>Download CSV</a>}</div>
      {without.length > 0 && <div className="note small"><b>No summary per system</b> in the latest report from {without.join("; ")}. Ask them to tick &ldquo;Include a summary per system&rdquo; when they download it, or set it on their reporting source.</div>}
      <form method="get" className="card actions noprint" aria-label="Filter reported systems">
        <label className="small">Show <KeyedSelect name="show" defaultValue={show}>{SYSTEM_SHOWS.map(([k, l]) => <option key={k} value={k}>{l} ({filterSystems(rows, k).length})</option>)}</KeyedSelect></label>
        <label className="small">Search <input name="q" defaultValue={q} maxLength={100} placeholder="System, acronym or organization" /></label>
        <button className="sm">Show</button>
      </form>
      {!rows.length ? <p className="mut">No received report includes a summary per system yet.</p> : !shown.length ? <p className="mut">No reported system matches.</p> : (
        <section className="card tight" aria-label="Reported systems">
          <p className="small mut" style={{ padding: "10px 12px 0", margin: 0 }}>{shown.length} of {rows.length} system{rows.length === 1 ? "" : "s"}.</p>
          <div className="tw"><table className="small">
            <thead><tr><th scope="col">System</th><th scope="col">Organization</th><th scope="col">Needs attention</th><th scope="col">Impact</th><th scope="col">Authorization</th><th scope="col" className="num">POA&amp;M open / late</th>{hasCtl && <th scope="col" className="num">Controls implemented / assessed</th>}{hasFw && <th scope="col">Frameworks</th>}</tr></thead>
            <tbody>{shown.map((r, i) => { const s = r.system; return (
              <tr key={`${r.report_id}-${i}`}>
                <td>{s.name}{s.acronym && <span className="mut"> ({s.acronym})</span>}</td>
                <td><Link href={`/posture-reports/${r.report_id}`}>{r.organization}</Link>{r.unit && <div className="mut">{r.unit}</div>}<div className="mut nowrap">as of {r.as_of.slice(0, 10)}{r.came_through ? `, through ${r.came_through}` : ""}</div></td>
                <td>{r.flags.length ? r.flags.map((f, j) => <div key={j}><Chip v={f.text} tone={f.tone} /></div>) : <span className="mut">nothing flagged</span>}</td>
                <td>{s.impact ?? "—"}{s.baseline && <div className="mut">{s.baseline}</div>}</td>
                <td>{s.authorization}{s.ato_expires && <div className="mut nowrap">expires {s.ato_expires}</div>}</td>
                <td className="num">{s.poam_open} / {s.poam_late}</td>
                {hasCtl && <td className="num nowrap">{s.controls ? <>{s.controls.implemented_pct}% / {s.controls.assessed_pct}%<div className="mut">of {s.controls.total}</div></> : "—"}</td>}
                {hasFw && <td>{s.frameworks?.length ? s.frameworks.map((f) => `${f.framework}: ${f.state}${f.score != null && f.max ? ` (${f.score} of ${f.max})` : ""}`).join("; ") : "—"}</td>}
              </tr>); })}</tbody>
          </table></div>
        </section>)}
      <p className="small mut">Figures are as each organization reported them; their own RAMP holds the records. An authorization is flagged when it has expired or expires within 90 days, or when the system isn&apos;t authorized.</p>
    </>
  );
}
