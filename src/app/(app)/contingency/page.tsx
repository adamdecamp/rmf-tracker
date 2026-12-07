import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { contingencyAcross, cpFilterOf, cpMatches, CP_FILTERS, TEST_EVERY_DAYS, DUE_SOON_DAYS, type TestState } from "@/lib/contingency";
import { systemIdsUnder } from "@/lib/orgs";
import { UnitFilter } from "@/components/UnitFilter";
import { Chip, Kpi } from "@/components/ui";

export const metadata = { title: "Contingency plans (all systems)" };
export const dynamic = "force-dynamic";

const stateTone = (s: TestState) => (s === "Current" ? "ok" : s === "Due soon" ? "warn" : "bad");
const resultTone = (r: string | null) => (r === "Met" ? "ok" : r === "Partially met" ? "warn" : r === "Not met" ? "bad" : undefined);

export default async function ContingencyAcross({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const show = cpFilterOf(sp.show);
  const unit = Number(sp.unit) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const all = contingencyAcross(u).filter((x) => !under || under.has(x.s.id));
  const rows = all.filter((x) => cpMatches(x.sum, show));
  const qs = (k: string) => { const p = new URLSearchParams(); if (k !== "attention") p.set("show", k); if (unit) p.set("unit", String(unit)); const s = p.toString(); return s ? `?${s}` : ""; };
  const count = (f: (x: (typeof all)[number]) => boolean) => all.filter(f).length;
  return (
    <>
      <div className="head"><div><h1>Contingency plans</h1><div className="sub">When each system you can see is next due a contingency plan test (CP-4: every {TEST_EVERY_DAYS} days from the latest exercise or actual activation; a backup restoration test alone doesn&apos;t count; due soon within {DUE_SOON_DAYS} days), how its last test went, and the gaps in its plan (CP-2, CP-6, CP-7, CP-9). Each system keeps its plan, business impact analysis and tests under its Contingency tab.</div></div></div>
      <UnitFilter unit={unit} keep={show === "attention" ? {} : { show }} />
      <div className="grid g4">
        <Kpi l="Test overdue" v={count((x) => x.sum.state === "Overdue")} h={`${count((x) => x.sum.state === "Never tested")} never tested`} />
        <Kpi l={`Due within ${DUE_SOON_DAYS} days`} v={count((x) => x.sum.state === "Due soon")} h={`${count((x) => x.sum.state === "Current")} current`} />
        <Kpi l="Last test fell short" v={count((x) => cpMatches(x.sum, "notmet"))} h={`${count((x) => x.sum.lastResult === "Not met")} not met at all`} />
        <Kpi l="Plan gaps" v={all.reduce((n, x) => n + x.sum.gaps, 0)} h={`${count((x) => !x.sum.plan)} system(s) with no plan linked`} />
      </div>
      <div className="card">
        <nav className="actions" aria-label="Show systems" style={{ marginBottom: 8 }}>
          {CP_FILTERS.map(([k, label]) => (
            <Link key={k} className={`btn sm ${k === show ? "pri" : ""}`} aria-current={k === show ? "page" : undefined} href={`/contingency${qs(k)}`}>{label} ({count((x) => cpMatches(x.sum, k))})</Link>
          ))}
          <a className="btn sm" href={`/api/contingency/csv${qs(show)}`}>Download CSV</a>
        </nav>
        {rows.length === 0 ? <p className="small mut">No systems match.</p> : (
          <div className="tx"><table>
            <thead><tr><th scope="col">System</th><th scope="col">Next test</th><th scope="col">Last test</th><th scope="col">Plan</th><th scope="col" className="num">Functions</th><th scope="col">Plan gaps</th></tr></thead>
            <tbody>{rows.map(({ s, sum }) => (
              <tr key={s.id}>
                <td><Link href={`/systems/${s.id}/contingency`}>{s.acronym || s.name}</Link>{s.acronym && <div className="small mut">{s.name}</div>}</td>
                <td><Chip v={sum.state} tone={stateTone(sum.state)} />{sum.due && <div className="small mut">Due {sum.due}</div>}</td>
                <td className="small">{sum.last ? <>{sum.last}<div className="mut">{sum.lastKind}</div>{sum.lastResult && <Chip v={sum.lastResult} tone={resultTone(sum.lastResult)} />}</> : "—"}</td>
                <td className="small">{sum.plan ? "Linked" : <b style={{ color: "var(--bad)" }}>None linked</b>}{sum.approvedOn && <div className="mut">Approved {sum.approvedOn}</div>}</td>
                <td className="num">{sum.functions}</td>
                <td className="small">{sum.gaps ? <><b>{sum.gaps}</b> <span className="mut">{sum.gapControls.join(", ")}</span></> : "None"}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
