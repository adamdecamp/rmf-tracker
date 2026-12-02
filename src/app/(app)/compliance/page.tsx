import Link from "next/link";
import { requireUser, hasRole } from "@/lib/auth";
import { visibleSystems } from "@/lib/portfolio";
import { systemIdsUnder } from "@/lib/orgs";
import { fwRequireBulkAction, fwDefaultsAction } from "@/app/actions";
import { fwDefaults } from "@/lib/frameworks";
import { Back, KeyedSelect } from "@/components/ui";
import { orgFrameworkRows } from "@/lib/compliance";
import { orgSummary, TARGETS } from "@/lib/frameworks-core";
import { Chip, Kpi } from "@/components/ui";
import { UnitFilter } from "@/components/UnitFilter";
import { PrintButton } from "@/components/PrintButton";

import { cmmcReadinessFor } from "@/lib/cmmc-ready";
import { target as fwTargetOf } from "@/lib/frameworks-core";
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
  const rdCache = new Map<number, ReturnType<typeof cmmcReadinessFor>>();
  const readiness = (id: number) => { if (!rdCache.has(id)) rdCache.set(id, cmmcReadinessFor(id, today)); return rdCache.get(id)!; };
  const s = orgSummary(all, today);
  const keep = { ...(fw ? { fw } : {}), ...(st ? { state: st } : {}) };
  const under = unit ? systemIdsUnder(unit) : null;
  const manageable = visibleSystems(u).filter((x) => !x.disposed_at && (!under || under.has(x.id)) && hasRole(u, x.id, ["ISSM", "SO"]));
  const csvHref = `/api/compliance/csv?${new URLSearchParams({ ...(unit ? { unit: String(unit) } : {}), ...keep })}`;
  return (
    <>
      <div className="head">
        <div><h1>Frameworks across systems</h1><div className="sub">Every framework each system must meet besides its RMF baseline, and where it stands. Recorded on each system&apos;s Frameworks tab.</div></div>
        <div className="actions"><Link className="btn sm noprint" href="/compliance/contracts">Contracts</Link><UnitFilter unit={unit} keep={keep} /><a className="btn sm noprint" href={csvHref}>CSV</a><PrintButton /></div>
      </div>
      <div className="grid g4">
        <Kpi l="Requirements met" v={`${s.met} of ${s.total}`} h={`${s.systems} system(s) with required frameworks · ${s.conditional} conditional`} />
        <Kpi l="Not met" v={<span style={{ color: s.gaps ? "var(--bad)" : undefined }}>{s.gaps}</span>} h="Not assessed, no status, expired, or missing a prerequisite" />
        <Kpi l="Affirmations due" v={s.affirmDue} h={`${s.expiring90} status(es) expiring within 90 days`} />
        <Kpi l="System security plans" v={s.plans} h={`system(s) with no published plan or an overdue update · ${s.scoping} with scoping gaps`} />
      </div>
      <form method="get" className="card row noprint">
        {unit && <input type="hidden" name="unit" value={unit} />}
        <label className="f">Framework<KeyedSelect name="fw" defaultValue={fw}><option value="">All</option>{TARGETS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</KeyedSelect></label>
        <label className="f">Standing<KeyedSelect name="state" defaultValue={st}><option value="">Any</option><option value="attention">Needs attention</option>{STATES.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
        <button className="auto" style={{ marginBottom: 10 }}>Show</button>
      </form>
      {manageable.length > 0 && (
        <details className="card noprint">
          <summary>Require a framework on several systems</summary>
          <form action={fwRequireBulkAction} style={{ marginTop: 8 }}>
            <Back to={`/compliance${unit ? `?unit=${unit}` : ""}`} />
            <div className="row">
              <label className="f">Framework<KeyedSelect name="target" required defaultValue="">{[<option key="" value="" disabled>Choose…</option>, ...TARGETS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)]}</KeyedSelect></label>
              <label className="f" style={{ flex: 2 }}>Why it is required<input name="basis" maxLength={300} placeholder="e.g. contract W91XXX-27-C-0042, DFARS 252.204-7021" /></label>
            </div>
            <fieldset style={{ border: 0, padding: 0, margin: "4px 0 8px" }}>
              <legend className="small"><b>Systems</b> <span className="mut">(where you are the ISSM or system owner)</span></legend>
              <div style={{ maxHeight: 220, overflow: "auto", border: "1px solid var(--line)", borderRadius: 6, padding: "4px 8px" }}>
                {manageable.map((x) => <label key={x.id} className="chk small" style={{ display: "flex" }}><input type="checkbox" name="sys" value={x.id} /> {x.name}{x.acronym ? ` (${x.acronym})` : ""}</label>)}
              </div>
            </fieldset>
            <button>Require it</button>
            <span className="small mut"> Systems that already require it keep their own reason.</span>
          </form>
        </details>
      )}
      {!!u.is_admin && (() => { const d = fwDefaults(); return (
        <details className="card noprint">
          <summary>Organization defaults for CMMC</summary>
          <form action={fwDefaultsAction} style={{ marginTop: 8 }}>
            <Back to="/compliance" />
            <p className="small mut" style={{ marginTop: 0 }}>The Affirming Official is the senior representative who affirms continuing compliance in SPRS (32 CFR 170.22(a)(1)). These prefill affirmations and new assessments; each can still be changed where it is used.</p>
            <div className="row">
              <label className="f">Affirming Official<input name="official" maxLength={200} defaultValue={d.official} /></label>
              <label className="f">Title<input name="official_title" maxLength={200} defaultValue={d.official_title} /></label>
              <label className="f">Contact information<input name="contact" maxLength={300} defaultValue={d.contact} /></label>
            </div>
            <label className="f">CAGE codes<input name="cage_codes" maxLength={500} defaultValue={d.cage_codes} /></label>
            <button>Save defaults</button>
          </form>
        </details>
      ); })()}
      <div className="card tight">
        <div className="tw"><table>
          <thead><tr><th scope="col">System</th><th scope="col">Framework</th><th scope="col">Standing</th><th scope="col">Valid until</th><th scope="col">Affirmation due</th><th scope="col">System security plan</th><th scope="col">CMMC scope</th><th scope="col">Assessment readiness</th></tr></thead>
          <tbody>{rows.map((r) => {
            const rd = fwTargetOf(r.target)?.level ? readiness(r.system_id) : null;
            return (
            <tr key={`${r.system_id}|${r.target}`}>
              <td><Link href={`/systems/${r.system_id}/frameworks`}><b>{r.system}</b></Link>{r.acronym && <span className="mut"> ({r.acronym})</span>}</td>
              <td className="small">{r.label}{r.basis && <div className="mut">{r.basis}</div>}</td>
              <td className="small"><Chip v={r.standing.state} tone={r.standing.tone} /><div className="mut">{r.standing.detail}</div></td>
              <td className="small nowrap">{r.closeout_due ? <>Closeout by {r.closeout_due}</> : r.valid_until ?? "—"}</td>
              <td className="small nowrap">{r.affirm_due ? <Chip v={r.affirm_due} tone={r.affirm_due <= today ? "bad" : ""} /> : "—"}</td>
              <td className="small nowrap">{r.plan.state === "Not needed" ? <span className="mut">Not needed</span> : r.plan.state === "None" ? <Chip v="Not published" tone="warn" /> : <><Chip v={r.plan.state === "Current" ? `Published ${r.plan.published_on}` : `Update ${r.plan.state === "Overdue" ? "overdue" : "due"} ${r.plan.due}`} tone={r.plan.state === "Current" ? "" : r.plan.state === "Overdue" ? "bad" : "warn"} /></>}</td>
              <td className="small nowrap">{r.scope_gaps == null ? "—" : r.scope_gaps + (r.esp_issues ?? 0) ? <Link href={`/systems/${r.system_id}/frameworks/scope`}>{r.scope_gaps} gap(s){r.esp_issues ? `, ${r.esp_issues} provider issue(s)` : ""}</Link> : "Complete"}</td>
              <td className="small nowrap">{rd ? <Link href={`/systems/${r.system_id}/frameworks#readiness`} aria-label={`Assessment readiness for ${r.system}`}>{rd.failing ? <Chip v={`${rd.failing} to fix`} tone="bad" /> : rd.warnings ? <Chip v={`${rd.warnings} to review`} tone="warn" /> : <Chip v="Ready" tone="ok" />}</Link> : <span className="mut">—</span>}</td>
            </tr>
          ); })}</tbody>
        </table></div>
        {!rows.length && <div className="empty">{all.length ? "Nothing matches." : "No system has a required framework yet. Record them on each system's Frameworks tab."}</div>}
      </div>
    </>
  );
}
