import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { fwAssessments, fwView, systemStandings, carrySources, fwDefaults, TARGETS } from "@/lib/frameworks";
import { target as fwTarget } from "@/lib/frameworks-core";
import { scopePicture } from "@/lib/cmmc-scope";
import { contractsOf } from "@/lib/contracts";
import { summaryLine } from "@/lib/cmmc-scope-core";
import { sspPicture, latestSsp } from "@/lib/ssp171";
import { sspDue, sspRef } from "@/lib/ssp171-core";
import { cmmcReadinessFor } from "@/lib/cmmc-ready";
import { fwCreateAction, fwRequireAction } from "@/app/actions";
import { EDITOR_ROLES } from "@/lib/rmf";
import { baselineName } from "@/lib/systems";
import { revName } from "@/lib/rev";
import { Back, Chip, Flash, Hidden, fmtDate, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Frameworks" };

export default async function SystemFrameworks({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/frameworks`;
  const list = fwAssessments(sys.id).map((a) => ({ a, v: fwView(a) }));
  const required = systemStandings(sys.id);
  const requiredIds = new Set(required.map((r) => r.target));
  // The current status of each CMMC kind: its latest completed assessment.
  const current = TARGETS.filter((t) => t.level).map((t) => ({ t, x: list.filter(({ a }) => a.target === t.id && a.status === "Completed").sort((p, q) => (q.a.status_date ?? q.a.assessed_on ?? "").localeCompare(p.a.status_date ?? p.a.assessed_on ?? ""))[0] })).filter((c) => c.x);
  const edit = can([...EDITOR_ROLES, "SCA"]);
  const manage = can(["ISSM", "SO"]);
  const sc = scopePicture(sys.id);
  const planRev = requiredIds.has("nist-171r3") && !TARGETS.some((t) => t.set !== "r3" && requiredIds.has(t.id)) ? "r3" : "r2";
  const plan = sspPicture(sys.id, planRev).c, planV = latestSsp(sys.id, planRev), planDue = sspDue(planV, new Date().toISOString().slice(0, 10));
  const r2Plan = latestSsp(sys.id, "r2");
  const next = required.find((r) => r.standing.state !== "Met")?.target ?? required[0]?.target ?? "cmmc-l2-self";
  return (
    <>
      <Flash sp={sp} />
      <div className="card">
        <h2>Frameworks this system must meet</h2>
        <p className="small mut" style={{ marginTop: 0 }}>
          Every system follows the RMF with its control baseline ({revName(sys.control_rev)}, {baselineName(sys.baseline)}), set in the <Link href={`/systems/${sys.id}/select`}>Select</Link> step.
          Record here any other framework the system must meet, and why: a contract clause, a solicitation, or a policy.
        </p>
        {required.length ? (
          <table>
            <thead><tr><th scope="col">Framework</th><th scope="col">Why</th><th scope="col">Where it stands</th>{manage && <th scope="col"><span className="sr-only">Remove</span></th>}</tr></thead>
            <tbody>{required.map((r) => (
              <tr key={r.target}>
                <td className="nowrap"><b>{r.t.label}</b><div className="small mut">{r.t.cite}</div></td>
                <td className="small">{r.basis || <span className="mut">Not recorded</span>}<div className="mut">Added {r.added_at.slice(0, 10)}{r.added_by ? ` by ${r.added_by}` : ""}</div></td>
                <td className="small"><Chip v={r.standing.state} tone={r.standing.tone} /> {r.standing.detail}{r.standing.via && <> <Link href={`${back}/${r.standing.via.id}`}>Open</Link></>}</td>
                {manage && (
                  <td>
                    <form action={fwRequireAction}>
                      <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="remove" /><Hidden name="target" value={r.target} />
                      <button className="sm" aria-label={`Stop requiring ${r.t.label}`}>Remove</button>
                    </form>
                  </td>
                )}
              </tr>
            ))}</tbody>
          </table>
        ) : <p style={{ margin: "4px 0" }}>No other framework is required yet.</p>}
        {contractsOf(sys.id).length > 0 && <p className="small" style={{ margin: "6px 0 0" }}><b>Contracts:</b> {contractsOf(sys.id).map((c, i) => <span key={c.id}>{i > 0 && "; "}<Link href={`/compliance/contracts#c${c.id}`}>{c.number}</Link>{c.target ? ` (${TARGETS.find((x) => x.id === c.target)?.label}${c.ends_on ? `, to ${c.ends_on}` : ""})` : ""}</span>)}</p>}
        {manage && TARGETS.some((t) => !requiredIds.has(t.id)) && (
          <form action={fwRequireAction} className="row" style={{ marginTop: 10 }}>
            <Back to={back} /><Hidden name="system_id" value={sys.id} />
            <label className="f">Framework<KeyedSelect name="target" required defaultValue="">{[<option key="" value="" disabled>Choose…</option>, ...TARGETS.filter((t) => !requiredIds.has(t.id)).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)]}</KeyedSelect></label>
            <label className="f" style={{ flex: 2 }}>Why it is required<input name="basis" maxLength={300} placeholder="e.g. contract clause DFARS 252.204-7021, CMMC Level 2 (C3PAO)" /></label>
            <button className="auto" style={{ marginBottom: 10 }}>Require framework</button>
          </form>
        )}
        <p className="small mut" style={{ margin: "8px 0 0" }}>
          A higher CMMC status satisfies the lower ones for the same CMMC Assessment Scope (32 CFR 170.16(a), 170.17(a), 170.18(a)); Level 3 is kept only with a current
          Final Level 2 (C3PAO). A CMMC Level 2 assessment also shows where the system stands on SP 800-171 Rev 2, whose requirements it assesses (32 CFR 170.14(c)(3)).
        </p>
      </div>
      {(() => {
        const rd = cmmcReadinessFor(sys.id);
        if (!rd) return null;
        const TONE = { pass: "ok", warn: "warn", fail: "bad" } as const;
        return (
          <div className="card" id="readiness">
            <h2>Ready for a {rd.target.label} assessment?</h2>
            <p className="small mut" style={{ marginTop: 0 }}>{rd.failing ? `${rd.failing} item(s) to fix` : "Nothing blocking"}{rd.warnings ? `, ${rd.warnings} to review` : ""}{rd.assessment ? `; results from "${rd.assessment.name}"` : ""}.</p>
            <table className="small">
              <thead className="sr-only"><tr><th scope="col">Status</th><th scope="col">Check</th></tr></thead>
              <tbody>{rd.checks.map((c) => (
                <tr key={c.id}><td style={{ width: 90 }}><Chip v={c.status === "pass" ? "Ready" : c.status === "warn" ? "Review" : "Fix"} tone={TONE[c.status]} /></td>
                  <td><b>{c.title}</b> <span className="mut">({c.cite})</span><div>{c.detail}</div></td></tr>
              ))}</tbody>
            </table>
          </div>
        );
      })()}
      <div className="card">
        <h2>CMMC Assessment Scope</h2>
        <p style={{ margin: "4px 0" }}>Level {sc.level} rules: <b>{sc.summary.inScope}</b> of {sc.summary.total} inventory components in scope ({summaryLine(sc.summary)}).
          {sc.gaps.length > 0 && <> <Chip v={`${sc.gaps.length} scoping gap${sc.gaps.length === 1 ? "" : "s"}`} tone="warn" /></>}
          {sc.espProblems > 0 && <> <Chip v={`${sc.espProblems} service provider issue${sc.espProblems === 1 ? "" : "s"}`} tone="warn" /></>}</p>
        <Link href={`${back}/scope`}>Categorize assets and service providers (32 CFR 170.19)</Link>
      </div>
      <div className="card">
        <h2>System security plan (SP 800-171)</h2>
        <p style={{ margin: "4px 0" }}>{planRev === "r2" ? "Rev 2" : "Rev 3"}: <b>{plan.documented}</b> of {plan.total} requirements documented ({plan.pct}%).{" "}
          {planV ? <>Published version {planV.version}, {planV.published_on}. <Chip v={planDue.state === "Current" ? `Update by ${planDue.due}` : planDue.state === "Due soon" ? `Update due ${planDue.due}` : `Update overdue since ${planDue.due}`} tone={planDue.state === "Current" ? "" : planDue.state === "Due soon" ? "warn" : "bad"} /></> : <Chip v="Not published" tone="warn" />}</p>
        <Link href={`${back}/ssp?rev=${planRev}`}>Write and publish the plan</Link>
      </div>
      <div className="card">
        <h2>CMMC status</h2>
        {current.length ? (
          <table>
            <thead><tr><th scope="col">Level</th><th scope="col">Status</th><th scope="col">Score</th><th scope="col">CMMC Status Date</th><th scope="col">Closeout due</th><th scope="col">Valid until</th><th scope="col">Affirmation due</th></tr></thead>
            <tbody>{current.map(({ t, x }) => (
              <tr key={t.id}>
                <td><Link href={`${back}/${x!.a.id}`}>{t.label}</Link></td>
                <td><Chip v={x!.v.life.state === "Final" || x!.v.life.state === "Conditional" ? `${x!.v.life.state} ${t.status}` : x!.v.life.state} tone={x!.v.life.tone} /></td>
                <td>{x!.a.score != null ? `${x!.a.score} of ${x!.v.score.max}` : "—"}</td>
                <td>{fmtDate(x!.a.status_date)}</td><td>{fmtDate(x!.v.life.closeoutDue)}</td><td>{fmtDate(x!.v.life.validUntil)}</td>
                <td>{x!.v.life.affirmDue ? <Chip v={x!.v.life.affirmDue} tone={x!.v.life.affirmDue <= new Date().toISOString().slice(0, 10) ? "bad" : ""} /> : "—"}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : <p className="mut" style={{ margin: 0 }}>No completed CMMC assessment is recorded for this system.</p>}
        <p className="small mut" style={{ margin: "8px 0 0" }}>
          Statuses follow 32 CFR Part 170: Level 1 is self-assessed every year; Levels 2 and 3 every three years, counted from the CMMC Status Date. A Conditional status must be
          closed out within 180 days. The Affirming Official affirms continuing compliance in SPRS at each status and annually. The requirements are in the <Link href="/frameworks">800-171 and CMMC catalog</Link>.
        </p>
      </div>
      <div className="card tight">
        <h2>Assessments</h2>
        <table>
          <thead><tr><th scope="col">Assessment</th><th scope="col">Type</th><th scope="col">Progress</th><th scope="col">Score</th><th scope="col">Result</th><th scope="col">Assessed</th><th scope="col">Status</th></tr></thead>
          <tbody>{list.map(({ a, v }) => (
            <tr key={a.id}>
              <td><Link href={`${back}/${a.id}`}><b>{a.name}</b></Link>{a.assessor && <div className="small mut">{a.assessor.slice(0, 80)}</div>}</td>
              <td>{v.t.label}</td>
              <td className="small nowrap">{v.score.total - v.score.unassessed} of {v.score.total}{v.score.notMet ? <> · <span style={{ color: "var(--bad)" }}>{v.score.notMet} NOT MET</span></> : null}</td>
              <td>{v.score.max != null ? `${v.score.score} of ${v.score.max}` : "—"}</td>
              <td className="small">{v.outcome.label}</td>
              <td className="nowrap">{fmtDate(a.assessed_on)}</td>
              <td><Chip v={v.life.state} tone={v.life.tone || (a.status === "Completed" ? "" : "warn")} /></td>
            </tr>
          ))}</tbody>
        </table>
        {!list.length && <div className="empty">No 800-171 or CMMC assessment yet.</div>}
      </div>
      {edit && (
        <form action={fwCreateAction} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <h2>Start an assessment</h2>
          <div className="row">
            <label className="f">Assess against<KeyedSelect name="target" required defaultValue={next}>{TARGETS.map((t) => <option key={t.id} value={t.id}>{t.label}{requiredIds.has(t.id) ? " (required)" : ""}</option>)}</KeyedSelect></label>
            <label className="f" style={{ flex: 2 }}>Name<input name="name" required maxLength={200} defaultValue={`${sys.acronym || sys.name} assessment ${new Date().getFullYear()}`} /></label>
          </div>
          {carrySources(sys.id).length > 0 && (
            <label className="f">Start from
              <KeyedSelect name="from" defaultValue="">
                <option value="">Nothing: every requirement starts unassessed</option>
                {carrySources(sys.id).map((x) => <option key={x.id} value={x.id}>Carry forward &ldquo;{x.name}&rdquo; ({fwTarget(x.target)?.label}, {x.assessed_on ?? "date not recorded"})</option>)}
              </KeyedSelect>
              <span className="hint">Results, objectives, notes and evidence are copied, and each one must be confirmed or changed before the new assessment is completed. Only an assessment of the same requirements can be carried forward.</span>
            </label>
          )}
          <label className="f">CMMC Assessment Scope<textarea name="scope" maxLength={4000} style={{ minHeight: 50 }} placeholder="The systems, assets and locations in scope (32 CFR 170.19)" /></label>
          <div className="row">
            <label className="f">CAGE codes<input name="cage_codes" maxLength={500} placeholder="Every CAGE code the scope covers" defaultValue={fwDefaults().cage_codes} /></label>
            <label className="f">Assessor<input name="assessor" maxLength={1000} placeholder="Your organization, the C3PAO, or DCMA DIBCAC, and the assessors" /></label>
          </div>
          <div className="row">
            <label className="f">Assessment unique identifier<input name="assessment_uid" maxLength={200} placeholder="From the C3PAO or DIBCAC, if any" /></label>
            <label className="f">System security plan<input name="ssp_ref" maxLength={500} placeholder="Name, date and version" defaultValue={r2Plan ? sspRef(r2Plan) : ""} /></label>
          </div>
          <button className="pri">Start assessment</button>
        </form>
      )}
    </>
  );
}
