import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { inventoryAcross, inventoryFilterOf, inventoryMatches, INVENTORY_FILTERS } from "@/lib/inventory";
import { systemIdsUnder } from "@/lib/orgs";
import { UnitFilter } from "@/components/UnitFilter";
import { Kpi } from "@/components/ui";

export const metadata = { title: "Inventory (all systems)" };
export const dynamic = "force-dynamic";

const bad = (n: number) => (n ? <b style={{ color: "var(--bad)" }}>{n}</b> : 0);

export default async function InventoryAcross({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const show = inventoryFilterOf(sp.show);
  const unit = Number(sp.unit) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const all = inventoryAcross(u).filter((x) => !under || under.has(x.s.id));
  const rows = all.filter((x) => inventoryMatches(x.sum, show));
  const qs = (k: string) => { const p = new URLSearchParams(); if (k !== "attention") p.set("show", k); if (unit) p.set("unit", String(unit)); const s = p.toString(); return s ? `?${s}` : ""; };
  const count = (f: (x: (typeof all)[number]) => boolean) => all.filter(f).length;
  const sum = (f: (x: (typeof all)[number]) => number) => all.reduce((n, x) => n + f(x), 0);
  const comps = (x: (typeof all)[number]) => x.sum.hw + x.sum.sw + x.sum.other;
  return (
    <>
      <div className="head"><div><h1>Inventory</h1><div className="sub">The hardware and software inventory of each system you can see (CM-8), with end of vendor support (SA-22) and the hosts its scans and security tools saw, as its Inventory tab shows them: components past end of support without an extension or a documented exception, hosts whose scans report unsupported software, and hosts not in the hardware inventory.</div></div></div>
      <UnitFilter unit={unit} keep={show === "attention" ? {} : { show }} />
      <div className="grid g4">
        <Kpi l="Past end of support" v={sum((x) => x.sum.unsupported)} h={`On ${count((x) => x.sum.unsupported > 0)} system(s); ${sum((x) => x.sum.exception)} more covered by an exception`} />
        <Kpi l="Hosts with unsupported software" v={sum((x) => x.sum.seolHosts)} h={`Reported by scans on ${count((x) => x.sum.seolHosts > 0)} system(s)`} />
        <Kpi l="Hosts not in the inventory" v={sum((x) => x.sum.unmanaged)} h={`Of ${sum((x) => x.sum.scanned)} host(s) seen, on ${count((x) => x.sum.unmanaged > 0)} system(s)`} />
        <Kpi l="Components" v={sum(comps)} h={`${sum((x) => x.sum.soon)} ending within a year, ${sum((x) => x.sum.unknown)} with no end-of-support date; ${count((x) => comps(x) === 0)} system(s) with no inventory`} />
      </div>
      <div className="card">
        <nav className="actions" aria-label="Show systems" style={{ marginBottom: 8 }}>
          {INVENTORY_FILTERS.map(([k, label]) => (
            <Link key={k} className={`btn sm ${k === show ? "pri" : ""}`} aria-current={k === show ? "page" : undefined} href={`/inventory${qs(k)}`}>{label} ({count((x) => inventoryMatches(x.sum, k))})</Link>
          ))}
          <a className="btn sm" href={`/api/inventory/csv${qs(show)}`}>Download CSV</a>
        </nav>
        {rows.length === 0 ? <p className="small mut">No systems match.</p> : (
          <div className="tx"><table>
            <thead><tr><th scope="col">System</th><th scope="col" className="num">Hardware</th><th scope="col" className="num">Software</th><th scope="col" className="num">Past end of support</th><th scope="col" className="num">Ending within a year</th><th scope="col" className="num">End of support unknown</th><th scope="col" className="num">Hosts seen</th><th scope="col" className="num">Not in the inventory</th><th scope="col" className="num">Hosts with unsupported software</th></tr></thead>
            <tbody>{rows.map(({ s, sum: c }) => (
              <tr key={s.id}>
                <td><Link href={`/systems/${s.id}/inventory`}>{s.acronym || s.name}</Link>{s.acronym && <div className="small mut">{s.name}</div>}</td>
                <td className="num">{c.hw}</td>
                <td className="num">{c.sw}{c.other > 0 && <div className="small mut">{c.other} other</div>}</td>
                <td className="num">{bad(c.unsupported)}{c.exception > 0 && <div className="small mut">{c.exception} with exception</div>}</td>
                <td className="num">{c.soon}</td>
                <td className="num">{c.unknown}{c.suggest > 0 && <div className="small mut">{c.suggest} reference date(s)</div>}</td>
                <td className="num">{c.scanned}</td>
                <td className="num">{bad(c.unmanaged)}</td>
                <td className="num">{bad(c.seolHosts)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
