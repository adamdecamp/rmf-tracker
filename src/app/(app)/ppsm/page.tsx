import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { ppsmAcross, ppsmFilterOf, ppsmMatches, PPSM_FILTERS } from "@/lib/ppsm";
import { systemIdsUnder } from "@/lib/orgs";
import { UnitFilter } from "@/components/UnitFilter";
import { Kpi } from "@/components/ui";

export const metadata = { title: "Ports and protocols (all systems)" };
export const dynamic = "force-dynamic";

const bad = (n: number) => (n ? <b style={{ color: "var(--bad)" }}>{n}</b> : 0);

export default async function PpsmAcross({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const show = ppsmFilterOf(sp.show);
  const unit = Number(sp.unit) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const all = ppsmAcross(u).filter((x) => !under || under.has(x.s.id));
  const rows = all.filter((x) => ppsmMatches(x.sum, show));
  const qs = (k: string) => { const p = new URLSearchParams(); if (k !== "attention") p.set("show", k); if (unit) p.set("unit", String(unit)); const s = p.toString(); return s ? `?${s}` : ""; };
  const count = (f: (x: (typeof all)[number]) => boolean) => all.filter(f).length;
  const sum = (f: (x: (typeof all)[number]) => number) => all.reduce((n, x) => n + f(x), 0);
  return (
    <>
      <div className="head"><div><h1>Ports and protocols</h1><div className="sub">The ports, protocols and services registry of each system you can see (DoDI 8551.01, CM-7), compared with the ports its current scans saw open, as its PPSM tab compares them: ports open but not registered, entries in use that the CAL rates Red, entries pending review or not yet checked against the CAL, and entries that disagree with the system&apos;s registration profile.</div></div></div>
      <UnitFilter unit={unit} keep={show === "attention" ? {} : { show }} />
      <div className="grid g4">
        <Kpi l="Open ports not registered" v={sum((x) => x.sum.undeclared)} h={`On ${sum((x) => x.sum.undeclaredHosts)} host(s), ${count((x) => x.sum.undeclared > 0)} system(s)`} />
        <Kpi l="CAL Red in use" v={sum((x) => x.sum.red)} h={`On ${count((x) => x.sum.red > 0)} system(s)`} />
        <Kpi l="Pending review" v={sum((x) => x.sum.pending)} h={`${sum((x) => x.sum.unchecked)} not checked against the CAL`} />
        <Kpi l="Entries in use" v={sum((x) => x.sum.active)} h={`${sum((x) => x.sum.mismatched)} disagree with the registration; ${count((x) => x.sum.active === 0)} system(s) with no registry`} />
      </div>
      <div className="card">
        <nav className="actions" aria-label="Show systems" style={{ marginBottom: 8 }}>
          {PPSM_FILTERS.map(([k, label]) => (
            <Link key={k} className={`btn sm ${k === show ? "pri" : ""}`} aria-current={k === show ? "page" : undefined} href={`/ppsm${qs(k)}`}>{label} ({count((x) => ppsmMatches(x.sum, k))})</Link>
          ))}
          <a className="btn sm" href={`/api/ppsm/csv${qs(show)}`}>Download CSV</a>
        </nav>
        {rows.length === 0 ? <p className="small mut">No systems match.</p> : (
          <div className="tx"><table>
            <thead><tr><th scope="col">System</th><th scope="col" className="num">Entries in use</th><th scope="col" className="num">Open ports not registered</th><th scope="col" className="num">CAL Red</th><th scope="col" className="num">Pending review</th><th scope="col" className="num">CAL not checked</th><th scope="col" className="num">Disagree with registration</th><th scope="col" className="num">Hosts scanned</th></tr></thead>
            <tbody>{rows.map(({ s, sum: c }) => (
              <tr key={s.id}>
                <td><Link href={`/systems/${s.id}/ppsm`}>{s.acronym || s.name}</Link>{s.acronym && <div className="small mut">{s.name}</div>}</td>
                <td className="num">{c.active ? c.active : <span className="mut">None</span>}</td>
                <td className="num">{bad(c.undeclared)}{c.undeclaredHosts > 0 && <div className="small mut">on {c.undeclaredHosts} host(s)</div>}</td>
                <td className="num">{bad(c.red)}</td>
                <td className="num">{c.pending}</td>
                <td className="num">{c.unchecked}</td>
                <td className="num">{c.mismatched}</td>
                <td className="num">{c.scanned}{c.withoutPorts > 0 && <div className="small mut">{c.withoutPorts} without port data</div>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
