import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { moduleOn } from "@/lib/modules";
import { BASELINES, OVERLAYS, overallImpact, systemControls, baselineName, baselineCheck } from "@/lib/systems";
import { selectBaseline, selectOverlay, addControl, updateSystem, agencyFrequencyAction } from "@/app/actions";
import { frequencyPlan } from "@/lib/agency-frequency";
import { TaskList } from "@/components/TaskList";
import { revName } from "@/lib/rev";
import { suggestBaseline } from "@/lib/baseline-core";
import { registrationPicture } from "@/lib/registration";
import { WorkflowPanel } from "@/components/WorkflowPanel";
import { Back, Chip, Flash, Hidden, Kpi } from "@/components/ui";

export const metadata = { title: "Select" };

export default async function Select({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, edit, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/select`;
  const rows = systemControls(sys.id);
  const impact = overallImpact(sys);
  const rev = sys.control_rev;
  const suggested = suggestBaseline(impact, rev, !!registrationPicture(sys.id).reg.nss, { c: sys.conf, i: sys.integ, a: sys.avail });
  // DHS's and CMS's baselines (and CMS's HVA overlay) are offered when their module is on, or the system already uses one.
  const agency = (id: string) => (id.startsWith("dhs-") ? "dhs" : id.startsWith("cms-") ? "cms" : null);
  const offered = (id: string) => { const m = agency(id); return !m || moduleOn(m) || sys.baseline === id; };
  const baselines = BASELINES.filter((b) => (b.revs as readonly string[]).includes(rev) && offered(b.id));
  const overlays = OVERLAYS.filter((o) => (o.revs as readonly string[]).includes(rev) && offered(o.id));
  const by = (f: (r: (typeof rows)[number]) => string) => rows.reduce<Record<string, number>>((o, r) => ((o[f(r)] = (o[f(r)] ?? 0) + 1), o), {});
  const origins = by((r) => r.origin), types = by((r) => (r.included ? r.control_type : "Tailored out"));
  const drift = baselineCheck(sys.id);
  const freq = frequencyPlan(sys.id);
  const ids = (xs: { label: string }[]) => xs.slice(0, 40).map((x) => x.label).join(", ") + (xs.length > 40 ? ` and ${xs.length - 40} more` : "");
  const providers = all<{ id: number; name: string; n: number }>("SELECT s.id, s.name, COUNT(c.control_id) n FROM systems s LEFT JOIN system_controls c ON c.system_id = s.id AND c.offered_as_common = 1 WHERE s.is_ccp = 1 AND s.id <> ? GROUP BY s.id", sys.id);
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Baseline" v={<span style={{ fontSize: 16 }}>{baselineName(sys.baseline)}</span>} h={impact ? `System impact: ${impact}` : "Not yet categorized"} />
        <Kpi l="Selected controls" v={rows.filter((r) => r.included).length} h={`${rows.length - rows.filter((r) => r.included).length} tailored out`} />
        <Kpi l="By origin" v={<span style={{ fontSize: 14 }}>{Object.entries(origins).map(([k, v]) => <div key={k}>{k.replace("overlay:", "overlay ")}: {v}</div>)}</span>} />
        <Kpi l="Allocation (S-3)" v={<span style={{ fontSize: 14 }}>{Object.entries(types).map(([k, v]) => <div key={k}>{k}: {v}</div>)}</span>} />
      </div>
      {drift && (drift.error || drift.missing.length > 0 || drift.extra.length > 0) && (
        <div className="card">
          <h2>Baseline check</h2>
          {drift.error ? <div className="note">{drift.error}</div> : <>
            {drift.missing.length > 0 && <>
              <p className="small"><b>{drift.missing.length} control(s)</b> that {baselineName(drift.baseline)} selects at the current categorization aren&apos;t on the system, for example after the categorization was raised or the baseline changed: <span className="mono">{ids(drift.missing)}</span></p>
              {edit && <form action={selectBaseline}>
                <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="baseline" value={drift.baseline} />
                {sys.categorization_status !== "approved" && <label className="chk"><input type="checkbox" name="force" /> Proceed anyway before categorization approval</label>}
                <button className="pri sm">Add the {drift.missing.length} missing control(s)</button>
              </form>}
            </>}
            {drift.extra.length > 0 && <p className="small" style={{ marginTop: 8 }}><b>{drift.extra.length} control(s)</b> added by a baseline are no longer selected by {baselineName(drift.baseline)} at the current categorization: <span className="mono">{ids(drift.extra)}</span>. They stay on the system; tailor any out from its control page, with a justification.</p>}
          </>}
        </div>
      )}
      <div className="grid g2">
        <div className="card">
          <h2>Control baseline (S-1)</h2>
          {sys.categorization_status !== "approved" && <div className="note">The categorization has not been approved yet (C-3). You can still select a provisional baseline.</div>}
          {edit ? (
            <form action={selectBaseline}>
              <Back to={back} /><Hidden name="system_id" value={sys.id} />
              <p className="small mut">Baselines for <b>{revName(rev)}</b>. Change the revision under Prepare while no controls are selected.</p>
              {baselines.map((b) => (
                <label key={b.id} className="chk"><input type="radio" name="baseline" value={b.id} defaultChecked={(sys.baseline ?? suggested) === b.id} required /> {b.name}{b.id === suggested && <Chip v="matches categorization" tone="ok" />}</label>
              ))}
              {sys.categorization_status !== "approved" && <label className="chk"><input type="checkbox" name="force" /> Proceed anyway before categorization approval</label>}
              <button className="pri">Apply baseline</button>
              <p className="small mut" style={{ marginTop: 8 }}>Applying adds the baseline's controls. Existing controls and their implementation data are never overwritten. CNSSI 1253 baselines come from CNSSI 1253 Appendix D (2022): "by C/I/A" selects per objective from the system&apos;s categorization, as CNSSI 1253 does; Low, Moderate and High apply one level to all three. FedRAMP baselines come from FedRAMP's legacy Security Controls Baseline workbook, which FedRAMP marks as being replaced by the FedRAMP Consolidated Rules for 2026; check current FedRAMP requirements before relying on them. Tailored LI-SaaS adds the Low controls except those tailored FED or NSO.</p>
            </form>
          ) : <p>{baselineName(sys.baseline)}</p>}
          <p className="small" style={{ marginTop: 8 }}>{rows.length === 0
            ? <>Or <Link href={`/systems/${sys.id}/select/template`}>start from a system template</Link>: another system&apos;s selection, tailoring and inheritance, with its statements if it was saved with them.</>
            : <><Link href={`/systems/${sys.id}/select/template`}>System templates</Link>: save this selection for new systems of the same kind to start from.</>}</p>
        </div>
        <div className="card">
          <h2>Overlays &amp; tailoring (S-2)</h2>
          {rev === "rev4" && <div className="note">The privacy baseline, CNSSI 1253, DoD Zero Trust and classified overlays are published against Rev. 5 and are not offered for Rev. 4 systems. Add individual controls below instead.</div>}
          {edit && overlays.map((o) => (
            <form key={o.id} action={selectOverlay} className="row" style={{ alignItems: "center", marginBottom: 6 }}>
              <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="overlay" value={o.id} />
              <div style={{ flex: 4 }}><b>{o.name}</b><div className="small mut">{o.note}</div></div>
              <button className="auto sm">Apply</button>
            </form>
          ))}
          {edit && (
            <form action={addControl} style={{ marginTop: 12 }}>
              <Back to={back} /><Hidden name="system_id" value={sys.id} />
              <div className="row">
                <label className="f" style={{ flex: 2 }}>Add controls (IDs, comma separated)<input name="control_ids" placeholder="AC-2(5), SC-7(18), SI-4(2)" required /></label>
                <label className="f" style={{ flex: 2 }}>Justification<input name="justification" placeholder="Supplemented due to…" /></label>
                <button className="auto" style={{ marginBottom: 10 }}>Add</button>
              </div>
            </form>
          )}
          <p className="small">To tailor a control out (scoping, compensating controls), open it from the <Link href={`/systems/${sys.id}/controls`}>Controls</Link> list.</p>
        </div>
      </div>
      <div className="grid g2">
        <div className="card">
          <h2>Control allocation &amp; inheritance (S-3)</h2>
          <p className="small">Mark each control System-Specific, Hybrid or Common on its control page. Common and hybrid controls can be inherited from a common control provider:</p>
          {providers.length ? <table><tbody>{providers.map((p) => <tr key={p.id}><td><Link href={`/systems/${p.id}`}>{p.name}</Link></td><td className="num">{p.n} controls offered</td></tr>)}</tbody></table> : <p className="mut small">No other common control providers are registered.</p>}
        </div>
        <form action={updateSystem} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <h2>Continuous monitoring strategy (S-5)</h2>
          <textarea name="conmon_strategy" aria-label="Continuous monitoring strategy" defaultValue={sys.conmon_strategy} disabled={!edit} style={{ minHeight: 140 }} placeholder="Monitoring frequency by control type, automated tools (ACAS, HBSS, SIEM), A.U.D.I.T. personnel snapshot cadence, reporting to AO…" />
          <p className="small mut">Per-control assessment frequency is set on each control page (default 365 days){freq ? `, or from ${freq.source} below` : ""}.</p>
          {edit && <button>Save strategy</button>}
        </form>
        {freq && (
          <div className="card">
            <h2>Assessment frequencies from {freq.source}</h2>
            <p className="small" style={{ marginTop: 0 }}>
              {freq.source.startsWith("CMS")
                ? <>CMS gives each control an assessment frequency (annually, every three years, quarterly or monthly). </>
                : <>DHS assesses its core controls every year; Attachment CC sets no frequency for the rest. </>}
              <b>{freq.tighten.length}</b> selected control{freq.tighten.length === 1 ? " is" : "s are"} assessed less often than that{freq.lengthen.length > 0 && <>, and <b>{freq.lengthen.length}</b> more often</>}.{freq.unset > 0 && <span className="mut"> {freq.unset} have no frequency from {freq.source} and keep their own.</span>}
            </p>
            {freq.tighten.length > 0 && <p className="small mono">{freq.tighten.slice(0, 30).map((c) => `${c.control_id.toUpperCase()} ${c.from}→${c.to}`).join(", ")}{freq.tighten.length > 30 ? ` and ${freq.tighten.length - 30} more` : ""}</p>}
            {edit && (freq.tighten.length > 0 || freq.lengthen.length > 0) && (
              <form action={agencyFrequencyAction}>
                <Back to={back} /><Hidden name="system_id" value={sys.id} />
                {freq.lengthen.length > 0 && <label className="chk"><input type="checkbox" name="lengthen" /> Also lengthen the {freq.lengthen.length} assessed more often than {freq.source} requires</label>}
                <button className="pri sm">Set frequencies from {freq.source}</button>
              </form>
            )}
            <p className="small mut" style={{ marginTop: 8 }}>Each change is logged. Frequencies stay editable on each control page.</p>
          </div>
        )}
      </div>
      <WorkflowPanel u={u} systemId={sys.id} kind="ssp" back={back} note="Submitting routes the security and privacy plan (selected controls and planned implementations) to the ISSM and AO for approval (S-6)." />
      <TaskList systemId={sys.id} step="select" back={back} canEdit={edit || can(["AO", "AODR"])} />
    </>
  );
}
