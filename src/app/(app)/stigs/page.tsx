import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { stigAcross, stigFilterOf, stigMatches, STIG_FILTERS } from "@/lib/stig";
import { systemIdsUnder } from "@/lib/orgs";
import { UnitFilter } from "@/components/UnitFilter";
import { Kpi } from "@/components/ui";

export const metadata = { title: "STIG checklists (all systems)" };
export const dynamic = "force-dynamic";

const bad = (n: number) => (n ? <b style={{ color: "var(--bad)" }}>{n}</b> : 0);

export default async function StigsAcross({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const show = stigFilterOf(sp.show);
  const unit = Number(sp.unit) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const all = stigAcross(u).filter((x) => !under || under.has(x.s.id));
  const rows = all.filter((x) => stigMatches(x.sum, show));
  const qs = (k: string) => { const p = new URLSearchParams(); if (k !== "attention") p.set("show", k); if (unit) p.set("unit", String(unit)); const s = p.toString(); return s ? `?${s}` : ""; };
  const count = (f: (x: (typeof all)[number]) => boolean) => all.filter(f).length;
  const sum = (f: (x: (typeof all)[number]) => number) => all.reduce((n, x) => n + f(x), 0);
  return (
    <>
      <div className="head"><div><h1>STIG checklists</h1><div className="sub">The current DISA STIG checklists of each system you can see, summed as its STIGs tab sums them: open findings by category, findings not yet reviewed, and compliance (Not a Finding as a share of the applicable findings reviewed). A checklist replaced by a later import of the same host and STIG doesn&apos;t count.</div></div></div>
      <UnitFilter unit={unit} keep={show === "attention" ? {} : { show }} />
      <div className="grid g4">
        <Kpi l="Open CAT I" v={sum((x) => x.sum.cat1)} h={`On ${count((x) => x.sum.cat1 > 0)} system(s)`} />
        <Kpi l="Open CAT II and III" v={sum((x) => x.sum.cat2 + x.sum.cat3)} h={`${sum((x) => x.sum.cat2)} CAT II`} />
        <Kpi l="Not reviewed" v={sum((x) => x.sum.notReviewed)} h={`On ${count((x) => x.sum.notReviewed > 0)} system(s)`} />
        <Kpi l="Checklists" v={sum((x) => x.sum.checklists)} h={`${sum((x) => x.sum.hosts)} host(s); ${count((x) => x.sum.checklists === 0)} system(s) with none`} />
      </div>
      <div className="card">
        <nav className="actions" aria-label="Show systems" style={{ marginBottom: 8 }}>
          {STIG_FILTERS.map(([k, label]) => (
            <Link key={k} className={`btn sm ${k === show ? "pri" : ""}`} aria-current={k === show ? "page" : undefined} href={`/stigs${qs(k)}`}>{label} ({count((x) => stigMatches(x.sum, k))})</Link>
          ))}
          <a className="btn sm" href={`/api/stigs/csv${qs(show)}`}>Download CSV</a>
        </nav>
        {rows.length === 0 ? <p className="small mut">No systems match.</p> : (
          <div className="tx"><table>
            <thead><tr><th scope="col">System</th><th scope="col" className="num">Checklists</th><th scope="col" className="num">Open CAT I</th><th scope="col" className="num">Open CAT II</th><th scope="col" className="num">Open CAT III</th><th scope="col" className="num">Not reviewed</th><th scope="col" className="num">Compliance</th><th scope="col">Oldest import</th></tr></thead>
            <tbody>{rows.map(({ s, sum: c }) => (
              <tr key={s.id}>
                <td><Link href={`/systems/${s.id}/stigs`}>{s.acronym || s.name}</Link>{s.acronym && <div className="small mut">{s.name}</div>}</td>
                <td className="num">{c.checklists ? c.checklists : <span className="mut">None</span>}{c.hosts > 0 && <div className="small mut">{c.hosts} host(s)</div>}</td>
                <td className="num">{bad(c.cat1)}</td>
                <td className="num">{c.cat2}</td>
                <td className="num">{c.cat3}</td>
                <td className="num">{c.notReviewed}</td>
                <td className="num">{c.compliance == null ? "—" : `${c.compliance}%`}</td>
                <td className="small nowrap">{c.oldest ? c.oldest.slice(0, 10) : "—"}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
