import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { privacyAcross, privacyFilterOf, privacyMatches, PRIVACY_FILTERS, PIA_REVIEW_YEARS, DUE_SOON_DAYS, type PiaState } from "@/lib/privacy";
import { systemIdsUnder } from "@/lib/orgs";
import { UnitFilter } from "@/components/UnitFilter";
import { Chip, Kpi } from "@/components/ui";

export const metadata = { title: "Privacy (all systems)" };
export const dynamic = "force-dynamic";

const stateTone = (s: PiaState) => (s === "Current" || s === "No PII" ? "ok" : s === "Due soon" ? "warn" : s === "PTA not done" ? "info" : "bad");

export default async function PrivacyAcross({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const show = privacyFilterOf(sp.show);
  const unit = Number(sp.unit) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const all = privacyAcross(u).filter((x) => !under || under.has(x.s.id));
  const rows = all.filter((x) => privacyMatches(x.sum, show));
  const qs = (k: string) => { const p = new URLSearchParams(); if (k !== "attention") p.set("show", k); if (unit) p.set("unit", String(unit)); const s = p.toString(); return s ? `?${s}` : ""; };
  const count = (f: (x: (typeof all)[number]) => boolean) => all.filter(f).length;
  return (
    <>
      <div className="head"><div><h1>Privacy</h1><div className="sub">Each system you can see: whether its privacy threshold analysis (PTA) is done and found PII, whether its privacy impact assessment (PIA) is approved and when it is next reviewed (every {PIA_REVIEW_YEARS} years; due soon within {DUE_SOON_DAYS} days), and the privacy obligations still open (RA-8, PT-2 to PT-7). Each system keeps its PTA and PIA under its Privacy tab.</div></div></div>
      <UnitFilter unit={unit} keep={show === "attention" ? {} : { show }} />
      <div className="grid g4">
        <Kpi l="PTA not done" v={count((x) => x.sum.state === "PTA not done")} h={`${count((x) => x.sum.state === "No PII")} found no PII`} />
        <Kpi l="PIA not approved" v={count((x) => x.sum.state === "Not approved")} h={`${count((x) => x.sum.state === "Not approved" && x.sum.status === "Submitted")} waiting for the privacy officer`} />
        <Kpi l="PIA review overdue" v={count((x) => x.sum.state === "Overdue")} h={`${count((x) => x.sum.state === "Due soon")} due within ${DUE_SOON_DAYS} days`} />
        <Kpi l="Open obligations" v={all.reduce((n, x) => n + x.sum.open, 0)} h={`${count((x) => x.sum.sor)} system(s) of records`} />
      </div>
      <div className="card">
        <nav className="actions" aria-label="Show systems" style={{ marginBottom: 8 }}>
          {PRIVACY_FILTERS.map(([k, label]) => (
            <Link key={k} className={`btn sm ${k === show ? "pri" : ""}`} aria-current={k === show ? "page" : undefined} href={`/privacy${qs(k)}`}>{label} ({count((x) => privacyMatches(x.sum, k))})</Link>
          ))}
          <a className="btn sm" href={`/api/privacy/csv${qs(show)}`}>Download CSV</a>
        </nav>
        {rows.length === 0 ? <p className="small mut">No systems match.</p> : (
          <div className="tx"><table>
            <thead><tr><th scope="col">System</th><th scope="col">PTA and PIA</th><th scope="col">Next review</th><th scope="col">PII impact</th><th scope="col">SORN</th><th scope="col">Open obligations</th></tr></thead>
            <tbody>{rows.map(({ s, sum }) => (
              <tr key={s.id}>
                <td><Link href={`/systems/${s.id}/privacy`}>{s.acronym || s.name}</Link>{s.acronym && <div className="small mut">{s.name}</div>}</td>
                <td><Chip v={sum.state} tone={stateTone(sum.state)} />{sum.state === "Not approved" && <div className="small mut">{sum.status === "Submitted" ? "Submitted, waiting for the privacy officer" : "Draft"}</div>}</td>
                <td className="small">{sum.state === "No PII" || sum.state === "PTA not done" ? "—" : sum.nextReview ?? "—"}</td>
                <td className="small">{sum.impact || "—"}</td>
                <td className="small">{sum.sor ? (sum.sorn || <b style={{ color: "var(--bad)" }}>Needed</b>) : "—"}</td>
                <td className="small">{sum.open ? <><b>{sum.open}</b> <span className="mut">{sum.openLabels.join("; ")}</span></> : "None"}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
