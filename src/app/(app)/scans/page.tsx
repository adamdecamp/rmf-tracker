import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { scanAcross, scanFilterOf, scanMatches, SCAN_FILTERS, SCAN_MAX_AGE_DAYS } from "@/lib/scan";
import { systemIdsUnder } from "@/lib/orgs";
import { UnitFilter } from "@/components/UnitFilter";
import { Kpi } from "@/components/ui";

export const metadata = { title: "Vulnerability scans (all systems)" };
export const dynamic = "force-dynamic";

const bad = (n: number) => (n ? <b style={{ color: "var(--bad)" }}>{n}</b> : 0);

export default async function ScansAcross({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const show = scanFilterOf(sp.show);
  const unit = Number(sp.unit) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const all = scanAcross(u).filter((x) => !under || under.has(x.s.id));
  const rows = all.filter((x) => scanMatches(x.sum, show));
  const qs = (k: string) => { const p = new URLSearchParams(); if (k !== "attention") p.set("show", k); if (unit) p.set("unit", String(unit)); const s = p.toString(); return s ? `?${s}` : ""; };
  const count = (f: (x: (typeof all)[number]) => boolean) => all.filter(f).length;
  const sum = (f: (x: (typeof all)[number]) => number) => all.reduce((n, x) => n + f(x), 0);
  return (
    <>
      <div className="head"><div><h1>Vulnerability scans</h1><div className="sub">The current scan results of each system you can see, as its Scans tab sums them: vulnerabilities past their remediation date (the category window set under Settings, or an earlier IAVM or CISA KEV date; SI-2), known exploited vulnerabilities, open findings by category, and hosts not scanned in {SCAN_MAX_AGE_DAYS} days or scanned without credentials (RA-5, RA-5(5)). Past-date and known-exploited counts are by plugin; category counts are instances.</div></div></div>
      <UnitFilter unit={unit} keep={show === "attention" ? {} : { show }} />
      <div className="grid g4">
        <Kpi l="Past remediation date" v={sum((x) => x.sum.overdue)} h={`${sum((x) => x.sum.overdueCat1)} CAT I, on ${count((x) => x.sum.overdue > 0)} system(s)`} />
        <Kpi l="Known exploited" v={sum((x) => x.sum.kev)} h={`${sum((x) => x.sum.kevOverdue)} past their date`} />
        <Kpi l="Open CAT I" v={sum((x) => x.sum.cat1)} h={`${sum((x) => x.sum.cat2)} CAT II, ${sum((x) => x.sum.cat3)} CAT III`} />
        <Kpi l={`Not scanned in ${SCAN_MAX_AGE_DAYS} days`} v={sum((x) => x.sum.stale)} h={`Of ${sum((x) => x.sum.hosts)} host(s); ${sum((x) => x.sum.hosts - x.sum.credentialed)} without credentials`} />
      </div>
      <div className="card">
        <nav className="actions" aria-label="Show systems" style={{ marginBottom: 8 }}>
          {SCAN_FILTERS.map(([k, label]) => (
            <Link key={k} className={`btn sm ${k === show ? "pri" : ""}`} aria-current={k === show ? "page" : undefined} href={`/scans${qs(k)}`}>{label} ({count((x) => scanMatches(x.sum, k))})</Link>
          ))}
          <a className="btn sm" href={`/api/scans/csv${qs(show)}`}>Download CSV</a>
        </nav>
        {rows.length === 0 ? <p className="small mut">No systems match.</p> : (
          <div className="tx"><table>
            <thead><tr><th scope="col">System</th><th scope="col" className="num">Hosts</th><th scope="col" className="num">Not scanned lately</th><th scope="col" className="num">Past remediation date</th><th scope="col" className="num">Known exploited</th><th scope="col" className="num">Open CAT I</th><th scope="col" className="num">Open CAT II</th><th scope="col" className="num">Open CAT III</th><th scope="col">Newest scan</th></tr></thead>
            <tbody>{rows.map(({ s, sum: c }) => (
              <tr key={s.id}>
                <td><Link href={`/systems/${s.id}/scans`}>{s.acronym || s.name}</Link>{s.acronym && <div className="small mut">{s.name}</div>}</td>
                <td className="num">{c.hosts ? c.hosts : <span className="mut">None</span>}{c.hosts > c.credentialed && <div className="small mut">{c.hosts - c.credentialed} without credentials</div>}</td>
                <td className="num">{c.stale}</td>
                <td className="num">{bad(c.overdue)}{c.overdueCat1 > 0 && <div className="small mut">{c.overdueCat1} CAT I</div>}</td>
                <td className="num">{c.kev}{c.kevOverdue > 0 && <div className="small" style={{ color: "var(--bad)" }}>{c.kevOverdue} past date</div>}</td>
                <td className="num">{c.cat1}</td>
                <td className="num">{c.cat2}</td>
                <td className="num">{c.cat3}</td>
                <td className="small nowrap">{c.newest ? c.newest.slice(0, 10) : "—"}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
