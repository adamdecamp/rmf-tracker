import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAssessor } from "@/lib/auth";
import { fwView, fwLocked } from "@/lib/frameworks";
import { RESULTS } from "@/lib/frameworks-core";
import { assignedAssessment, evidenceList } from "@/lib/c3pao";
import { getSystem } from "@/lib/systems";
import { c3paoQuickAction, c3paoCapAction, c3paoImportAction } from "@/app/actions";
import { FwImportForm } from "@/components/FwImportForm";
import { capView } from "@/lib/cap";
import { CapTimeline } from "@/components/CapTimeline";
import { Back, Chip, Flash, Hidden, Kpi, KeyedSelect, fmtDate } from "@/components/ui";

const TONE: Record<string, string> = { MET: "ok", "NOT MET": "bad", "N/A": "" };

export async function generateMetadata({ params }: { params: Promise<{ aid: string }> }) {
  const u = await requireAssessor();
  return { title: assignedAssessment(u, Number((await params).aid))?.name ?? "Assessment" };
}

/** An external assessor's view of one assessment: its details and scope, the linked evidence, and the results to record. */
export default async function AssessorAssessment({ params, searchParams }: { params: Promise<{ aid: string }>; searchParams: Promise<Record<string, string>> }) {
  const u = await requireAssessor();
  const a = assignedAssessment(u, Number((await params).aid));
  if (!a) notFound();
  const sys = getSystem(a.system_id)!;
  const sp = await searchParams;
  const v = fwView(a);
  const { t, score: s, outcome: o } = v;
  const here = `/c3pao/${a.id}`;
  const fam = v.reqs.some((r) => r.family === sp.family) ? sp.family : "";
  const rf = ["MET", "NOT MET", "N/A", "none", "carried"].includes(sp.result ?? "") ? sp.result : "";
  const back = `${here}${fam || rf ? `?${new URLSearchParams({ ...(fam ? { family: fam } : {}), ...(rf ? { result: rf } : {}) })}` : ""}`;
  const fams = [...new Map(v.reqs.map((r) => [r.family, r.familyTitle])).entries()];
  const objCount = (id: string) => Object.keys(JSON.parse(v.res.get(id)?.objectives ?? "{}")).length;
  const rows = v.reqs.filter((r) => (!fam || r.family === fam) && (!rf || (rf === "none" ? !v.res.get(r.id)?.result : rf === "carried" ? !!v.res.get(r.id)?.carried : v.res.get(r.id)?.result === rf)))
    .map((r) => ({ r, res: v.res.get(r.id), lock: fwLocked(a, v.res.get(r.id)), byObj: objCount(r.id) > 0 }));
  const quick = rows.some((x) => !x.lock && !x.byObj);
  const carried = [...v.res.values()].filter((x) => x.carried).length;
  const evidence = evidenceList(a);
  const resultsKey = `${a.status}|${a.outcome}|${v.res.size}|${[...v.res.values()].reduce((m, r) => ((r.updated_at ?? "") > m ? r.updated_at ?? "" : m), "")}`;
  return (
    <>
      <Flash sp={sp} />
      <div className="card">
        <div className="small"><Link href="/c3pao">Your assessments</Link> ›</div>
        <h1 style={{ margin: "2px 0", fontSize: 22 }}>{a.name}</h1>
        <div className="small mut">{sys.name}{sys.acronym ? ` (${sys.acronym})` : ""} · {t.label} · {t.cite}{a.assessment_uid && ` · ${a.assessment_uid}`}</div>
        <div className="actions" style={{ marginTop: 6 }}><a className="btn sm" href={`/api/c3pao/${a.id}/package`}>Evidence package (ZIP)</a><span className="small mut">Includes an offline workbook (assess/offline-workbook.html) for recording results without a network; import the file it saves below.</span></div>
        <div style={{ marginTop: 6 }}><Chip v={a.status === "Completed" ? (a.outcome === "Conditional" && !a.closeout_on ? "POA&M closeout" : `Completed ${fmtDate(a.assessed_on)}`) : "In progress"} tone={a.status === "Completed" ? "" : "warn"} /></div>
      </div>
      <div className="grid g4">
        {s.max != null && <Kpi l={s.unassessed ? "Score so far" : "Score"} v={s.unassessed === s.total ? "—" : `${s.score} of ${s.max}`} h={t.level ? `Conditional status needs ${o.needed ?? Math.ceil(s.max * 0.8 - 1e-9)}` : undefined} />}
        <Kpi l="MET" v={s.met} h={s.na ? `plus ${s.na} N/A` : undefined} />
        <Kpi l="NOT MET" v={s.notMet} />
        <Kpi l="Not assessed" v={s.unassessed} h={`of ${s.total} requirements`} />
      </div>
      <div className="card">
        <h2>Result so far: {o.label}</h2>
        {o.why.length > 0 && <ul style={{ margin: "4px 0", paddingLeft: 18 }}>{o.why.map((w, i) => <li key={i}>{w}</li>)}</ul>}
        {a.status === "Completed" && a.outcome === "Conditional" && !a.closeout_on && <p className="small">POA&amp;M closeout assessment: only the requirements that were NOT MET can change. Record each remediated one as MET.</p>}
      </div>
      <div className="grid g2">
        <div className="card">
          <h2>Scope and plan</h2>
          <table className="small"><tbody>
            <tr><th scope="row" style={{ width: 180 }}>CMMC Assessment Scope</th><td style={{ whiteSpace: "pre-wrap" }}>{a.scope || <span className="mut">Not recorded</span>}</td></tr>
            <tr><th scope="row">CAGE codes</th><td>{a.cage_codes || <span className="mut">Not recorded</span>}</td></tr>
            <tr><th scope="row">System security plan</th><td>{a.ssp_ref || <span className="mut">Not recorded</span>}</td></tr>
            <tr><th scope="row">Assessor of record</th><td>{a.assessor || <span className="mut">Not recorded</span>}</td></tr>
          </tbody></table>
          <p className="small mut">Each requirement&apos;s page shows what the system security plan says about it.</p>
        </div>
        <div className="card">
          <h2>Evidence ({evidence.length})</h2>
          {evidence.length ? (
            <div style={{ maxHeight: 260, overflow: "auto" }}><table className="small">
              <thead><tr><th scope="col">Artifact</th><th scope="col">SHA-256</th></tr></thead>
              <tbody>{evidence.map((x) => <tr key={x.id}><td><a href={`/api/c3pao/${a.id}/artifacts/${x.id}`}>{x.title}</a><div className="mut">{x.filename} · {x.category}</div></td><td className="mono" title={x.sha256}>{x.sha256.slice(0, 16)}…</td></tr>)}</tbody>
            </table></div>
          ) : <p className="small mut">The organization hasn&apos;t linked evidence to any requirement yet.</p>}
        </div>
      </div>
      <CapTimeline phases={capView(a)} aid={a.id} back={back} action={c3paoCapAction} />
      {a.status !== "Completed" && <FwImportForm aid={a.id} back={back} action={c3paoImportAction} example={{ id: v.reqs[0]?.id ?? "", nist: v.reqs[0]?.nist[0], objective: v.reqs.find((r) => r.objectives.length)?.objectives[0]?.id }} />}
      {carried > 0 && <div className="card" style={{ borderColor: "var(--warn)" }}><p style={{ margin: 0 }}><b>{carried}</b> result{carried === 1 ? " was" : "s were"} carried forward from an earlier assessment and {carried === 1 ? "is" : "are"} not yet confirmed. Re-verify each one and confirm it or change it. <Link href={`${here}?result=carried`}>Show them</Link>.</p></div>}
      <div className="card tight">
        <h2>Requirements</h2>
        <form method="get" className="row" style={{ padding: "0 12px" }}>
          <label className="f">Family<KeyedSelect name="family" defaultValue={fam}><option value="">All</option>{fams.map(([f, ti]) => <option key={f} value={f}>{ti}</option>)}</KeyedSelect></label>
          <label className="f">Result<KeyedSelect name="result" defaultValue={rf}><option value="">Any</option>{RESULTS.map((x) => <option key={x}>{x}</option>)}<option value="none">Not assessed</option>{carried > 0 && <option value="carried">Carried forward, not confirmed</option>}</KeyedSelect></label>
          <button className="auto" style={{ marginBottom: 10 }}>Show</button>
        </form>
        <form action={c3paoQuickAction} key={resultsKey}>
          <Back to={back} /><Hidden name="aid" value={a.id} />
          {quick && <div className="actions" style={{ padding: "0 12px 8px" }}><button className="pri" name="op" value="save">Save results</button>{rows.some((x) => x.res?.carried) && <button name="op" value="confirm">Save and confirm the {rows.filter((x) => x.res?.carried).length} carried-forward result(s) shown</button>}<span className="small mut">Requirement-level results. Open a requirement for its objectives, notes and evidence.</span></div>}
          <table>
            <thead><tr><th scope="col">Requirement</th><th scope="col">Text</th><th scope="col">Evidence</th><th scope="col">Result</th></tr></thead>
            <tbody>{rows.map(({ r, res, lock, byObj }) => (
              <tr key={r.id}>
                <td className="nowrap"><Link className="mono" href={`${here}/${encodeURIComponent(r.id)}`}>{r.id}</Link></td>
                <td className="small">{r.title && <b>{r.title}. </b>}{r.text.length > 180 ? `${r.text.slice(0, 180)}…` : r.text}</td>
                <td className="small">{(JSON.parse(res?.artifact_ids ?? "[]") as number[]).length || ""}</td>
                <td className="nowrap">
                  {lock || byObj ? (
                    <><Chip v={res?.result ?? "Not assessed"} tone={TONE[res?.result ?? ""] ?? "warn"} />{byObj && <div className="small mut">from {objCount(r.id)} of {r.objectives.length} objectives</div>}{res?.carried && !lock ? <><Hidden name="cf" value={r.id} /><div><Chip v="Carried forward" tone="warn" /></div></> : null}</>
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
              </tr>
            ))}</tbody>
          </table>
          {!rows.length && <div className="empty">No requirement matches.</div>}
        </form>
      </div>
    </>
  );
}
