import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { orgFrameworkRows } from "@/lib/compliance";
import { orgSummary, TARGETS } from "@/lib/frameworks-core";
import { Chip, Kpi } from "@/components/ui";
import { UnitFilter } from "@/components/UnitFilter";
import { PrintButton } from "@/components/PrintButton";

export const metadata = { title: "Frameworks across systems" };
export const dynamic = "force-dynamic";

const STATES = ["Met", "Conditional", "Not met", "Expired", "Not assessed", "Assessed"];

export default async function Compliance({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const unit = Number(sp.unit) || null;
  const today = new Date().toISOString().slice(0, 10);
  const all = orgFrameworkRows(u, unit, today);
  const fw = TARGETS.some((t) => t.id === sp.fw) ? sp.fw : "";
  const st = STATES.includes(sp.state ?? "") ? sp.state : sp.state === "attention" ? "attention" : "";
  const rows = all.filter((r) => (!fw || r.target === fw) && (!st || (st === "attention" ? r.standing.tone !== "ok" || r.plan.state === "None" || r.plan.state === "Overdue" || (r.affirm_due ?? "9") <= today : r.standing.state === st)));
  const s = orgSummary(all, today);
  const keep = { ...(fw ? { fw } : {}), ...(st ? { state: st } : {}) };
  const csvHref = `/api/compliance/csv?${new URLSearchParams({ ...(unit ? { unit: String(unit) } : {}), ...keep })}`;
  return (
    <>
      <div className="head">
        <div><h1>Frameworks across systems</h1><div className="sub">Every framework each system must meet besides its RMF baseline, and where it stands. Recorded on each system&apos;s Frameworks tab.</div></div>
        <div className="actions"><UnitFilter unit={unit} keep={keep} /><a className="btn sm noprint" href={csvHref}>CSV</a><PrintButton /></div>
      </div>
      <div className="grid g4">
        <Kpi l="Requirements met" v={`${s.met} of ${s.total}`} h={`${s.systems} system(s) with required frameworks · ${s.conditional} conditional`} />
        <Kpi l="Not met" v={<span style={{ color: s.gaps ? "var(--bad)" : undefined }}>{s.gaps}</span>} h="Not assessed, no status, expired, or missing a prerequisite" />
        <Kpi l="Affirmations due" v={s.affirmDue} h={`${s.expiring90} status(es) expiring within 90 days`} />
        <Kpi l="System security plans" v={s.plans} h={`system(s) with no published plan or an overdue update · ${s.scoping} with scoping gaps`} />
      </div>
      <form method="get" className="card row noprint">
        {unit && <input type="hidden" name="unit" value={unit} />}
        <label className="f">Framework<select name="fw" defaultValue={fw}><option value="">All</option>{TARGETS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
        <label className="f">Standing<select name="state" defaultValue={st}><option value="">Any</option><option value="attention">Needs attention</option>{STATES.map((x) => <option key={x}>{x}</option>)}</select></label>
        <button className="auto" style={{ marginBottom: 10 }}>Show</button>
      </form>
      <div className="card tight">
        <div className="tw"><table>
          <thead><tr><th>System</th><th>Framework</th><th>Standing</th><th>Valid until</th><th>Affirmation due</th><th>System security plan</th><th>CMMC scope</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={`${r.system_id}|${r.target}`}>
              <td><Link href={`/systems/${r.system_id}/frameworks`}><b>{r.system}</b></Link>{r.acronym && <span className="mut"> ({r.acronym})</span>}</td>
              <td className="small">{r.label}{r.basis && <div className="mut">{r.basis}</div>}</td>
              <td className="small"><Chip v={r.standing.state} tone={r.standing.tone} /><div className="mut">{r.standing.detail}</div></td>
              <td className="small nowrap">{r.closeout_due ? <>Closeout by {r.closeout_due}</> : r.valid_until ?? "—"}</td>
              <td className="small nowrap">{r.affirm_due ? <Chip v={r.affirm_due} tone={r.affirm_due <= today ? "bad" : ""} /> : "—"}</td>
              <td className="small nowrap">{r.plan.state === "Not needed" ? <span className="mut">Not needed</span> : r.plan.state === "None" ? <Chip v="Not published" tone="warn" /> : <><Chip v={r.plan.state === "Current" ? `Published ${r.plan.published_on}` : `Update ${r.plan.state === "Overdue" ? "overdue" : "due"} ${r.plan.due}`} tone={r.plan.state === "Current" ? "" : r.plan.state === "Overdue" ? "bad" : "warn"} /></>}</td>
              <td className="small nowrap">{r.scope_gaps == null ? "—" : r.scope_gaps + (r.esp_issues ?? 0) ? <Link href={`/systems/${r.system_id}/frameworks/scope`}>{r.scope_gaps} gap(s){r.esp_issues ? `, ${r.esp_issues} provider issue(s)` : ""}</Link> : "Complete"}</td>
            </tr>
          ))}</tbody>
        </table></div>
        {!rows.length && <div className="empty">{all.length ? "Nothing matches." : "No system has a required framework yet. Record them on each system's Frameworks tab."}</div>}
      </div>
    </>
  );
}
