import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { incidentsAcross, incidentFilterOf, incidentMatches, catName, reportTone, timeLeft, INCIDENT_FILTERS, CLOSED_LOOKBACK_DAYS } from "@/lib/incidents";
import { systemIdsUnder } from "@/lib/orgs";
import { UnitFilter } from "@/components/UnitFilter";
import { Chip, Kpi } from "@/components/ui";

export const metadata = { title: "Incidents (all systems)" };
export const dynamic = "force-dynamic";

const utc = (t: string | null) => (t ? t.slice(0, 16).replace("T", " ") : "—");

export default async function IncidentsAcross({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const show = incidentFilterOf(sp.show);
  const unit = Number(sp.unit) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const all = incidentsAcross(u).filter((i) => !under || under.has(i.system_id));
  const rows = all.filter((i) => incidentMatches(i, show));
  const open = all.filter((i) => i.stage !== "Closed");
  const qs = (k: string) => { const p = new URLSearchParams(); if (k !== "attention") p.set("show", k); if (unit) p.set("unit", String(unit)); const s = p.toString(); return s ? `?${s}` : ""; };
  return (
    <>
      <div className="head"><div><h1>Incidents</h1><div className="sub">Incidents and reportable events on every system you can see: all open ones, and those closed in the last {CLOSED_LOOKBACK_DAYS} days (IR-4, IR-5, IR-6). Reporting deadlines run from detection, as set under Settings &amp; data. Each system keeps its full history under its Incidents tab.</div></div></div>
      <UnitFilter unit={unit} keep={show === "attention" ? {} : { show }} />
      <div className="grid g4">
        <Kpi l="Open" v={open.length} h={`On ${new Set(open.map((i) => i.system_id)).size} system(s)`} />
        <Kpi l="Reports overdue (IR-6)" v={open.filter((i) => i.report.state === "Overdue").length} h={`${open.filter((i) => i.report.state === "Due").length} still due`} />
        <Kpi l="PII involved" v={open.filter((i) => i.pii).length} h="Open incidents that may be breaches" />
        <Kpi l={`Closed in ${CLOSED_LOOKBACK_DAYS} days`} v={all.length - open.length} h={`${all.filter((i) => i.report.state === "Reported late").length} reported late`} />
      </div>
      <div className="card">
        <nav className="actions" aria-label="Show incidents" style={{ marginBottom: 8 }}>
          {INCIDENT_FILTERS.map(([k, label]) => (
            <Link key={k} className={`btn sm ${k === show ? "pri" : ""}`} aria-current={k === show ? "page" : undefined} href={`/incidents${qs(k)}`}>{label} ({all.filter((i) => incidentMatches(i, k)).length})</Link>
          ))}
          <a className="btn sm" href={`/api/incidents/csv${qs(show)}`}>Download CSV</a>
        </nav>
        {rows.length === 0 ? <p className="small mut">No incidents match.</p> : (
          <div className="tx"><table>
            <thead><tr><th scope="col">System</th><th scope="col">Incident</th><th scope="col">Category</th><th scope="col">Stage</th><th scope="col">Detected (UTC)</th><th scope="col">External report</th></tr></thead>
            <tbody>{rows.map((i) => (
              <tr key={i.id}>
                <td><Link href={`/systems/${i.system_id}/incidents`}>{i.acronym || i.system}</Link></td>
                <td><Link href={`/systems/${i.system_id}/incidents/${i.id}`}><b>#{i.id} {i.title}</b></Link>{!!i.pii && <> <Chip v="PII" tone="bad" /></>}<div className="small mut">{i.impact} impact</div></td>
                <td className="small">{catName(i.category)}</td>
                <td><Chip v={i.stage} tone={i.stage === "Closed" ? "ok" : undefined} />{i.closed_at && <div className="small mut">{utc(i.closed_at)}</div>}</td>
                <td className="small nowrap">{utc(i.detected_at)}</td>
                <td className="small"><Chip v={i.report.state} tone={reportTone(i.report.state)} />{i.report.state === "Due" && timeLeft(i.report.minutesLeft)}{i.report_ref && <div className="mut">{i.report_to} · {i.report_ref}</div>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
