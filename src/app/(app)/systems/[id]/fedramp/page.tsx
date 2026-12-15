import { isOneOf } from "@/lib/guards-core";
import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { systemControls } from "@/lib/systems";
import { registration } from "@/lib/registration";
import { fr26, FR26_SOURCE, frParamFill, frResponses, fr26ReleaseCheck } from "@/lib/fedramp26";
import { fillFrParamsAction, frResponseAction } from "@/app/actions";
import { EDITOR_ROLES } from "@/lib/rmf";
import { EVIDENCE_TYPES } from "@/lib/fedramp-sdr-core";
import { all as dbAll } from "@/lib/db";
import { frProfile, frRules, frKsis, ksiCoverage, frResponseMap, frResponseFor, frStanding, FR_STANCES, type FrRule, type FrKind, type FrResponse } from "@/lib/fedramp26-core";
import { bareId } from "@/lib/rev";
import { scnOutstanding } from "@/lib/changes";
import { ocrPicture } from "@/lib/fedramp-ocr";
import { verPicture } from "@/lib/fedramp-ver";
import { Back, Chip, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "FedRAMP 2026" };

const FORCE_TONE: Record<string, string> = { MUST: "bad", "MUST NOT": "bad", SHOULD: "warn", "SHOULD NOT": "warn", MAY: "" };
const AFFECTS = ["Providers", "Agencies", "Assessors", "FedRAMP"] as const;
const STANCE_TONE: Record<string, string> = { Followed: "ok", Demonstrated: "ok", "Not followed": "warn", "Not demonstrated": "warn" };

/** The recorded stance and, for editors, a form to record or change it, as FedRAMP's default artifacts ask. */
type Art = { id: number; title: string; filename: string };
function Response({ sysId, back, kind, id, r, edit, defaults, artifacts, files = [] }: { sysId: number; back: string; kind: FrKind; id: string; r: FrResponse | undefined; edit: boolean; defaults: string[]; artifacts: string[]; files?: Art[] }) {
  const chosen = new Map((r?.evidence ?? []).filter((e) => e.artifact_id).map((e) => [e.artifact_id!, e.type]));
  const other = (r?.evidence ?? []).filter((e) => !e.artifact_id).map((e) => [e.type, e.description ?? "", e.location ?? "", e.date ?? ""].join(" | ")).join("\n");
  const [pos] = FR_STANCES[kind];
  return (
    <>
      {r?.stance ? <Chip v={r.stance} tone={STANCE_TONE[r.stance] ?? ""} /> : <span className="mut">Not recorded</span>}
      {r?.stance && (r.verified_by ? <div className="mut">Verified or accepted by {r.verified_by}{r.verified_on ? `, ${r.verified_on}` : ""}</div> : <div className="mut">Not yet verified</div>)}
      {(edit || r?.explanation) && <details style={{ marginTop: 4 }}><summary className="small">{edit ? (r?.stance ? "Edit" : "Record") : "Explanation"}</summary>
        {edit ? <form action={frResponseAction} style={{ minWidth: 300 }}>
          <Back to={back} /><Hidden name="system_id" value={sysId} /><Hidden name="kind" value={kind} /><Hidden name="item_id" value={id} />
          <label className="f">Stance<KeyedSelect name="stance" defaultValue={r?.stance ?? ""}><option value="">— (clear)</option>{FR_STANCES[kind].map((s) => <option key={s} value={s}>{s}</option>)}</KeyedSelect></label>
          <label className="f">Explanation<textarea name="explanation" rows={4} defaultValue={r?.explanation ?? ""} placeholder={kind === "FRR" ? "How the rule is followed, or the reason and the resulting risk to customers for not following it." : "The measures (and their objectives) that demonstrate the indicator, or the reason and resulting risk to customers for having none."} /></label>
          {kind === "KSI" && <label className="f">Cycle of persistent measures<input name="cycle" defaultValue={r?.cycle ?? ""} placeholder="If applicable" /></label>}
          {kind === "KSI" && <>
            <label className="f">Tests used to validate it (one per line)<textarea name="tests" rows={2} defaultValue={(r?.tests ?? []).join("\n")} /></label>
            {files.length > 0 && <fieldset><legend className="small">Evidence in RAMP (artifacts)</legend>
              {files.map((a) => <div key={a.id} className="row small" style={{ alignItems: "center" }}><label className="chk" style={{ flex: 3 }}><input type="checkbox" name="ev_art" value={a.id} defaultChecked={chosen.has(a.id)} /> #{a.id} {a.title} <span className="mut">{a.filename}</span></label>
                <KeyedSelect name={`ev_type_${a.id}`} defaultValue={chosen.get(a.id) ?? "Report"} aria-label={`Evidence type for artifact ${a.id}`}>{EVIDENCE_TYPES.map((t) => <option key={t}>{t}</option>)}</KeyedSelect></div>)}
            </fieldset>}
            <label className="f">Evidence held elsewhere (one per line: type | description | URL | date)<textarea name="ev_other" rows={2} defaultValue={other} placeholder={`${EVIDENCE_TYPES.join(", ")}`} /></label>
          </>}
          <div className="row">
            <label className="f">Verified or accepted by<input name="verified_by" defaultValue={r?.verified_by ?? ""} placeholder={`Who verified it is ${pos.toLowerCase()}, or a senior official who accepted the reason`} /></label>
            <label className="f">On<input type="date" name="verified_on" defaultValue={r?.verified_on ?? ""} /></label>
          </div>
          <button className="sm pri">Save</button>
          <details className="small" style={{ marginTop: 6 }}><summary>What FedRAMP asks for</summary><ul style={{ paddingLeft: 18 }}>{[...defaults, ...artifacts].map((a, i) => <li key={i}>{a}</li>)}</ul></details>
        </form> : <p className="small" style={{ whiteSpace: "pre-wrap" }}>{r?.explanation}{r?.cycle ? `\nCycle: ${r.cycle}` : ""}</p>}
      </details>}
    </>
  );
}

export default async function FedRAMP2026({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can, edit } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/fedramp`;
  const d = fr26();
  const reg = registration(sys.id);
  const prof = frProfile(reg.fr_type, reg.fr_path, reg.fr_class);
  const who = isOneOf(AFFECTS, sp.affects) ? sp.affects : sp.affects === "all" ? "all" : "Providers";
  const force = ["MUST", "SHOULD", "MAY"].includes(sp.force) ? sp.force : "";
  const all = prof ? frRules(d, prof) : [];
  const resp = frResponseMap(frResponses(sys.id));
  const show = sp.show === "open" ? "open" : "all";
  const open = (kind: FrKind, id: string) => { const r = frResponseFor(resp, kind, id); return !r?.stance || r.stance.startsWith("Not ") || !r.verified_by; };
  const rules = all.filter((r) => (who === "all" || r.affects.includes(who)) && (!force || r.force.startsWith(force)) && (sp.show !== "open" || open("FRR", r.id)));
  const byProc = rules.reduce<Map<string, FrRule[]>>((m, r) => m.set(r.process, [...(m.get(r.process) ?? []), r]), new Map());
  const included = new Set(systemControls(sys.id).filter((r) => r.included).map((r) => r.control_id));
  // KSI mappings use Rev. 5 IDs; a Rev. 4 system's controls carry the revision prefix.
  const ksis = ksiCoverage(frKsis(d, prof?.cls ?? null), new Set([...included].map(bareId)));
  const q = (o: Record<string, string>) => `${back}?${new URLSearchParams({ affects: who, ...(force ? { force } : {}), ...(show === "open" ? { show } : {}), ...o })}`;
  const fill = frParamFill(sys.id);
  const st = prof ? frStanding(all, prof.type === "20x" ? frKsis(d, prof.cls) : null, resp) : null;
  const defs = (d.info.default_artifacts ?? {}) as { FRR?: string[]; KSI?: string[] };
  const canEdit = edit && can(EDITOR_ROLES);
  const notices = scnOutstanding(sys.id);
  const files = canEdit ? dbAll<Art>("SELECT id, title, filename FROM artifacts WHERE system_id = ? AND superseded_at IS NULL ORDER BY uploaded_at DESC LIMIT 60", sys.id) : [];
  const ocr = ocrPicture(sys.id);
  const ver = verPicture(sys.id);
  const count = (f: string) => all.filter((r) => r.affects.includes("Providers") && r.force.startsWith(f)).length;
  return (
    <>
      <Flash sp={sp} />
      <div className="card">
        <h2>FedRAMP Consolidated Rules for 2026</h2>
        <p className="small">Release <a href={FR26_SOURCE.releaseUrl} target="_blank" rel="noreferrer">{d.info.version}</a> (updated {d.info.last_updated}), bundled unchanged from FedRAMP&apos;s rules repository and checked against its schema.{(() => { const rc = fr26ReleaseCheck(); return rc.state === "newer" ? <> <Chip v={`FedRAMP has published ${rc.last!.tag}`} tone="warn" /></> : null; })()} Rules are listed with their force, status and effective dates as published; RAMP doesn&apos;t judge whether they are met.</p>
        {prof ? <p className="small"><b>Certification profile:</b> <Chip v={prof.type} tone="info" /> <Chip v={`${prof.path} path`} tone="info" /> <Chip v={`Class ${prof.cls}`} tone="info" /></p>
          : <div className="note">Record the system&apos;s FedRAMP certification type, path and class in its <Link href={`/systems/${sys.id}/prepare`}>registration profile</Link> to list the rules that apply. The rules don&apos;t map classes to impact levels, so RAMP doesn&apos;t infer one.</div>}
      </div>
      <div className="card row" style={{ alignItems: "center" }}>
        <p className="small" style={{ margin: 0, flex: 1 }}><b>Parameter values.</b> {sys.control_rev === "rev4" ? "FedRAMP 2026 gives values by Rev. 5 parameter IDs, so they don't apply to this Rev. 4 system."
          : <>FedRAMP 2026 gives values for {fill.available} parameter(s){prof ? ` (with Class ${prof.cls}'s own)` : ""}. {fill.total ? `${fill.total} blank parameter(s) in ${fill.controls.length} of this system's selected controls can be filled from them; values already set stay.` : "Every one of them in this system's selected controls already has a value, or the controls aren't selected."}</>}</p>
        {can(EDITOR_ROLES) && fill.total > 0 && <form action={fillFrParamsAction}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button className="auto">Fill {fill.total} blank parameter{fill.total === 1 ? "" : "s"}</button></form>}
      </div>
      {prof && <>
        <div className="grid g4">
          <Kpi l="Rules for providers" v={all.filter((r) => r.affects.includes("Providers")).length} h={`${all.length} for all parties`} />
          <Kpi l="MUST / MUST NOT" v={count("MUST")} />
          <Kpi l="SHOULD / SHOULD NOT" v={count("SHOULD")} />
          <Kpi l="MAY" v={count("MAY")} />
        </div>
        {st && <div className="card">
          <h2>Responses</h2>
          <p className="small">{st.rulesRecorded} of {st.rules} rules for providers have a recorded response{st.unverified ? `; ${st.unverified} not yet verified` : ""}.{prof?.type === "20x" ? ` ${st.ksisRecorded} of ${st.ksis} KSIs have one${st.ksisNotDemonstrated.length ? `; not demonstrated: ${st.ksisNotDemonstrated.join(", ")}` : ""}.` : ""}</p>
          {st.mustUnrecorded.length > 0 && <p className="small"><Chip v={`${st.mustUnrecorded.length} MUST rule(s) with no response`} tone="warn" /></p>}
          {st.mustNotFollowed.length > 0 && <p className="small">MUST rules recorded as not followed: {st.mustNotFollowed.map((m) => `${m.id}${m.accepted ? " (reason accepted)" : " (reason not yet accepted)"}`).join(", ")}.</p>}
          <p className="small mut">Responses are the system team&apos;s account, recorded as FedRAMP&apos;s default artifacts describe: an explanation either way, and who verified it or, for a rule not followed, the senior official who accepted the reason. Independent verification and validation happen outside RAMP.</p>
        </div>}
        <div className="card">
          <h2>Process rules (FRR) <span style={{ float: "right" }} className="actions"><Link className="btn sm" href={`/systems/${sys.id}/reports/cpo`}>Package Overview</Link><Link className="btn sm" href={`/systems/${sys.id}/reports/sdr`}>Security Decision Record</Link><a className="btn sm" href={`/api/systems/${sys.id}/export/fedramp-rules.csv`}>CSV</a></span></h2>
          <div className="actions small" style={{ marginBottom: 8 }}>
            <span>Affects:</span>{[...AFFECTS, "all"].map((a) => <Link key={a} className={`btn sm ${who === a ? "on" : ""}`} href={q({ affects: a })}>{a === "all" ? "Anyone" : a}</Link>)}
            <span style={{ marginLeft: 12 }}>Show:</span>{(["all", "open"] as const).map((v) => <Link key={v} className={`btn sm ${show === v ? "on" : ""}`} href={q({ show: v })}>{v === "all" ? "All" : "Needing a response"}</Link>)}
            <span style={{ marginLeft: 12 }}>Force:</span>{["", "MUST", "SHOULD", "MAY"].map((f) => <Link key={f || "any"} className={`btn sm ${force === f ? "on" : ""}`} href={`${back}?${new URLSearchParams({ affects: who, ...(f ? { force: f } : {}), ...(show === "open" ? { show } : {}) })}`}>{f || "Any"}</Link>)}
          </div>
          {!rules.length && <p className="small mut">No rules match.</p>}
          {[...byProc.entries()].map(([proc, rs]) => {
            const e = rs[0].effective;
            return (
              <details key={proc} style={{ marginBottom: 8 }}>
                <summary><b>{rs[0].processName}</b> <span className="mono small">{proc}</span> <span className="small mut">· {rs.length} rule(s){rs[0].processStatus && rs[0].processStatus !== "stable" ? ` · ${rs[0].processStatus}` : ""}{e ? ` · ${e.is}${e.obtain ? `, obtain by ${e.obtain}` : ""}${e.maintain ? `, maintain from ${e.maintain}` : ""}${e.grace ? `, grace to ${e.grace}${e.graceUntilNextAssessment ? " or the next assessment" : ""}` : ""}` : ""}</span></summary>
                {e?.status && <p className="small mut" style={{ margin: "4px 0" }}>{e.status}</p>}
                <div className="tw"><table className="small">
                  <thead><tr><th scope="col">Rule</th><th scope="col">Force</th><th scope="col">Statement</th><th scope="col">Timeframe</th><th scope="col">Affects</th><th scope="col">Response</th></tr></thead>
                  <tbody>{rs.map((r) => (
                    <tr key={r.path}><th scope="row" className="mono" style={{ whiteSpace: "nowrap", fontWeight: 400 }} title={r.path}>{r.id}<div className="mut" style={{ fontFamily: "inherit" }}>{r.name}</div></th>
                      <td><Chip v={r.force} tone={FORCE_TONE[r.force] ?? ""} /></td><td style={{ maxWidth: 560 }}>{r.statement}{r.controls.length > 0 && <div className="mut">Controls: {r.controls.join(", ")}</div>}</td>
                      <td>{r.timeframe}</td><td>{r.affects.join(", ")}</td>
                      <td style={{ minWidth: 160 }}><Response sysId={sys.id} back={q({})} kind="FRR" id={r.id} r={frResponseFor(resp, "FRR", r.id)} edit={canEdit} defaults={defs.FRR ?? []} artifacts={r.artifacts} /></td></tr>))}</tbody>
                </table></div>
              </details>
            );
          })}
        </div>
      </>}
      {prof && <div className="card">
        <h2>Ongoing Certification Reports</h2>
        <p className="small">{ocr.last ? <>Last sent: {ocr.last.period_from} to {ocr.last.period_to} (sent {ocr.last.sent_at}). Next due by <b>{ocr.due}</b> (CCM-OCR-AVL, every 3 months; CCM-OCR-NRD asks for the date to be published).</> : "None sent yet."} {ocr.overdue && <Chip v="Overdue" tone="bad" />} <Link href={`/systems/${sys.id}/reports/ocr`}>{ocr.list.length ? "Open the reports" : "Start one"}</Link></p>
      </div>}
      {prof && <div className="card">
        <h2>Vulnerabilities (VER)</h2>
        <p className="small">{ver.open} open record(s), {ver.unevaluated} not evaluated{ver.overdue ? `, ${ver.overdue} overdue` : ""}{ver.mustAccept ? `, ${ver.mustAccept} to be categorized as accepted` : ""}; {ver.accepted} accepted; {ver.candidates} finding(s) without a record. {ver.overdue > 0 && <Chip v="Overdue" tone="bad" />} <Link href={`/systems/${sys.id}/fedramp/vulns`}>Open vulnerabilities</Link></p>
      </div>}
      {notices.length > 0 && <div className="card">
        <h2>Significant change notices</h2>
        <table className="small"><thead><tr><th scope="col">Change</th><th scope="col">Notice</th><th scope="col">Due</th><th scope="col">State</th></tr></thead>
          <tbody>{notices.map(({ change, n }) => <tr key={`${change.id}-${n.key}`}><th scope="row" style={{ fontWeight: 400 }}><Link href={`/systems/${sys.id}/monitor?change=${change.id}#change`}>#{change.id} {change.title}</Link></th><td>{n.label} <span className="mono mut">{n.rule}</span></td><td>{n.due ?? "—"}</td><td><Chip v={n.state} tone={n.state === "Overdue" ? "bad" : "warn"} /></td></tr>)}</tbody></table>
      </div>}
      <div className="card">
        <h2>Key Security Indicators (KSI)</h2>
        <p className="small">{prof?.type === "20x" ? "These apply to 20x certifications: FRC-CSX-MAS has providers apply all KSIs within the minimum assessment scope, and SDR-CSX-KSI has the Security Decision Record summarize each applicable one."
          : "KSIs are addressed by 20x certifications (rules FRC-CSX-MAS and SDR-CSX-KSI); for this system they are shown for reference."}{" "}The controls count shows how many of each indicator&apos;s mapped controls are selected on this system. A mapping signals where to look; it doesn&apos;t show the indicator is met.</p>
        <div className="tw"><table className="small">
          <thead><tr><th scope="col">Indicator</th><th scope="col">Statement{prof ? ` (Class ${prof.cls})` : ""}</th><th scope="col" className="num">Mapped controls selected</th><th scope="col">Not selected</th><th scope="col">Response</th></tr></thead>
          <tbody>{ksis.map((k) => (
            <tr key={k.id}><th scope="row" className="mono" style={{ whiteSpace: "nowrap", fontWeight: 400 }} title={k.path}>{k.id}<div className="mut" style={{ fontFamily: "inherit" }}>{k.name}</div></th>
              <td style={{ maxWidth: 520 }}>{k.statement ?? <span className="mut">{prof ? `The release gives no statement for Class ${prof.cls}.` : "Varies by class; record the system's class to see it."}</span>}</td>
              <td className="num">{k.onSystem.length} of {k.controls.length}</td><td className="mono">{k.missing.join(", ")}</td>
              <td style={{ minWidth: 160 }}><Response sysId={sys.id} back={q({})} kind="KSI" id={k.id} r={frResponseFor(resp, "KSI", k.id)} edit={canEdit} defaults={defs.KSI ?? []} artifacts={[]} files={files} /></td></tr>))}</tbody>
        </table></div>
      </div>
    </>
  );
}
