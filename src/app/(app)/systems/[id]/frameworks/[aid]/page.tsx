import Link from "next/link";
import { notFound } from "next/navigation";
import { loadSystem } from "@/lib/page";
import { currentUser, canView } from "@/lib/auth";
import { fwAssessment, fwView, fwLocked, completablePoams, fwDefaults, resultsOwned, OCCASIONS } from "@/lib/frameworks";
import { fwAssessors, takesAssessor } from "@/lib/c3pao";
import { capView } from "@/lib/cap";
import { CapTimeline } from "@/components/CapTimeline";
import { RESULTS } from "@/lib/frameworks-core";
import { fwImportAction, fwQuickAction, fwCompleteAction, fwStatusDateAction, fwCloseoutAction, fwAffirmAction, fwReopenAction, fwDeleteAction, fwPoamAction, fwMetaAction, fwAssessorAction, fwCapAction } from "@/app/actions";
import { EDITOR_ROLES } from "@/lib/rmf";
import { Back, Chip, Flash, Hidden, Kpi, fmtDate, KeyedSelect } from "@/components/ui";

// The title names the assessment only for someone who may see it, on its own system's path (the page itself 404s otherwise).
export async function generateMetadata({ params }: { params: Promise<{ id: string; aid: string }> }) {
  const p = await params, u = await currentUser(), a = fwAssessment(Number(p.aid));
  return { title: u && a && a.system_id === Number(p.id) && canView(u, a.system_id) ? a.name : "Assessment" };
}

const TONE: Record<string, string> = { MET: "ok", "NOT MET": "bad", "N/A": "" };

export default async function FwAssessmentPage({ params, searchParams }: { params: Promise<{ id: string; aid: string }>; searchParams: Promise<Record<string, string>> }) {
  const { aid } = await params;
  const { sys, can } = await loadSystem(params);
  const a = fwAssessment(Number(aid));
  if (!a || a.system_id !== sys.id) notFound();
  const sp = await searchParams;
  const v = fwView(a);
  const { t, score: s, outcome: o, life } = v;
  const here = `/systems/${sys.id}/frameworks/${a.id}`;
  const fam = v.reqs.some((r) => r.family === sp.family) ? sp.family : "";
  const rf = ["MET", "NOT MET", "N/A", "none", "carried"].includes(sp.result ?? "") ? sp.result : "";
  const back = `${here}${fam || rf ? `?${new URLSearchParams({ ...(fam ? { family: fam } : {}), ...(rf ? { result: rf } : {}) })}` : ""}`;
  const edit = can([...EDITOR_ROLES, "SCA"]), manage = can(["ISSM", "SO"]), editor = can(EDITOR_ROLES);
  const fams = [...new Map(v.reqs.map((r) => [r.family, r.familyTitle])).entries()];
  const shown = v.reqs.filter((r) => (!fam || r.family === fam) && (!rf || (rf === "none" ? !v.res.get(r.id)?.result : rf === "carried" ? !!v.res.get(r.id)?.carried : v.res.get(r.id)?.result === rf)));
  const carried = [...v.res.values()].filter((x) => x.carried).length;
  const from = a.carried_from ? fwAssessment(a.carried_from) : undefined;
  const objCount = (id: string) => Object.keys(JSON.parse(v.res.get(id)?.objectives ?? "{}")).length;
  const rows = shown.map((r) => ({ r, res: v.res.get(r.id), lock: fwLocked(a, v.res.get(r.id)), byObj: objCount(r.id) > 0 }));
  // With an external assessor assigned the results are theirs: staff see them, and link evidence on each requirement.
  const owned = resultsOwned(a.id);
  const assessors = takesAssessor(a) ? fwAssessors(a.id) : [];
  const quick = edit && !owned && rows.some((x) => !x.lock && !x.byObj);
  const today = new Date().toISOString().slice(0, 10);
  const ded = new Map(s.deductions.map((d) => [d.id, d.points]));
  const notMet = v.reqs.filter((r) => v.res.get(r.id)?.result === "NOT MET");
  const csvBase = `/api/systems/${sys.id}/frameworks/${a.id}`;
  const completable = completablePoams(a.id);
  // A completed assessment shows the status it recorded; during a POA&M closeout the live results show progress toward Final.
  const recorded = a.outcome === "Final" || a.outcome === "Conditional" ? `${a.outcome} ${t.status}` : a.outcome === "None" ? "No CMMC status" : o.label;
  const closing = a.status === "Completed" && a.outcome === "Conditional" && !a.closeout_on;
  // Forms remount when what they default to changes (an uncontrolled field keeps its old value otherwise).
  const formKey = `${a.status}|${a.outcome}|${a.closeout_on}|${v.affirmations.length}|${a.status_date}`;
  // A select keeps what it showed when its default changes after a server action (an import, say), so the results form
  // remounts whenever any stored result changes; otherwise saving it could put stale values back.
  const resultsKey = `${formKey}|${v.res.size}|${[...v.res.values()].reduce((m, r) => ((r.updated_at ?? "") > m ? r.updated_at ?? "" : m), "")}`;
  return (
    <>
      <Flash sp={sp} />
      <div className="card">
        <div className="actions" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <div className="small"><Link href={`/systems/${sys.id}/frameworks`}>Frameworks</Link> ›</div>
            <h2 style={{ margin: "2px 0" }}>{a.name}</h2>
            <div className="small mut">{t.label} · {t.cite}{a.assessor && ` · ${a.assessor}`}{a.assessment_uid && ` · ${a.assessment_uid}`}</div>
          </div>
          <div className="actions">
            <Chip v={a.status === "Completed" ? life.state : "In progress"} tone={a.status === "Completed" ? life.tone : "warn"} />
            <Link className="btn sm" href={`${here}/report`}>Printable report</Link>
            <a className="btn sm" href={`${csvBase}/results.csv`}>Results CSV</a>
            {v.reqs.some((r) => r.objectives.length) && <a className="btn sm" href={`${csvBase}/objectives.csv`}>Objectives CSV</a>}
            <a className="btn sm" href={`${csvBase}/artifacts.csv`}>Artifact hashes CSV</a>
            {takesAssessor(a) && <a className="btn sm" href={`${csvBase}/package`} title="One ZIP for the C3PAO: the plan, the scope, the results with the artifact hash list, the assessment process, and every linked evidence artifact">C3PAO evidence package</a>}
          </div>
        </div>
      </div>
      {from && (
        <div className="card" style={{ borderColor: carried ? "var(--warn)" : undefined }}>
          <p style={{ margin: 0 }}>Started from <Link href={`/systems/${sys.id}/frameworks/${from.id}`}>&ldquo;{from.name}&rdquo;</Link>{from.assessed_on && ` (${from.assessed_on})`}.{" "}
            {carried ? <><b>{carried}</b> carried-forward result{carried === 1 ? " is" : "s are"} not yet confirmed. Re-verify each one and confirm it or change it; the assessment can&apos;t be completed until all are. <Link href={`${here}?result=carried`}>Show them</Link>.</> : "Every carried-forward result has been confirmed or changed."}</p>
        </div>
      )}
      <div className="grid g4">
        {s.max != null && <Kpi l={s.unassessed ? "Score so far" : "Score"} v={s.unassessed === s.total ? "—" : `${s.score} of ${s.max}`}
          h={`${s.unassessed ? `${s.unassessed} not yet assessed. ` : ""}${t.level ? `Conditional status needs ${o.needed ?? Math.ceil(s.max * 0.8 - 1e-9)}` : "With the 32 CFR 170.24 values"}`} />}
        <Kpi l="MET" v={s.met} h={s.na ? `plus ${s.na} N/A` : undefined} />
        <Kpi l="NOT MET" v={s.notMet} h={s.notMet ? `${v.notMetNoPoam.length} without a POA&M item` : undefined} />
        <Kpi l="Not assessed" v={s.unassessed} h={`of ${s.total} requirements`} />
      </div>
      <div className="card">
        <h2>{a.status === "Completed" ? `Result: ${recorded}` : `Result so far: ${o.label}`}</h2>
        {closing && o.kind === "Final" && <p style={{ margin: "4px 0", color: "var(--ok)" }}>Every requirement that was NOT MET is now MET or N/A. Record the POA&amp;M closeout below to reach Final status.</p>}
        {closing && o.kind !== "Final" && <p style={{ margin: "4px 0" }}>POA&amp;M closeout in progress: {s.notMet} requirement{s.notMet === 1 ? " is" : "s are"} still NOT MET.</p>}
        {o.why.length > 0 && !closing && <ul style={{ margin: "4px 0", paddingLeft: 18 }}>{o.why.map((w, i) => <li key={i}>{w}</li>)}</ul>}
        {v.prereq?.ok && <p className="small mut" style={{ margin: "4px 0" }}>{v.prereq.note}</p>}
        {o.ineligible.length > 0 && (
          <details open={o.ineligible.length <= 6}><summary>NOT MET requirements that keep this from Conditional status ({o.ineligible.length})</summary>
            <ul className="small" style={{ margin: "4px 0", paddingLeft: 18 }}>{o.ineligible.map((x) => <li key={x.id}><Link href={`${here}/${encodeURIComponent(x.id)}`} className="mono">{x.id}</Link> {x.why}</li>)}</ul>
          </details>
        )}
        {s.deductions.length > 0 && (
          <details><summary className="small">Points deducted ({s.deductions.reduce((k, d) => k + d.points, 0)})</summary>
            <p className="small" style={{ margin: "4px 0" }}>{s.deductions.map((d, i) => <span key={d.id}>{i > 0 && ", "}<span className="mono">{d.id}</span> {d.points}{d.partial ? " (partially effective)" : ""}</span>)}</p>
          </details>
        )}
        {a.status === "Completed" && a.score != null && a.score !== s.score && <p className="small mut">Score recorded at completion: {a.score}.</p>}
      </div>

      {a.status === "Completed" && t.level && (
        <div className="card">
          <h2>Status and dates</h2>
          <table>
            <tbody>
              <tr><th scope="row" style={{ width: 220 }}>Assessed on</th><td>{fmtDate(a.assessed_on)}</td></tr>
              <tr><th scope="row">CMMC Status Date</th><td>{fmtDate(a.status_date)}</td></tr>
              {(a.outcome === "Conditional" || a.closeout_on) && <tr><th scope="row">POA&amp;M closeout</th><td>{a.closeout_on ? `Closed out ${a.closeout_on}` : `Due by ${fmtDate(life.closeoutDue)}`}</td></tr>}
              {life.validUntil && <tr><th scope="row">Valid until</th><td>{life.validUntil}</td></tr>}
              {(a.outcome === "Final" || a.outcome === "Conditional") && <tr><th scope="row">Next affirmation</th><td>{life.affirmDue ? <Chip v={life.affirmDue <= today ? `Due ${life.affirmDue}` : life.affirmDue} tone={life.affirmDue <= today ? "bad" : ""} /> : "Recorded"}</td></tr>}
            </tbody>
          </table>
          {life.notes.map((n, i) => <p key={i} className="small" style={{ color: "var(--warn)", margin: "6px 0 0" }}>{n}</p>)}
          {edit && !a.status_date && !a.closeout_on && (a.outcome === "Final" || a.outcome === "Conditional") && (
            <form action={fwStatusDateAction} className="row" style={{ marginTop: 10 }}>
              <Back to={back} /><Hidden name="aid" value={a.id} />
              <label className="f">CMMC Status Date (submitted to SPRS or eMASS)<input type="date" name="status_date" required max={today} min={a.assessed_on ?? undefined} /></label>
              <button className="auto" style={{ marginBottom: 10 }}>Record status date</button>
            </form>
          )}
          {edit && a.outcome === "Conditional" && !a.closeout_on && a.status_date && life.state === "Conditional" && (
            <form action={fwCloseoutAction} className="row" style={{ marginTop: 10 }}>
              <Back to={back} /><Hidden name="aid" value={a.id} />
              <p className="small" style={{ flexBasis: "100%", margin: 0 }}>POA&amp;M closeout (32 CFR 170.21(b)): as each NOT MET requirement is remediated and reassessed, record it as MET below. Only those requirements can change now. When none is NOT MET, record the closeout to reach Final status.</p>
              <label className="f">Closeout assessment date<input type="date" name="closeout_on" required max={today} min={a.status_date} /></label>
              <button className="auto" style={{ marginBottom: 10 }} disabled={s.notMet > 0}>Record POA&amp;M closeout</button>
              {s.notMet > 0 && <span className="small mut" style={{ marginBottom: 14 }}>{s.notMet} still NOT MET.</span>}
            </form>
          )}
          {(a.outcome === "Final" || a.outcome === "Conditional") && (
            <>
              <h3 style={{ marginTop: 14 }}>Affirmations (32 CFR 170.22)</h3>
              {v.affirmations.length ? (
                <table>
                  <thead><tr><th scope="col">Date</th><th scope="col">For</th><th scope="col">Affirming Official</th><th scope="col">Recorded</th></tr></thead>
                  <tbody>{v.affirmations.map((x) => <tr key={x.id}><td className="nowrap">{x.affirmed_on}</td><td>{x.occasion}</td><td>{x.official}, {x.official_title}<div className="small mut">{x.contact}</div></td><td className="small">{x.recorded_by ?? ""} {x.recorded_at.slice(0, 10)}</td></tr>)}</tbody>
                </table>
              ) : <p className="small mut">None recorded. The Affirming Official enters each affirmation in SPRS; record it here to track the annual cycle.</p>}
              {manage && (
                <form action={fwAffirmAction} style={{ marginTop: 8 }} key={formKey}>
                  <Back to={back} /><Hidden name="aid" value={a.id} />
                  <div className="row">
                    <label className="f">Affirmed on<input type="date" name="affirmed_on" required max={today} min={a.status_date ?? undefined} /></label>
                    <label className="f">For<KeyedSelect name="occasion" required defaultValue={a.closeout_on && !v.affirmations.some((x) => x.occasion === "POA&M closeout") ? "POA&M closeout" : !v.affirmations.length ? (a.outcome === "Conditional" ? "Conditional status" : "Final status") : "Annual"}>{OCCASIONS.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
                  </div>
                  <div className="row">
                    <label className="f">Affirming Official<input name="official" required maxLength={200} defaultValue={v.affirmations[0]?.official ?? fwDefaults().official} /></label>
                    <label className="f">Title<input name="official_title" required maxLength={200} defaultValue={v.affirmations[0]?.official_title ?? fwDefaults().official_title} /></label>
                    <label className="f">Contact information<input name="contact" required maxLength={300} defaultValue={v.affirmations[0]?.contact ?? fwDefaults().contact} /></label>
                  </div>
                  <button>Record affirmation</button>
                </form>
              )}
            </>
          )}
        </div>
      )}

      {completable.length > 0 && (
        <div className="card">
          <h2>POA&amp;M items for requirements now met</h2>
          <p style={{ marginTop: 0 }}>{completable.length} linked POA&amp;M item{completable.length === 1 ? " is" : "s are"} still open although the requirement is now MET or N/A: {completable.map((x) => <span key={x.pid}><Link href={`/systems/${sys.id}/poam/${x.pid}`}>#{x.pid}</Link> ({x.req_id}) </span>)}</p>
          {editor && (
            <form action={fwPoamAction}>
              <Back to={back} /><Hidden name="aid" value={a.id} /><Hidden name="op" value="complete" />
              <button>Complete {completable.length === 1 ? "it" : "them"}</button>
              <span className="small mut"> Items whose severity needs validation become closure requests for the ISSM or SCA.</span>
            </form>
          )}
        </div>
      )}
      {notMet.length > 0 && (
        <div className="card">
          <h2>POA&amp;M</h2>
          <p style={{ marginTop: 0 }}>{t.level === 1
            ? "Level 1 permits no POA&M toward a CMMC status (32 CFR 170.21(a)(1)): remediate and reassess. A POA&M item can still track the remediation."
            : <>Each NOT MET requirement needs a POA&amp;M{t.level ? " (32 CFR 170.24(c)(2)(i)(B)(6))" : ""}. A POA&amp;M is not a substitute for a requirement: it stays NOT MET until remediated and reassessed.</>}</p>
          <ul className="small" style={{ margin: "4px 0", paddingLeft: 18 }}>{notMet.map((r) => { const x = v.res.get(r.id)!; return (
            <li key={r.id}><Link className="mono" href={`${here}/${encodeURIComponent(r.id)}`}>{r.id}</Link> {r.title || r.text.slice(0, 90)}{" "}
              {x.poam_id ? <Link href={`/systems/${sys.id}/poam/${x.poam_id}`}>POA&amp;M #{x.poam_id}</Link> : <span style={{ color: "var(--bad)" }}>no POA&amp;M item</span>}{x.poam_status && <> <Chip v={x.poam_status} /></>}</li>
          ); })}</ul>
          {editor && v.notMetNoPoam.length > 0 && (
            <form action={fwPoamAction} style={{ marginTop: 8 }}>
              <Back to={back} /><Hidden name="aid" value={a.id} />
              <button>Raise POA&amp;M items for {v.notMetNoPoam.length} NOT MET requirement{v.notMetNoPoam.length === 1 ? "" : "s"}</button>
              <span className="small mut"> Severity follows the requirement&apos;s value; completion is scheduled within the 180-day closeout window.</span>
            </form>
          )}
        </div>
      )}

      {takesAssessor(a) && <CapTimeline phases={capView(a)} aid={a.id} back={back} action={edit ? fwCapAction : undefined} />}
      {takesAssessor(a) && (manage || assessors.length > 0) && (
        <div className="card">
          <h2>External assessors</h2>
          <p className="small mut" style={{ marginTop: 0 }}>The {v.t.who === "DIBCAC" ? "DCMA DIBCAC" : "C3PAO"}&apos;s assessors sign in with accounts of their own and see only this assessment: its scope, the system security plan&apos;s entries, the linked evidence, and its requirements. While one is assigned, the results, objectives and notes are theirs to record; staff keep the details and link the evidence.</p>
          {owned && <p className="small" style={{ color: "var(--warn)" }}>An assessor is assigned, so results here are read-only for staff.</p>}
          {assessors.length > 0 && (
            <table className="small">
              <thead><tr><th scope="col">Assessor</th><th scope="col">Organization</th><th scope="col">Access</th><th scope="col">Last sign-in</th>{manage && <th scope="col"><span className="sr-only">Remove</span></th>}</tr></thead>
              <tbody>{assessors.map((x) => (
                <tr key={x.user_id}>
                  <td>{x.display_name} <span className="mut">({x.username})</span>{x.email && <div className="mut">{x.email}</div>}</td>
                  <td>{x.external_org}</td>
                  <td>{x.removed_at ? <Chip v={`Removed ${x.removed_at.slice(0, 10)}`} /> : !x.active ? <Chip v="Account disabled" tone="bad" /> : x.until && x.until < today ? <Chip v={`Ended ${x.until}`} /> : <Chip v={x.until ? `Until ${x.until}` : "Current"} tone="ok" />}<div className="mut">Added {x.added_at.slice(0, 10)}{x.added_by ? ` by ${x.added_by}` : ""}</div></td>
                  <td>{x.last_login_at ? x.last_login_at.slice(0, 16).replace("T", " ") : "Never"}</td>
                  {manage && <td>{!x.removed_at && (
                    <form action={fwAssessorAction}><Back to={back} /><Hidden name="aid" value={a.id} /><Hidden name="op" value="remove" /><Hidden name="user_id" value={x.user_id} /><button className="sm">Remove</button></form>
                  )}</td>}
                </tr>
              ))}</tbody>
            </table>
          )}
          {manage && (a.status !== "Completed" || (a.outcome === "Conditional" && !a.closeout_on)) && (
            <details style={{ marginTop: 8 }}>
              <summary className="small">Assign an assessor</summary>
              <form action={fwAssessorAction} style={{ marginTop: 8 }}>
                <Back to={back} /><Hidden name="aid" value={a.id} />
                <p className="small mut" style={{ marginTop: 0 }}>An assessor who already has an account here needs only the username. A new username creates their account with the password you set; it holds no role on any system and can&apos;t be made an administrator.</p>
                <div className="row">
                  <label className="f">Username<input name="username" required maxLength={64} autoComplete="off" /></label>
                  <label className="f">Name<input name="display_name" maxLength={200} /></label>
                  <label className="f">Email<input name="email" type="email" maxLength={200} /></label>
                </div>
                <div className="row">
                  <label className="f">Organization (new account)<input name="external_org" maxLength={200} placeholder={v.t.who === "DIBCAC" ? "DCMA DIBCAC" : "The C3PAO"} /></label>
                  <label className="f">Initial password (new account)<input name="password" type="password" autoComplete="new-password" /></label>
                  <label className="f">Last day of access (optional)<input name="until" type="date" min={today} /></label>
                </div>
                <button>Assign assessor</button>
              </form>
            </details>
          )}
        </div>
      )}

      <div className="card tight">
        <h2>Requirements</h2>
        <form method="get" className="row" style={{ padding: "0 12px" }}>
          <label className="f">Family<KeyedSelect name="family" defaultValue={fam}><option value="">All</option>{fams.map(([f, ti]) => <option key={f} value={f}>{ti}</option>)}</KeyedSelect></label>
          <label className="f">Result<KeyedSelect name="result" defaultValue={rf}><option value="">Any</option>{RESULTS.map((x) => <option key={x}>{x}</option>)}<option value="none">Not assessed</option>{carried > 0 && <option value="carried">Carried forward, not confirmed</option>}</KeyedSelect></label>
          <button className="auto" style={{ marginBottom: 10 }}>Show</button>
        </form>
        <form action={fwQuickAction} key={resultsKey}>
          <Back to={back} /><Hidden name="aid" value={a.id} />
          {quick && <div className="actions" style={{ padding: "0 12px 8px" }}><button className="pri" name="op" value="save">Save results</button>{rows.some((x) => x.res?.carried) && <button name="op" value="confirm">Save and confirm the {rows.filter((x) => x.res?.carried).length} carried-forward result(s) shown</button>}<span className="small mut">Requirement-level results. Open a requirement to record its objectives, notes and evidence.</span></div>}
          <table>
            <thead><tr><th scope="col">Requirement</th><th scope="col">Text</th>{s.max != null && <th scope="col">Value</th>}<th scope="col">Result</th><th scope="col">POA&amp;M</th></tr></thead>
            <tbody>{rows.map(({ r, res, lock, byObj }) => (
              <tr key={r.id}>
                <td className="nowrap"><Link className="mono" href={`${here}/${encodeURIComponent(r.id)}`}>{r.id}</Link>{r.excluded && t.level && t.level > 1 && <div><Chip v="No POA&M" tone="bad" /></div>}</td>
                <td className="small">{r.title && <b>{r.title}. </b>}{r.text.length > 180 ? `${r.text.slice(0, 180)}…` : r.text}{res?.note && <div className="mut">Note: {res.note.slice(0, 120)}{res.note.length > 120 ? "…" : ""}</div>}</td>
                {s.max != null && <td className="small nowrap">{r.ssp ? "SSP" : r.partial ? "3 or 5" : r.points}{res?.result === "NOT MET" && ded.has(r.id) && <div style={{ color: "var(--bad)" }}>−{ded.get(r.id)}</div>}</td>}
                <td className="nowrap">
                  {!edit || owned || lock || byObj ? (
                    <><Chip v={res?.result ?? "Not assessed"} tone={TONE[res?.result ?? ""] ?? "warn"} />{byObj && <div className="small mut">from {objCount(r.id)} of {r.objectives.length} objectives</div>}{res?.partial ? <div className="small mut">partially effective</div> : null}{res?.carried && !lock ? <><Hidden name="cf" value={r.id} /><div><Chip v="Carried forward" tone="warn" /></div></> : null}</>
                  ) : (
                    <>
                      <input type="hidden" name="q" value={r.id} />{res?.carried ? <><Hidden name="cf" value={r.id} /><Chip v="Carried forward" tone="warn" /> </> : null}
                      <KeyedSelect name={`r:${r.id}`} defaultValue={res?.result ?? ""} aria-label={`Result for ${r.id}`}>
                        {a.status !== "Completed" && <option value="">Not assessed</option>}{RESULTS.filter((x) => a.status !== "Completed" || x !== "NOT MET" || res?.result === "NOT MET" || res?.closed_out).map((x) => <option key={x}>{x}</option>)}
                      </KeyedSelect>
                      {r.partial && <label className="chk small" style={{ marginTop: 4 }}><input type="checkbox" name={`p:${r.id}`} defaultChecked={!!res?.partial} /> {r.id.startsWith("IA.") || r.nist[0] === "3.5.3" ? "MFA for remote and privileged users only" : "Encryption not FIPS-validated"} (3)</label>}
                    </>
                  )}
                </td>
                <td className="small nowrap">{res?.poam_id ? <Link href={`/systems/${sys.id}/poam/${res.poam_id}`}>#{res.poam_id}</Link> : res?.result === "NOT MET" ? <span style={{ color: "var(--bad)" }}>None</span> : ""}</td>
              </tr>
            ))}</tbody>
          </table>
          {!rows.length && <div className="empty">No requirement matches.</div>}
          {quick && rows.length > 12 && <div className="actions" style={{ padding: "8px 12px 0" }}><button className="pri">Save results</button></div>}
        </form>
      </div>

      {edit && !owned && a.status !== "Completed" && (
        <details className="card">
          <summary>Import results from a spreadsheet</summary>
          <form action={fwImportAction} style={{ marginTop: 8 }}>
            <Back to={back} /><Hidden name="aid" value={a.id} />
            <p className="small mut" style={{ marginTop: 0 }}>A .csv, .tsv or .xlsx with a <b>Requirement</b> column ({v.reqs[0]?.id}{v.reqs[0]?.nist[0] && v.reqs[0].nist[0] !== v.reqs[0].id ? ` or ${v.reqs[0].nist[0]}` : ""}) and a <b>Result</b> column (MET, NOT MET or N/A), and optionally <b>Notes</b> and <b>Partially effective</b> (Yes). This assessment&apos;s Results CSV is in that form, so it can be filled in offline and imported back. Blank results change nothing; results decided by recorded objectives are left alone.</p>
            <div className="row">
              <label className="f">File<input type="file" name="file" required accept=".csv,.tsv,.txt,.xlsx" /></label>
              <label className="chk" style={{ alignSelf: "flex-end", marginBottom: 12 }}><input type="checkbox" name="check" defaultChecked /> Check only</label>
              <button className="auto" style={{ marginBottom: 10 }}>Import</button>
            </div>
          </form>
        </details>
      )}
      {edit && a.status !== "Completed" && (
        <div className="card">
          <h2>Complete the assessment</h2>
          {s.unassessed ? <p className="mut" style={{ margin: 0 }}>{s.unassessed} requirement{s.unassessed === 1 ? " has" : "s have"} no result yet. Every requirement needs MET, NOT MET or N/A before the assessment is completed.</p> : (
            <form action={fwCompleteAction} className="row">
              <Back to={back} /><Hidden name="aid" value={a.id} />
              <p style={{ flexBasis: "100%", margin: "0 0 6px" }}>Completing records the result as it stands: <b>{o.label}</b>{s.max != null ? `, score ${s.score} of ${s.max}` : ""}. Results are then locked{t.level && t.level > 1 ? ", except the NOT MET requirements during a POA&M closeout" : ""}.</p>
              <label className="f">Assessment completed on<input type="date" name="assessed_on" required max={today} defaultValue={today} /></label>
              {t.level && <label className="f">CMMC Status Date (optional; the date the results were submitted to SPRS or eMASS)<input type="date" name="status_date" max={today} /></label>}
              <button className="pri auto" style={{ marginBottom: 10 }}>Complete assessment</button>
            </form>
          )}
        </div>
      )}

      {edit && (
        <details className="card">
          <summary>Assessment details</summary>
          <form action={fwMetaAction} style={{ marginTop: 8 }}>
            <Back to={back} /><Hidden name="aid" value={a.id} />
            <label className="f">Name<input name="name" required maxLength={200} defaultValue={a.name} /></label>
            <label className="f">CMMC Assessment Scope<textarea name="scope" maxLength={4000} defaultValue={a.scope} style={{ minHeight: 50 }} /></label>
            <div className="row">
              <label className="f">CAGE codes<input name="cage_codes" maxLength={500} defaultValue={a.cage_codes} /></label>
              <label className="f">Assessor<input name="assessor" maxLength={1000} defaultValue={a.assessor} /></label>
            </div>
            <div className="row">
              <label className="f">Assessment unique identifier<input name="assessment_uid" maxLength={200} defaultValue={a.assessment_uid} /></label>
              <label className="f">System security plan (name, date, version)<input name="ssp_ref" maxLength={500} defaultValue={a.ssp_ref} /></label>
            </div>
            <button>Save details</button>
          </form>
        </details>
      )}
      {manage && a.status === "Completed" && !a.closeout_on && (
        <details className="card">
          <summary>Reopen to correct results</summary>
          <form action={fwReopenAction} style={{ marginTop: 8 }}>
            <Back to={back} /><Hidden name="aid" value={a.id} />
            <p className="small mut" style={{ marginTop: 0 }}>Reopening clears the recorded result, score and dates; the results themselves are kept. The reason is written to the audit log.</p>
            <label className="f">Reason<textarea name="reason" required maxLength={1000} style={{ minHeight: 50 }} /></label>
            <button>Reopen assessment</button>
          </form>
        </details>
      )}
      {manage && a.status !== "Completed" && (
        <details className="card">
          <summary>Delete this assessment</summary>
          <form action={fwDeleteAction} style={{ marginTop: 8 }}>
            <Back to={back} /><Hidden name="aid" value={a.id} />
            <label className="chk"><input type="checkbox" required /> Delete the assessment and its {s.total - s.unassessed} recorded result{s.total - s.unassessed === 1 ? "" : "s"}. POA&amp;M items raised from it are kept.</label>
            <button className="danger">Delete assessment</button>
          </form>
        </details>
      )}
    </>
  );
}
