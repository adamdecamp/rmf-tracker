import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { profile, functions, tests, gaps, CP_ROLES, TEST_KINDS, type Outcome } from "@/lib/contingency";
import { saveContingencyProfile, saveContingencyFunction, recordContingencyTest } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi, fmtDate, KeyedSelect } from "@/components/ui";

import { artifactChoices } from "@/lib/artifacts";
export const metadata = { title: "Contingency planning" };

const h = (v: number | null) => (v == null ? "—" : `${v} h`);
const tone = (r: string | null) => (r === "Met" ? "ok" : r === "Partially met" ? "warn" : r === "Not met" ? "bad" : undefined);

export default async function Contingency({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/contingency`;
  const edit = can([...CP_ROLES]);
  const p = profile(sys.id);
  const funcs = functions(sys.id);
  const list = tests(sys.id);
  const gs = gaps(sys.id);
  const arts = artifactChoices(sys.id, [p?.plan_artifact_id], "Contingency Plan");
  const lastTest = list.find((t) => t.kind !== "Backup restoration test");
  const Sys = () => <><Back to={back} /><Hidden name="system_id" value={sys.id} /></>;
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Plan approved" v={p?.plan_approved_on ? fmtDate(p.plan_approved_on) : "—"} h={p?.plan_version ? `Version ${p.plan_version}` : "No version recorded"} />
        <Kpi l="Mission / business functions" v={funcs.length} h="Business impact analysis (CP-2)" />
        <Kpi l="Last test or exercise" v={lastTest ? fmtDate(lastTest.test_date) : "Never"} h={lastTest ? <Chip v={lastTest.result ?? "Not measured"} tone={tone(lastTest.result)} /> : "CP-4"} />
        <Kpi l="Plan gaps" v={gs.length} h={gs.length ? "See below" : "None found"} />
      </div>
      {gs.length > 0 && (
        <div className="card">
          <h2>Gaps</h2>
          <ul className="small">{gs.map((g, i) => <li key={i}><span className="mono">{g.control}</span> {g.text}</li>)}</ul>
          <p className="small mut">Alternate sites and backups are checked against the controls selected for this system. Track the yearly plan review and test cadence on the <Link href={`/systems/${sys.id}/reviews`}>Reviews</Link> tab; tests recorded here count toward CP-4 (and backup restoration tests toward CP-9(1)) when those reviews are tracked.</p>
        </div>
      )}
      <div className="grid g2">
        <form action={saveContingencyProfile} className="card">
          <Sys />
          <h2>Contingency plan (CP-2)</h2>
          <fieldset disabled={!edit} style={{ border: 0, padding: 0, margin: 0 }}>
            <label className="f">Plan document<KeyedSelect name="plan_artifact_id" defaultValue={p?.plan_artifact_id ?? ""}><option value="">— Upload it under Artifacts, then choose it —</option>{arts.map((a) => <option key={a.id} value={a.id}>{a.title} ({a.category})</option>)}</KeyedSelect></label>
            <div className="row"><label className="f">Version<input name="plan_version" defaultValue={p?.plan_version} /></label><label className="f">Approved on<input type="date" name="plan_approved_on" defaultValue={p?.plan_approved_on ?? ""} /></label></div>
            <label className="f">Alternate storage site (CP-6)<input name="alt_storage" defaultValue={p?.alt_storage} placeholder="Location and how far from the primary site" /></label>
            <label className="f">Alternate processing site (CP-7)<input name="alt_processing" defaultValue={p?.alt_processing} placeholder="Location, agreement, and time to operational" /></label>
            <label className="f">Telecommunications services (CP-8)<input name="telecom" defaultValue={p?.telecom} /></label>
            <div className="row"><label className="f">Backup frequency (CP-9)<input name="backup_frequency" defaultValue={p?.backup_frequency} placeholder="Nightly incremental, weekly full" /></label><label className="f">Backups kept at<input name="backup_location" defaultValue={p?.backup_location} /></label></div>
            <label className="f">Notes<textarea name="notes" defaultValue={p?.notes} style={{ minHeight: 40 }} /></label>
            <button className="pri sm">Save plan record</button>
          </fieldset>
        </form>
        <div className="card">
          <h2>Business impact analysis</h2>
          <p className="small mut">For each mission or business function: maximum tolerable downtime (MTD), recovery time objective (RTO, no longer than the MTD) and recovery point objective (RPO, how much data can be lost), in hours (NIST SP 800-34).</p>
          <table className="small">
            <thead><tr><th scope="col">#</th><th scope="col">Function</th><th scope="col" className="num">MTD</th><th scope="col" className="num">RTO</th><th scope="col" className="num">RPO</th></tr></thead>
            <tbody>{funcs.map((f) => <tr key={f.id}><td>{f.priority}</td><td><b>{f.name}</b>{f.dependencies && <div className="mut">Depends on: {f.dependencies}</div>}</td><td className="num">{h(f.mtd_hours)}</td><td className="num">{h(f.rto_hours)}</td><td className="num">{h(f.rpo_hours)}</td></tr>)}</tbody>
          </table>
          {!funcs.length && <p className="small mut">No functions yet.</p>}
          {edit && funcs.map((f) => (
            <details key={f.id}><summary className="small">Edit {f.name}</summary>
              <FuncForm sysId={sys.id} back={back} f={f} />
            </details>
          ))}
          {edit && <details open={!funcs.length}><summary className="small"><b>Add a function</b></summary><FuncForm sysId={sys.id} back={back} /></details>}
        </div>
      </div>
      {edit && (
        <form action={recordContingencyTest} className="card">
          <Sys />
          <h2>Record a test or exercise (CP-4)</h2>
          <div className="row">
            <label className="f">Date<input type="date" name="test_date" required max={new Date().toISOString().slice(0, 10)} /></label>
            <label className="f">Kind<KeyedSelect name="kind">{TEST_KINDS.map((k) => <option key={k}>{k}</option>)}</KeyedSelect></label>
            <label className="f" style={{ flex: 2 }}>Participants<input name="participants" placeholder="Roles or names" /></label>
          </div>
          <label className="f">Scenario<input name="scenario" required placeholder="For example: loss of the primary data center; restore at the alternate site" /></label>
          {funcs.length > 0 && (
            <table className="small" style={{ margin: "6px 0" }}>
              <thead><tr><th scope="col">Function</th><th scope="col" className="num">RTO</th><th scope="col">Actual recovery (h)</th><th scope="col" className="num">RPO</th><th scope="col">Actual data loss (h)</th></tr></thead>
              <tbody>{funcs.map((f) => <tr key={f.id}><td>{f.name}</td><td className="num">{h(f.rto_hours)}</td><td><input name={`rec_${f.id}`} aria-label={`Actual recovery hours for ${f.name}`} inputMode="decimal" style={{ width: 90 }} placeholder="not tested" /></td><td className="num">{h(f.rpo_hours)}</td><td><input name={`loss_${f.id}`} aria-label={`Actual data loss hours for ${f.name}`} inputMode="decimal" style={{ width: 90 }} /></td></tr>)}</tbody>
            </table>
          )}
          <label className="f">Findings and lessons learned<textarea name="findings" style={{ minHeight: 50 }} /></label>
          <div className="row">
            <label className="f" style={{ flex: 2 }}>After-action report<KeyedSelect name="artifact_id"><option value="">— none —</option>{arts.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</KeyedSelect></label>
            <label className="chk auto"><input type="checkbox" name="make_poams" defaultChecked /> Open a POA&amp;M item for each missed objective</label>
          </div>
          <button className="pri sm">Record test</button>
        </form>
      )}
      <div className="card tight">
        <h2 style={{ padding: "10px 12px 0" }}>Test history</h2>
        <table>
          <thead><tr><th scope="col">Date</th><th scope="col">Kind</th><th scope="col">Result</th><th scope="col">Objectives</th><th scope="col">Follow-up</th></tr></thead>
          <tbody>{list.map((t) => {
            const os = JSON.parse(t.outcomes) as (Outcome & { name: string })[];
            const poams = JSON.parse(t.poam_ids) as number[];
            return (
              <tr key={t.id}>
                <td className="nowrap">{fmtDate(t.test_date)}</td>
                <td>{t.kind}<div className="small mut">{t.scenario}</div></td>
                <td><Chip v={t.result ?? "Not measured"} tone={tone(t.result)} /></td>
                <td className="small">{os.map((o) => <div key={o.function_id} style={{ color: o.met === false ? "var(--bad)" : undefined }}>{o.name}: {o.met == null ? "not measured" : o.met ? "met" : o.why}</div>)}{t.findings && <div className="mut">{t.findings}</div>}</td>
                <td className="small">{poams.map((pid) => <div key={pid}><Link href={`/systems/${sys.id}/poam/${pid}`}>POA&amp;M #{pid}</Link></div>)}{t.artifact_id && <div><a href={`/api/artifacts/${t.artifact_id}`}>{t.artifact_title}</a></div>}{t.review_event_id && <div className="mut">Counted on Reviews</div>}<div className="mut">by {t.recorded_by_name}</div></td>
              </tr>
            );
          })}</tbody>
        </table>
        {!list.length && <div className="empty">No tests recorded yet.</div>}
      </div>
    </>
  );
}

function FuncForm({ sysId, back, f }: { sysId: number; back: string; f?: { id: number; name: string; priority: number; mtd_hours: number | null; rto_hours: number | null; rpo_hours: number | null; dependencies: string; procedure: string } }) {
  return (
    <form action={saveContingencyFunction} style={{ marginTop: 6 }}>
      <Back to={back} /><Hidden name="system_id" value={sysId} />{f && <Hidden name="function_id" value={f.id} />}
      <div className="row">
        <label className="f" style={{ flex: 3 }}>Function<input name="name" required defaultValue={f?.name} placeholder="For example: Process pay transactions" /></label>
        <label className="f">Priority<input type="number" name="priority" min={1} max={99} defaultValue={f?.priority ?? 1} /></label>
      </div>
      <div className="row">
        <label className="f">MTD (h)<input name="mtd_hours" inputMode="decimal" defaultValue={f?.mtd_hours ?? ""} /></label>
        <label className="f">RTO (h)<input name="rto_hours" inputMode="decimal" defaultValue={f?.rto_hours ?? ""} /></label>
        <label className="f">RPO (h)<input name="rpo_hours" inputMode="decimal" defaultValue={f?.rpo_hours ?? ""} /></label>
      </div>
      <label className="f">Depends on<input name="dependencies" defaultValue={f?.dependencies} placeholder="Components, services, other systems" /></label>
      <label className="f">Recovery procedure<textarea name="procedure" defaultValue={f?.procedure} style={{ minHeight: 40 }} /></label>
      <div className="actions"><button className="sm">{f ? "Save" : "Add function"}</button>{f && <button className="sm danger" name="op" value="delete" aria-label={`Remove ${f.name}`}>Remove</button>}</div>
    </form>
  );
}
