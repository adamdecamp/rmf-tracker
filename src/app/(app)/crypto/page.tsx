import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { cryptoAcross, cryptoFilterOf, cryptoMatches, unplannedPq, CRYPTO_FILTERS, SUNSET_SOON_DAYS } from "@/lib/crypto";
import { systemIdsUnder } from "@/lib/orgs";
import { UnitFilter } from "@/components/UnitFilter";
import { Chip, Kpi } from "@/components/ui";

export const metadata = { title: "Cryptography (all systems)" };
export const dynamic = "force-dynamic";

const bad = (n: number) => (n ? <b style={{ color: "var(--bad)" }}>{n}</b> : 0);

export default async function CryptoAcrossPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const show = cryptoFilterOf(sp.show);
  const unit = Number(sp.unit) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const all = cryptoAcross(u).filter((x) => !under || under.has(x.s.id));
  const rows = all.filter((x) => cryptoMatches(x.sum, show));
  const qs = (k: string) => { const p = new URLSearchParams(); if (k !== "attention") p.set("show", k); if (unit) p.set("unit", String(unit)); const s = p.toString(); return s ? `?${s}` : ""; };
  const count = (f: (x: (typeof all)[number]) => boolean) => all.filter(f).length;
  const sum = (f: (x: (typeof all)[number]) => number) => all.reduce((n, x) => n + f(x), 0);
  return (
    <>
      <div className="head"><div><h1>Cryptography</h1><div className="sub">The cryptographic inventory of each system you can see, as its Cryptography tab checks it: CUI protected without FIPS-validated cryptography (SP 800-171 3.13.11, SC-13), module validations revoked, historical or sunsetting within {SUNSET_SOON_DAYS} days, and public-key cryptography a quantum computer could break with no migration plan (NSM-10, OMB M-23-02). Retired uses are left out.</div></div></div>
      <UnitFilter unit={unit} keep={show === "attention" ? {} : { show }} />
      <div className="grid g4">
        <Kpi l="Uses with issues" v={sum((x) => x.sum.issues)} h={`On ${count((x) => x.sum.issues > 0)} system(s)`} />
        <Kpi l="CUI without FIPS" v={sum((x) => x.sum.cuiNotValidated)} h={`Of ${sum((x) => x.sum.cui)} use(s) protecting CUI`} />
        <Kpi l="Validation lapsing" v={sum((x) => x.sum.lapsing)} h="Revoked, historical or sunsetting" />
        <Kpi l="No post-quantum plan" v={sum((x) => unplannedPq(x.sum))} h={`Of ${sum((x) => x.sum.vulnerable)} quantum-vulnerable use(s); ${count((x) => x.sum.total === 0)} system(s) with no inventory`} />
      </div>
      <div className="card">
        <nav className="actions" aria-label="Show systems" style={{ marginBottom: 8 }}>
          {CRYPTO_FILTERS.map(([k, label]) => (
            <Link key={k} className={`btn sm ${k === show ? "pri" : ""}`} aria-current={k === show ? "page" : undefined} href={`/crypto${qs(k)}`}>{label} ({count((x) => cryptoMatches(x.sum, k))})</Link>
          ))}
          <a className="btn sm" href={`/api/crypto/systems/csv${qs(show)}`}>Download CSV</a>
          <a className="btn sm" href={`/api/crypto/csv${unit ? `?unit=${unit}` : ""}`}>Every use (CSV)</a>
          <a className="btn sm" href={`/api/crypto/csv?quantum=vulnerable${unit ? `&unit=${unit}` : ""}`}>Quantum-vulnerable uses (CSV)</a>
        </nav>
        {rows.length === 0 ? <p className="small mut">No systems match.</p> : (
          <div className="tx"><table>
            <thead><tr><th scope="col">System</th><th scope="col" className="num">Uses</th><th scope="col" className="num">With issues</th><th scope="col" className="num">CUI without FIPS</th><th scope="col" className="num">Not validated</th><th scope="col" className="num">Validation lapsing</th><th scope="col" className="num">Quantum-vulnerable</th><th scope="col" className="num">No post-quantum plan</th></tr></thead>
            <tbody>{rows.map(({ s, sum: c }) => (
              <tr key={s.id}>
                <td><Link href={`/systems/${s.id}/crypto`}>{s.acronym || s.name}</Link>{c.nss && <> <Chip v="NSS" tone="info" /></>}{s.acronym && <div className="small mut">{s.name}</div>}</td>
                <td className="num">{c.total ? c.total : <span className="mut">None recorded</span>}{c.planned > 0 && <div className="small mut">{c.planned} planned</div>}</td>
                <td className="num">{bad(c.issues)}</td>
                <td className="num">{bad(c.cuiNotValidated)}</td>
                <td className="num">{c.notValidated}</td>
                <td className="num">{c.lapsing}</td>
                <td className="num">{c.vulnerable}</td>
                <td className="num">{unplannedPq(c)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
