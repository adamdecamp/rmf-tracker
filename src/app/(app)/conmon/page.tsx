import Link from "next/link";
import { orgBatch } from "@/lib/org-batch";
import { requireUser } from "@/lib/auth";
import { visibleSystems } from "@/lib/portfolio";
import { posture, postureFor, reportsForMonth, concerns, trend, monthOf, monthsBack, monthLabel, MONTH_RE, type Posture } from "@/lib/conmon";
import { PrintButton } from "@/components/PrintButton";
import { Chip, Kpi, fmtDate, KeyedSelect } from "@/components/ui";
import { UnitFilter } from "@/components/UnitFilter";
import { systemIdsUnder } from "@/lib/orgs";
import { catoPicture } from "@/lib/cato";
import { enabledModules } from "@/lib/modules";

export const metadata = { title: "Continuous monitoring" };

// Columns from optional modules show only while the module is on.
const COL_MODULE: Partial<Record<keyof Posture, string>> = { cat1: "scans", vulnOverdue: "scans", staleHosts: "scans", certExpired: "pki", facilityProblems: "facilities", stigCat1: "stigs" };
const ALL_COLS: { key: keyof Posture; label: string }[] = [
  { key: "cat1", label: "CAT I" }, { key: "vulnOverdue", label: "Vulns overdue" }, { key: "poamOpen", label: "Open POA&M" },
  { key: "poamLate", label: "Late POA&M" }, { key: "staleHosts", label: "Stale hosts" }, { key: "overdueAssessments", label: "Reassessments overdue" },
  { key: "conditionsOverdue", label: "Conditions overdue" }, { key: "icNoAgreement", label: "Connections without agreement" }, { key: "stigCat1", label: "STIG CAT I" },
  { key: "certExpired", label: "Certificates expired" }, { key: "facilityProblems", label: "Facility problems" },
];

export default async function ConmonPortfolio({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const mods = enabledModules();
  const COLS = ALL_COLS.filter((c) => !COL_MODULE[c.key] || mods.has(COL_MODULE[c.key] as never));
  const u = await requireUser();
  const sp = await searchParams;
  const now = new Date();
  const thisMonth = monthOf(now);
  const month = MONTH_RE.test(sp.month ?? "") && sp.month! <= thisMonth ? sp.month! : thisMonth;
  const prevMonth = monthsBack(month, 2)[0];
  const reports = new Map(reportsForMonth(month).map((r) => [r.system_id, r]));
  const unit = Number(sp.unit) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  // Every system's posture in one batch: the per-system lookups read once for all systems (org-batch.ts).
  const rows = orgBatch(() => visibleSystems(u).filter((s) => !s.disposed_at && (!under || under.has(s.id))).map((s) => {
    const r = reports.get(s.id);
    // This month's live posture, worked out once: shown unless a report froze it, and the cATO indicators' source.
    const live = month === thisMonth ? posture(s.id) : null;
    const p: Posture | null = r ? JSON.parse(r.posture) : live ?? postureFor(s.id, month, now)?.posture ?? null;
    const prev = postureFor(s.id, prevMonth, now)?.posture ?? null;
    // cATO indicators describe the system now, so they show only for the current month.
    return { s, r, p, prev, cs: p ? concerns(p) : [], cato: live ? catoPicture(s.id, live).summary : null };
  }));
  const submitted = rows.filter((x) => x.r).length, acked = rows.filter((x) => x.r?.acknowledged_at).length;
  const red = rows.filter((x) => x.cs.some((c) => c.level === "red")).length;
  return (
    <>
      <div className="head"><div><h1>Continuous monitoring</h1><div className="sub">Monthly security status reporting to authorizing officials (CA-7, PM-31)</div></div>
        <div className="actions noprint"><UnitFilter unit={unit} keep={{ month }} /><form method="get" className="actions">{unit && <input type="hidden" name="unit" value={unit} />}<KeyedSelect name="month" aria-label="Month" defaultValue={month}>{monthsBack(thisMonth, 12).reverse().map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</KeyedSelect><button className="sm">Show</button></form><PrintButton /></div>
      </div>
      <div className="grid g4">
        <Kpi l={`Reports for ${monthLabel(month)}`} v={`${submitted}/${rows.length}`} h={`${acked} acknowledged by the AO`} />
        <Kpi l="Systems needing action now" v={red} h="Expiring ATO, overdue vulns, CAT I, late POA&M or no scans" />
        <Kpi l="Open CAT I instances" v={rows.reduce((a, x) => a + (x.p?.cat1 ?? 0), 0)} h="Across these systems" />
        <Kpi l="Vulnerabilities overdue" v={rows.reduce((a, x) => a + (x.p?.vulnOverdue ?? 0), 0)} h="Past their CAT or IAVM date" />
      </div>
      <div className="card tight">
        <div className="tw"><table>
          <thead><tr><th scope="col">System</th><th scope="col">Report</th><th scope="col">Concerns</th>{COLS.map((c) => <th scope="col" key={c.key} className="num">{c.label}</th>)}{month === thisMonth && <th scope="col" className="num">cATO indicators</th>}</tr></thead>
          <tbody>{rows.map(({ s, r, p, prev, cs, cato }) => (
            <tr key={s.id}>
              <td><Link href={`/systems/${s.id}/conmon?month=${month}`}><b>{s.name}</b></Link>{s.acronym ? <span className="small mut"> {s.acronym}</span> : null}</td>
              <td className="nowrap">{r ? (r.acknowledged_at ? <Chip v="Acknowledged" tone="ok" /> : <Chip v="Submitted" tone="info" />) : <Chip v="Not submitted" tone={month < thisMonth ? "bad" : "warn"} />}{r && <div className="small mut">{fmtDate(r.submitted_at)} · {r.submitter}</div>}</td>
              <td className="small">{p ? (cs.length ? cs.slice(0, 3).map((c, i) => <div key={i} style={{ color: c.level === "red" ? "var(--bad)" : "var(--warn)" }}>{c.text}</div>) : <span className="mut">None</span>) : <span className="mut">No snapshot for this month</span>}{cs.length > 3 && <div className="mut">+{cs.length - 3} more</div>}</td>
              {COLS.map((c) => {
                const t = p ? trend(prev, p, c.key) : null;
                return <td key={c.key} className="num nowrap">{p?.[c.key] ?? "—"}{t && (t.dir === "up" || t.dir === "down") && <span className="small" style={{ color: t.good ? "var(--ok)" : "var(--bad)" }}> {t.dir === "up" ? "▲" : "▼"}{Math.abs(t.delta)}</span>}</td>;
              })}
              {cato && <td className="num nowrap"><Link href={`/systems/${s.id}/conmon/cato`} aria-label={`cATO indicators for ${s.name}: ${cato.pass} of ${cato.pass + cato.warn + cato.fail} in place`}>{cato.pass} of {cato.pass + cato.warn + cato.fail}</Link>{cato.fail > 0 && <div className="small" style={{ color: "var(--bad)" }}>{cato.fail} gap{cato.fail === 1 ? "" : "s"}</div>}</td>}
            </tr>
          ))}</tbody>
        </table></div>
        {!rows.length && <div className="empty">No systems to show.</div>}
        <p className="small mut" style={{ padding: "8px 16px" }}>Arrows compare with {monthLabel(prevMonth)}: green is better, red is worse. Figures for a submitted report are as submitted; otherwise they are live for the current month and the month-end snapshot for earlier months.</p>
      </div>
    </>
  );
}
