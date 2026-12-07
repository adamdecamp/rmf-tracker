import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { scrmAcross, scrmFilterOf, scrmMatches, SCRM_FILTERS, REASSESS_MONTHS } from "@/lib/scrm";
import { systemIdsUnder } from "@/lib/orgs";
import { UnitFilter } from "@/components/UnitFilter";
import { Kpi } from "@/components/ui";

export const metadata = { title: "Supply chain (all systems)" };
export const dynamic = "force-dynamic";

const bad = (n: number) => (n ? <b style={{ color: "var(--bad)" }}>{n}</b> : 0);

export default async function SupplyChainAcross({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const show = scrmFilterOf(sp.show);
  const unit = Number(sp.unit) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const all = scrmAcross(u).filter((x) => !under || under.has(x.s.id));
  const rows = all.filter((x) => scrmMatches(x.sum, show));
  const qs = (k: string) => { const p = new URLSearchParams(); if (k !== "attention") p.set("show", k); if (unit) p.set("unit", String(unit)); const s = p.toString(); return s ? `?${s}` : ""; };
  const count = (f: (x: (typeof all)[number]) => boolean) => all.filter(f).length;
  const sum = (f: (x: (typeof all)[number]) => number) => all.reduce((n, x) => n + f(x), 0);
  return (
    <>
      <div className="head"><div><h1>Supply chain</h1><div className="sub">Supply chain risk on each system you can see, as its Supply chain tab counts it: inventory, SBOM and supplier entries matching the prohibited-source list (FY2019 NDAA §889 and the entries set under Settings), open SBOM vulnerabilities, suppliers of High or Moderate criticality due a reassessment (every {REASSESS_MONTHS.High} months for High, {REASSESS_MONTHS.Moderate} for Moderate; SR-6), software with no SBOM, and inventory vendors missing from the supplier register (SR-3, SR-4, SR-5).</div></div></div>
      <UnitFilter unit={unit} keep={show === "attention" ? {} : { show }} />
      <div className="grid g4">
        <Kpi l="Prohibited sources" v={sum((x) => x.sum.prohibited)} h={`On ${count((x) => x.sum.prohibited > 0)} system(s)`} />
        <Kpi l="Critical or high open" v={sum((x) => x.sum.openSevere)} h={`${sum((x) => x.sum.openSevereUntracked)} not on the POA&M`} />
        <Kpi l="Supplier reassessments due" v={sum((x) => x.sum.suppliersOverdue)} h={`Of ${sum((x) => x.sum.suppliers)} supplier(s)`} />
        <Kpi l="Software without an SBOM" v={sum((x) => x.sum.softwareWithoutSbom)} h={`${sum((x) => x.sum.vendorsNotInRegister)} vendor(s) not in a register`} />
      </div>
      <div className="card">
        <nav className="actions" aria-label="Show systems" style={{ marginBottom: 8 }}>
          {SCRM_FILTERS.map(([k, label]) => (
            <Link key={k} className={`btn sm ${k === show ? "pri" : ""}`} aria-current={k === show ? "page" : undefined} href={`/supply-chain${qs(k)}`}>{label} ({count((x) => scrmMatches(x.sum, k))})</Link>
          ))}
          <a className="btn sm" href={`/api/supply-chain/csv${qs(show)}`}>Download CSV</a>
        </nav>
        {rows.length === 0 ? <p className="small mut">No systems match.</p> : (
          <div className="tx"><table>
            <thead><tr><th scope="col">System</th><th scope="col" className="num">Prohibited sources</th><th scope="col" className="num">Critical or high open</th><th scope="col" className="num">Not on the POA&amp;M</th><th scope="col" className="num">Supplier reassessments due</th><th scope="col" className="num">Software without an SBOM</th><th scope="col" className="num">Vendors not in the register</th></tr></thead>
            <tbody>{rows.map(({ s, sum: c }) => (
              <tr key={s.id}>
                <td><Link href={`/systems/${s.id}/supply-chain`}>{s.acronym || s.name}</Link>{s.acronym && <div className="small mut">{s.name}</div>}</td>
                <td className="num">{bad(c.prohibited)}</td>
                <td className="num">{c.openSevere}{c.openVulns > c.openSevere && <div className="small mut">{c.openVulns} open in all</div>}</td>
                <td className="num">{bad(c.openSevereUntracked)}</td>
                <td className="num">{c.suppliersOverdue}{c.suppliers > 0 && <div className="small mut">of {c.suppliers}</div>}</td>
                <td className="num">{c.softwareWithoutSbom}{c.sboms > 0 && <div className="small mut">{c.sboms} SBOM(s)</div>}</td>
                <td className="num">{c.vendorsNotInRegister}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
