import Link from "next/link";
import { ctlEvidencePicture } from "@/lib/ctl-evidence";
import { ownerPicture } from "@/lib/ownership";
import { findingPicture } from "@/lib/findings";
import { inheritRowsAll } from "@/lib/inherit";
import { inheritState, inheritText } from "@/lib/inherit-core";
import { planState, planTone, type PlanState } from "@/lib/impl-plan-core";
import { loadSystem } from "@/lib/page";
import { systemControls, effImpl, effAssess } from "@/lib/systems";
import { families } from "@/lib/catalog";
import { IMPL_STATUSES, ASSESS_RESULTS, EDITOR_ROLES } from "@/lib/rmf";
import { toZtId, ztData } from "@/lib/zt";
import { Back, Chip, Flash, Hidden, KeyedSelect, fmtDate } from "@/components/ui";
import { systemParamFill, orgParams } from "@/lib/params";
import { fillParamsAction, bulkUpdateControls } from "@/app/actions";
import { CheckAll, BulkSubmit } from "@/components/CheckAll";
import { BULK_MAX_FREQUENCY, bulkProviders } from "@/lib/control-bulk";
import { sourceNamer } from "@/lib/statement-copy";
import { agencyMarksFor } from "@/lib/agency-frequency";
import { assessedTooRarely, markLabels } from "@/lib/agency-marks-core";

/** Filters by what the agency baseline says; each applies only to that agency's baseline. */
const AGENCY_FILTERS: { v: string; label: string; kind?: "cms" | "dhs" }[] = [
  { v: "short", label: "Assessed less often than required" },
  { v: "core", label: "DHS core controls", kind: "dhs" },
  { v: "hva", label: "CMS HVA overlay", kind: "cms" },
  { v: "supplemental", label: "CMS supplemental", kind: "cms" },
  { v: "notin", label: "Not in the agency baseline" },
];

export const metadata = { title: "Controls" };

export default async function Controls({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const zt = ztData().ctrls;
  const fams = families(sys.control_rev);
  let rows = systemControls(sys.id);
  // Statements copied from another system or the organization's standard ones that nobody has reviewed for this system yet.
  const waiting = rows.filter((r) => r.included && r.copied_from).length;
  const copiedFrom = await sourceNamer(u);
  const am = agencyMarksFor(sys, rows.map((r) => r.control_id));
  const mk = (id: string) => am?.marks[id];
  if (am && sp.agency) {
    const f = sp.agency;
    rows = rows.filter((r) => f === "short" ? assessedTooRarely(mk(r.control_id), r.assess_frequency_days, !!r.included)
      : f === "core" ? mk(r.control_id)?.core : f === "hva" ? mk(r.control_id)?.hva : f === "supplemental" ? mk(r.control_id)?.supplemental : f === "notin" ? mk(r.control_id)?.notInBaseline : true);
  }
  const q = (sp.q ?? "").toLowerCase();
  if (sp.family) rows = rows.filter((r) => r.family_id === sp.family);
  if (sp.impl) rows = rows.filter((r) => effImpl(r) === sp.impl);
  if (sp.assess) rows = rows.filter((r) => effAssess(r) === sp.assess);
  if (sp.type) rows = rows.filter((r) => r.control_type === sp.type);
  if (sp.zt === "1") rows = rows.filter((r) => zt[toZtId(r.control_id)]);
  if (sp.out === "1") rows = rows.filter((r) => !r.included);
  if (sp.mine === "1") rows = rows.filter((r) => r.owner_id === u.id);
  if (sp.copied === "1") rows = rows.filter((r) => r.included && r.copied_from);
  const ownGap = new Map(ownerPicture(sys.id).controls.map((g) => [g.key, g]));
  if (sp.owner === "gap") rows = rows.filter((r) => ownGap.has(r.control_id));
  const evGap = new Map(ctlEvidencePicture(sys.id).gaps.map((g) => [g.control_id, g.gap]));
  if (sp.evidence === "gap") rows = rows.filter((r) => evGap.has(r.control_id));
  const today = new Date().toISOString().slice(0, 10);
  const inh = new Map(inheritRowsAll(sys.id).map((r) => [r.control_id, inheritState(r, today)]));
  if (sp.inherit === "problem") rows = rows.filter((r) => inh.get(r.control_id));
  const fp = findingPicture(sys.id), off = new Map(fp.untracked.map((x) => [x.control_id, x.state])), reg = new Map(fp.regressed.map((x) => [x.control_id, x]));
  if (sp.finding === "untracked") rows = rows.filter((r) => off.has(r.control_id));
  if (sp.finding === "regressed") rows = rows.filter((r) => reg.has(r.control_id));
  const PLAN: Record<string, PlanState> = { late: "Late", soon: "Due soon", nodate: "No date" };
  if (PLAN[sp.plan ?? ""]) rows = rows.filter((r) => planState({ ...r, impl_status: effImpl(r) }, today) === PLAN[sp.plan!]);
  if (q) rows = rows.filter((r) => (r.label + " " + r.title + " " + r.impl_statement).toLowerCase().includes(q));
  // Changing several controls at once: the form sits above the list and each row's checkbox belongs to it.
  const canEdit = can(EDITOR_ROLES);
  const qs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => k !== "ok" && k !== "err" && typeof v === "string" && v) as [string, string][]).toString();
  const here = `/systems/${sys.id}/controls${qs ? `?${qs}` : ""}`;
  const providers = canEdit ? bulkProviders(sys.id) : [];
  return (
    <>
      <Flash sp={sp} />
      <form className="card row" method="get">
        <label className="f">Search<input name="q" defaultValue={sp.q} placeholder="ID, title or statement" /></label>
        <label className="f">Family<KeyedSelect name="family" defaultValue={sp.family ?? ""}><option value="">All</option>{fams.map((f) => <option key={f.id} value={f.id}>{f.id.toUpperCase()} {f.title}</option>)}</KeyedSelect></label>
        <label className="f">Implementation<KeyedSelect name="impl" defaultValue={sp.impl ?? ""}><option value="">All</option>{IMPL_STATUSES.map((s) => <option key={s}>{s}</option>)}</KeyedSelect></label>
        <label className="f">Assessment<KeyedSelect name="assess" defaultValue={sp.assess ?? ""}><option value="">All</option><option>Not Assessed</option>{ASSESS_RESULTS.map((s) => <option key={s}>{s}</option>)}</KeyedSelect></label>
        <label className="f">Type<KeyedSelect name="type" defaultValue={sp.type ?? ""}><option value="">All</option><option>System-Specific</option><option>Hybrid</option><option>Common</option></KeyedSelect></label>
        {am && <label className="f">{am.source}<KeyedSelect name="agency" defaultValue={sp.agency ?? ""}><option value="">All</option>{AGENCY_FILTERS.filter((f) => !f.kind || f.kind === am.kind).map((f) => <option key={f.v} value={f.v}>{f.label}</option>)}</KeyedSelect></label>}
        <label className="f">Implementation plan<KeyedSelect name="plan" defaultValue={sp.plan ?? ""}><option value="">All</option><option value="late">Past planned date</option><option value="soon">Planned within 30 days</option><option value="nodate">No planned date</option></KeyedSelect></label>
        <label className="f">Findings<KeyedSelect name="finding" defaultValue={sp.finding ?? ""}><option value="">All</option><option value="untracked">Other Than Satisfied, no open POA&amp;M item</option><option value="regressed">Satisfied before, now Other Than Satisfied</option></KeyedSelect></label>
        <label className="chk auto"><input type="checkbox" name="inherit" value="problem" defaultChecked={sp.inherit === "problem"} /> Inherited, with a problem at the provider</label>
        <label className="chk auto"><input type="checkbox" name="zt" value="1" defaultChecked={sp.zt === "1"} /> ZT-mapped</label>
        <label className="chk auto"><input type="checkbox" name="out" value="1" defaultChecked={sp.out === "1"} /> Tailored out</label>
        <label className="chk auto"><input type="checkbox" name="mine" value="1" defaultChecked={sp.mine === "1"} /> Owned by me</label>
        <label className="chk auto"><input type="checkbox" name="evidence" value="gap" defaultChecked={sp.evidence === "gap"} /> Satisfied without current evidence</label>
        <label className="chk auto"><input type="checkbox" name="owner" value="gap" defaultChecked={sp.owner === "gap"} /> Owner can no longer own it</label>
        <label className="chk auto"><input type="checkbox" name="copied" value="1" defaultChecked={sp.copied === "1"} /> Copied statement, not reviewed</label>
        <button className="auto" style={{ marginBottom: 10 }}>Filter</button>
      </form>
      {(() => {
        const orgSet = orgParams(sys.control_rev).size;
        if (!orgSet || !can(EDITOR_ROLES)) return null;
        const f = systemParamFill(sys.id, sys.control_rev);
        return (
          <form action={fillParamsAction} className="card row" style={{ alignItems: "center" }}>
            <Back to={`/systems/${sys.id}/controls`} /><Hidden name="system_id" value={sys.id} />
            <p className="small" style={{ margin: 0, flex: 1 }}>The organization has values for {orgSet} parameter(s) (<Link href={`/catalog/parameters?rev=${sys.control_rev}`}>see them</Link>). {f.total ? `${f.total} blank parameter(s) in ${f.controls.length} of this system's selected controls can be filled from them; values already set here stay.` : "Every parameter they cover in this system's selected controls already has a value here."}</p>
            <button className="auto" disabled={!f.total}>Fill {f.total ? `${f.total} ` : ""}blank parameter{f.total === 1 ? "" : "s"}</button>
          </form>
        );
      })()}
      {canEdit && (rows.length > 0 || waiting > 0) && (
        <div className="card row" style={{ alignItems: "center" }}>
          <p className="small" style={{ margin: 0, flex: 1 }}>Statements can be copied from another system, or from the organization&apos;s standard statements. You see each one before it is copied.
            {waiting > 0 && <> <Link href={`/systems/${sys.id}/controls?copied=1`}>{waiting} copied statement{waiting === 1 ? " is" : "s are"} waiting for review</Link>.</>}</p>
          <Link className="btn auto" href={`/systems/${sys.id}/controls/copy`}>Copy or import statements</Link>
        </div>
      )}
      {canEdit && rows.length > 0 && (
        <form id="bulk" action={bulkUpdateControls} className="card">
          <Back to={here} /><Hidden name="system_id" value={sys.id} />
          <details style={{ margin: 0 }}>
            <summary>Change several controls at once</summary>
            <p className="small mut" style={{ margin: "8px 0" }}>Tick controls in the list below; the box in its heading ticks every control shown, so filter the list first. Then choose what to change. Anything left blank stays as it is on each control.</p>
            <div className="row">
              <label className="f">Implementation status<KeyedSelect name="bulk_impl_status" defaultValue=""><option value="">No change</option>{IMPL_STATUSES.map((s) => <option key={s}>{s}</option>)}</KeyedSelect></label>
              <label className="f">Responsible role<input name="bulk_role" maxLength={200} placeholder="No change" /></label>
              <label className="f">Planned completion<input type="date" name="bulk_planned_date" /></label>
              <label className="f">Assessment frequency (days)<input type="number" min={1} max={BULK_MAX_FREQUENCY} name="bulk_frequency" placeholder="No change" /></label>
              <label className="f">Inheritance<KeyedSelect name="bulk_inherit" defaultValue=""><option value="">No change</option><option value="own">System-specific (not inherited)</option>
                {providers.map((p) => <optgroup key={p.id} label={`${p.name} (offers ${p.n} of this system's controls)`}><option value={`common:${p.id}`}>Common, inherited from {p.name}</option><option value={`hybrid:${p.id}`}>Hybrid, shared with {p.name}</option></optgroup>)}
              </KeyedSelect></label>
            </div>
            {waiting > 0 && <label className="chk"><input type="checkbox" name="bulk_reviewed" /> Copied statements: reviewed, and right for this system as they stand</label>}
            <p className="small mut" style={{ margin: "0 0 8px" }}>Each control is checked as on its own page. Inheritance applies only to the controls the provider offers as common, and a Common control keeps its provider&apos;s status. Controls left alone are named after you save.</p>
            <BulkSubmit form="bulk" what="controls">Change the selected controls</BulkSubmit>
          </details>
        </form>
      )}
      <div className="card tight">
        <h2>{rows.length} controls</h2>
        {rows.length === 0 ? <div className="empty">No controls. <Link href={`/systems/${sys.id}/select`}>Select a baseline</Link> first.</div> : (
          <div className="tw"><table>
            <thead><tr>{canEdit && <th scope="col"><CheckAll form="bulk" what="controls" /></th>}<th scope="col">Control</th><th scope="col">Origin</th><th scope="col">Type</th><th scope="col">Implementation</th><th scope="col">Assessment</th><th scope="col">Last assessed</th>{am && <th scope="col">{am.kind === "cms" ? "CMS ARS" : "DHS 4300A"}</th>}<th scope="col">ZT</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.control_id} className={r.included ? undefined : "dim"}>
                {canEdit && <td><input type="checkbox" form="bulk" name="ids" value={r.control_id} aria-label={`Select ${r.label}`} /></td>}
                <td><Link href={`/systems/${sys.id}/controls/${r.control_id}`}><b className="mono">{r.label}</b> {r.title}</Link>{!r.included && <> <Chip v="Tailored out" /></>}{!!r.included && r.copied_from && <div title={`Copied from ${copiedFrom(r.copied_from)} on ${fmtDate(r.copied_at)}; not reviewed for this system yet`}><Chip v="Copied: review" tone="warn" /></div>}{ownGap.get(r.control_id) && <div title={`Owned by ${ownGap.get(r.control_id)!.owner}`}><Chip v={ownGap.get(r.control_id)!.gap} tone="warn" /></div>}</td>
                <td className="small">{r.origin.replace("overlay:", "")}</td>
                <td className="small">{r.control_type}{r.provider_name && <div className="mut">from {r.provider_name}</div>}{inh.get(r.control_id) && <div title={`At the provider: ${inheritText[inh.get(r.control_id)!]}`}><Chip v={`Provider: ${inh.get(r.control_id)}`} tone={inh.get(r.control_id) === "Assessment overdue" ? "warn" : "bad"} /></div>}</td>
                <td><Chip v={effImpl(r)} />{(() => { const ps = planState({ ...r, impl_status: effImpl(r) }, today); return ps && ps !== "Scheduled" ? <div><Chip v={ps === "Late" ? `Planned ${r.planned_date} (late)` : ps === "No date" ? "No planned date" : `Planned ${r.planned_date}`} tone={planTone(ps)} /></div> : ps ? <div className="small mut">Planned {r.planned_date}</div> : null; })()}</td>
                <td><Chip v={effAssess(r)} />{off.get(r.control_id) && <div><Link href={`/systems/${sys.id}/poam?new=1&control=${encodeURIComponent(r.control_id)}#new`} title="Open a POA&M item for this weakness (CA-5)"><Chip v={off.get(r.control_id) === "No POA&M" ? "No POA&M item" : "POA&M item closed"} tone="bad" /></Link></div>}{reg.get(r.control_id) && <div title={`Satisfied on ${reg.get(r.control_id)!.was}; Other Than Satisfied in ${reg.get(r.control_id)!.assessment} on ${reg.get(r.control_id)!.now}`}><Chip v="Regressed" tone="warn" /></div>}{evGap.get(r.control_id) && <div><Link href={`/systems/${sys.id}/controls/${r.control_id}`}><Chip v={evGap.get(r.control_id)!} tone="warn" /></Link></div>}</td>
                <td className="small nowrap">{r.last_assessed ?? "—"}</td>
                {am && (() => { const m = mk(r.control_id), short = assessedTooRarely(m, r.assess_frequency_days, !!r.included); return (
                  <td className="small">{m?.assess && <div>Assess: {m.assess.replace(/ \(.*\)$/, "")}{short && <span style={{ color: "var(--warn)" }}> (here every {r.assess_frequency_days} days)</span>}</div>}
                    {markLabels(m).length > 0 && <div className="mut">{markLabels(m).join(", ")}</div>}</td>
                ); })()}
                <td className="small">{zt[toZtId(r.control_id)]?.pillars.length ? zt[toZtId(r.control_id)].pillars.length + " pillar(s)" : ""}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
