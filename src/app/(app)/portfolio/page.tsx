import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { portfolioRows, flags, rollup } from "@/lib/portfolio";
import { BASELINE_FAMILIES, baselineFamily } from "@/lib/portfolio-core";
import { sumForecasts } from "@/lib/assess-schedule-core";
import { PrintButton } from "@/components/PrintButton";
import { Chip, Kpi } from "@/components/ui";
import { UnitFilter } from "@/components/UnitFilter";
import { systemIdsUnder } from "@/lib/orgs";

export const metadata = { title: "Portfolio report" };

export const dynamic = "force-dynamic";

export default async function Portfolio({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const unit = Number(sp.unit) || null;
  const u = await requireUser();
  const under = unit ? systemIdsUnder(unit) : null;
  const inUnit = portfolioRows(u).filter((r) => !under || under.has(r.id));
  // Baselines in use (live systems), and a filter by baseline family.
  const mix = BASELINE_FAMILIES.map((f) => ({ ...f, n: inUnit.filter((x) => !x.disposed && baselineFamily(x.baseline) === f.id).length })).filter((f) => f.n);
  const bl = BASELINE_FAMILIES.some((f) => f.id === sp.bl) ? sp.bl : null;
  const rows = inUnit.filter((r) => !bl || baselineFamily(r.baseline) === bl);
  const q = (b: string | null) => { const p = new URLSearchParams(); if (unit) p.set("unit", String(unit)); if (b) p.set("bl", b); const s = p.toString(); return s ? `?${s}` : ""; };
  const r = rollup(rows);
  const live = rows.filter((x) => !x.disposed);
  const attention = live.map((x) => ({ x, f: flags(x) })).filter((a) => a.f.length).sort((a, b) => b.f.filter((f) => f.level === "red").length - a.f.filter((f) => f.level === "red").length || b.f.length - a.f.length);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <div className="head">
        <div><h1>Portfolio report</h1><div className="sub">{getSetting("org_name")} · {live.length} system(s) you can see · {today}</div></div>
        <div className="actions noprint"><UnitFilter unit={unit} /><a className="btn" href={`/api/portfolio/csv${unit ? `?unit=${unit}` : ""}`}>Download CSV</a><a className="btn" href={`/api/crypto/csv${unit ? `?unit=${unit}` : ""}`}>Cryptographic inventory (CSV)</a><a className="btn" href={`/api/crypto/csv?quantum=vulnerable${unit ? `&unit=${unit}` : ""}`}>Quantum-vulnerable uses (CSV)</a><PrintButton /></div>
      </div>
      <div className="grid g4">
        <Kpi l="Authorized" v={`${r.authorized} of ${r.systems}`} h={`${r.authorizedPct}% · ${r.expired} expired · ${r.expiring90} expiring within 90 days · ${r.expiring180} within 180`} />
        <Kpi l="Open POA&M items" v={r.poamOpen} h={`${r.poamLate} late · ${r.poamHigh} High or Very High`} />
        <Kpi l="Vulnerabilities past due" v={<span style={{ color: r.scanOverdue ? "var(--bad)" : undefined }}>{r.scanOverdue}</span>} h={`${r.scanCat1} open CAT I scan instance(s) · ${r.stigCat1} open CAT I STIG finding(s)`} />
        <Kpi l="Systems needing action" v={<span style={{ color: r.red ? "var(--bad)" : undefined }}>{r.red}</span>} h={`${r.reviewsOverdue} reviews overdue · ${r.icNoAgreement} connections without agreement · ${r.privacyAttention} with privacy work · ${r.unsupported} unsupported components`} />
      </div>

      {mix.length > 0 && (
        <div className="card row noprint" style={{ alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span className="small"><b>Baselines in use:</b></span>
          <Link className={`btn sm ${!bl ? "pri" : ""}`} href={`/portfolio${q(null)}`}>All ({inUnit.filter((x) => !x.disposed).length})</Link>
          {mix.map((f) => <Link key={f.id} className={`btn sm ${bl === f.id ? "pri" : ""}`} href={`/portfolio${q(f.id)}`}>{f.name} ({f.n})</Link>)}
        </div>
      )}
      {(() => {
        // Controls coming due for assessment across the systems shown.
        const fc = sumForecasts(rows.filter((r) => !r.disposed && r.assessForecast).map((r) => r.assessForecast!), new Date().toISOString().slice(0, 10));
        const total = fc.neverAssessed + fc.overdue + fc.months.reduce((a, m) => a + m.due, 0) + fc.later;
        if (!total) return null;
        return (
          <div className="card">
            <h2>Control assessments coming due</h2>
            <p className="small" style={{ marginTop: 0 }}>Selected controls across these systems by when each is next due: its last assessment plus its assessment frequency.</p>
            <div className="tw"><table className="small">
              <thead><tr><th scope="col">Never assessed</th><th scope="col">Overdue</th>{fc.months.map((m) => <th key={m.month} scope="col" className="num nowrap">{m.month}</th>)}<th scope="col" className="num">Later</th></tr></thead>
              <tbody><tr><td className="num">{fc.neverAssessed}</td><td className="num" style={fc.overdue ? { color: "var(--bad)" } : undefined}>{fc.overdue}</td>{fc.months.map((m) => <td key={m.month} className="num">{m.due || ""}</td>)}<td className="num">{fc.later || ""}</td></tr></tbody>
            </table></div>
          </div>
        );
      })()}
      <div className="card">
        <h2>Needs attention</h2>
        {attention.length ? attention.map(({ x, f }) => (
          <div key={x.id} style={{ breakInside: "avoid", borderTop: "1px solid var(--line)", padding: "8px 0" }}>
            <b><Link href={`/systems/${x.id}`}>{x.name}</Link></b>{x.acronym && <span className="mut"> ({x.acronym})</span>} <span className="small mut">· {x.impact ?? "not categorized"} · {x.atoStatus}{x.atoExpiration ? ` to ${x.atoExpiration}` : ""}</span>
            <ul className="small" style={{ margin: "4px 0 0", paddingLeft: 18 }}>{f.map((fl, i) => <li key={i} style={{ color: fl.level === "red" ? "var(--bad)" : undefined }}>{fl.text}</li>)}</ul>
          </div>
        )) : <p className="small">Nothing needs attention across your systems.</p>}
      </div>

      <div className="card tight">
        <h2 style={{ padding: "14px 16px 0" }}>All systems</h2>
        <div className="tw"><table className="small">
          <thead><tr><th scope="col">System</th><th scope="col">Impact</th><th scope="col">Authorization</th><th scope="col" className="num">Impl.</th><th scope="col" className="num">Assessed</th><th scope="col" className="num">POA&amp;M open / late</th><th scope="col" className="num">Reviews overdue</th><th scope="col">Privacy</th><th scope="col" className="num">Connections w/o agreement</th><th scope="col" className="num">Vulns past due</th><th scope="col" className="num">CAT I STIG</th><th scope="col" className="num">Unsupported</th></tr></thead>
          <tbody>{rows.map((x) => {
            const red = flags(x).some((f) => f.level === "red");
            return (
              <tr key={x.id} className={x.disposed ? "dim" : undefined}>
                <td><Link href={`/systems/${x.id}`}><b>{x.name}</b></Link>{x.acronym && <span className="mut"> ({x.acronym})</span>}{x.ccp && <> <Chip v="CCP" tone="info" /></>}{red && <> <Chip v="Action" tone="bad" /></>}</td>
                <td>{x.impact ?? "—"}{x.baselineName && <div className="small mut">{x.baselineName}</div>}{x.classification && <div className="small mut">{x.classification}{x.nss ? " · NSS" : ""}</div>}{x.hva && <Chip v="HVA" tone="warn" />}</td>
                <td className="nowrap">{x.disposed ? "Decommissioned" : x.atoStatus}{x.forecastDecision && <div className="small mut">Next decision {x.forecastDecision}</div>}{x.atoExpiration && <div className="mut">{x.atoExpiration}{x.atoDays != null && ` (${x.atoDays < 0 ? `${-x.atoDays}d ago` : `${x.atoDays}d`})`}</div>}</td>
                <td className="num">{x.controls ? `${x.implPct}%` : "—"}</td><td className="num">{x.controls ? `${x.assessPct}%` : "—"}</td>
                <td className="num">{x.poamOpen} / <span style={{ color: x.poamLate ? "var(--bad)" : undefined }}>{x.poamLate}</span></td>
                <td className="num" style={{ color: x.reviewsOverdue ? "var(--warn)" : undefined }}>{x.reviewsTotal ? x.reviewsOverdue : "—"}</td>
                <td>{x.privacy}</td>
                <td className="num" style={{ color: x.icNoAgreement ? "var(--bad)" : undefined }}>{x.icActive ? x.icNoAgreement : "—"}</td>
                <td className="num" style={{ color: x.scanOverdue ? "var(--bad)" : undefined }}>{x.scanHosts ? x.scanOverdue : "—"}</td>
                <td className="num" style={{ color: x.stigCat1 ? "var(--bad)" : undefined }}>{x.stigCat1}</td>
                <td className="num">{x.unsupported}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
        {!rows.length && <div className="empty">No systems you can see.</div>}
      </div>
      <p className="small mut">Figures come from each system&apos;s current records in RAMP. Systems you hold no role on are not included unless you are an administrator.</p>
    </>
  );
}
