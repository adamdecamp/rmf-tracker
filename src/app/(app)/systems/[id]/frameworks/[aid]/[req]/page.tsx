import Link from "next/link";
import { notFound } from "next/navigation";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { fwAssessment, fwView, fwLocked, sourceControls, resultsOwned } from "@/lib/frameworks";
import { sspEntries } from "@/lib/ssp171";
import { RESULTS, poamProblem } from "@/lib/frameworks-core";
import { fwResultAction } from "@/app/actions";
import { EDITOR_ROLES } from "@/lib/rmf";
import { label53 } from "@/components/FwReq";
import { Back, Chip, Flash, Hidden, KeyedSelect } from "@/components/ui";

import { cryptoPicture } from "@/lib/crypto";
import { sanitizationPicture } from "@/lib/sanitize";
import { maintenancePicture } from "@/lib/maintenance";
import { personnelCounts, personnelControlLine } from "@/lib/personnel";
import { certPicture, certControlLine } from "@/lib/certs";
import { facilityPicture, facilityControlLine } from "@/lib/facility";
export async function generateMetadata({ params }: { params: Promise<{ req: string }> }) {
  return { title: decodeURIComponent((await params).req) };
}

const TONE: Record<string, string> = { MET: "ok", "NOT MET": "bad", "N/A": "" };

export default async function FwRequirement({ params, searchParams }: { params: Promise<{ id: string; aid: string; req: string }>; searchParams: Promise<Record<string, string>> }) {
  const p = await params;
  const { sys, can } = await loadSystem(params);
  const a = fwAssessment(Number(p.aid));
  if (!a || a.system_id !== sys.id) notFound();
  const v = fwView(a);
  const id = decodeURIComponent(p.req);
  const i = v.reqs.findIndex((r) => r.id === id);
  if (i < 0) notFound();
  const r = v.reqs[i], prev = v.reqs[i - 1], next = v.reqs[i + 1];
  const res = v.res.get(r.id);
  const objs = JSON.parse(res?.objectives ?? "{}") as Record<string, string>;
  const chosenArts = new Set(JSON.parse(res?.artifact_ids ?? "[]") as number[]);
  const sp = await searchParams;
  const base = `/systems/${sys.id}/frameworks/${a.id}`;
  const here = `${base}/${encodeURIComponent(r.id)}`;
  const lock = fwLocked(a, res);
  // With an external assessor assigned, staff link evidence; the result, objectives and notes are the assessor's.
  const owned = resultsOwned(a.id);
  const linkEvidence = can([...EDITOR_ROLES, "SCA"]) && !lock;
  const edit = linkEvidence && !owned;
  const closeout = a.status === "Completed";
  const arts = all<{ id: number; title: string; filename: string; sha256: string; category: string; uploaded_at: string }>(
    "SELECT id, title, filename, sha256, category, uploaded_at FROM artifacts WHERE system_id = ? AND (superseded_at IS NULL OR id IN (SELECT value FROM json_each(?))) ORDER BY uploaded_at DESC LIMIT 200", sys.id, res?.artifact_ids ?? "[]");
  const src = sourceControls(sys.id, r.controls);
  // The plan is kept per SP 800-171 requirement: Rev 3 by its own number, everything else by its R2 number(s).
  const planRev = v.t.set === "r3" ? "r3" : "r2";
  const planAll = sspEntries(sys.id, planRev);
  const plan = (planRev === "r3" ? [r.id] : r.nist).map((n) => ({ n, e: planAll.get(n) })).filter((x) => x.e?.status || x.e?.statement);
  const crypto = r.nist.includes("3.13.11") || r.id === "03.13.11" ? cryptoPicture(sys.id) : null;
  const san = r.nist.includes("3.8.3") || r.id === "03.08.03" ? sanitizationPicture(sys.id) : null;
  const maint = r.nist.some((x) => x.startsWith("3.7.")) || r.id.startsWith("03.07.") ? maintenancePicture(sys.id) : null;
  const is = (r2: string[], r3: string[]) => r.nist.some((x) => r2.includes(x)) || r3.includes(r.id);
  const psReq = is(["3.9.1", "3.9.2"], ["03.09.01", "03.09.02"]) ? { line: r.nist.includes("3.9.1") || r.id === "03.09.01" ? "ps-3" : "ps-4", c: personnelCounts(sys.id) } : null;
  const certReq = is(["3.13.10"], ["03.13.10"]) ? certPicture(sys.id).summary : null;
  const facReq = is(["3.10.1", "3.10.2"], ["03.10.01", "03.10.02"]) ? facilityPicture(sys.id) : null;
  const cuiCrypto = crypto ? crypto.list.filter((c) => c.protects_cui && c.status !== "Retired") : [];
  const problem = res?.result === "NOT MET" ? poamProblem(r, { result: "NOT MET", partial: !!res.partial }, v.t) : null;
  const options = RESULTS.filter((x) => !closeout || x !== "NOT MET" || res?.result === "NOT MET" || res?.closed_out);
  return (
    <>
      <Flash sp={sp} />
      <div className="card">
        <div className="small"><Link href={`/systems/${sys.id}/frameworks`}>Frameworks</Link> › <Link href={`${base}?family=${encodeURIComponent(r.family)}`}>{a.name}</Link> › {r.familyTitle}</div>
        <div className="actions" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: "4px 0" }}><span className="mono">{r.id}</span>{r.title && ` ${r.title}`}</h2>
          <div className="actions">
            <Chip v={res?.result ?? "Not assessed"} tone={TONE[res?.result ?? ""] ?? "warn"} />
            {prev && <Link className="btn sm" href={`${base}/${encodeURIComponent(prev.id)}`}>← {prev.id}</Link>}
            {next && <Link className="btn sm" href={`${base}/${encodeURIComponent(next.id)}`}>{next.id} →</Link>}
          </div>
        </div>
        {r.statement && r.statement.length > 1 ? (
          <ul style={{ margin: "4px 0", paddingLeft: 18 }}>{r.statement.map((x, k) => <li key={k}>{x.label} {x.prose}{x.items.length > 0 && <ul>{x.items.map((y, m) => <li key={m}>{y.label} {y.prose}</li>)}</ul>}</li>)}</ul>
        ) : <p style={{ margin: "4px 0" }}>{r.text}</p>}
        {r.odps.length > 0 && <p className="small"><b>DoD-defined parameters:</b> {r.odps.map((o, k) => <span key={k}>{k > 0 && "; "}<i>{o}</i></span>)}</p>}
        <p className="small mut" style={{ margin: "4px 0" }}>
          {v.t.set === "l1" && <>Assessed with the SP 800-171A objectives for SP 800-171 R2 {r.nist.join(", ")}, reading FCI for CUI (32 CFR 170.15(c)(1)). </>}
          {r.points != null && v.t.set !== "l3" && <>Value if NOT MET: {r.ssp ? "none; without an SSP the assessment cannot be completed" : `${r.points} point${r.points === 1 ? "" : "s"}${r.partial ? ` (${r.partial.points} when ${r.partial.when.replace(/^./, (c) => c.toLowerCase())})` : ""}`}. </>}
          {v.t.level && v.t.level > 1 && <>POA&amp;M: {r.poam ? "permitted" : r.partial?.poam ? `permitted only at ${r.partial.points} points` : r.excluded ? "never permitted" : "not permitted (worth more than 1 point)"} for Conditional status. </>}
          {r.controls.length > 0 && <>SP 800-53 Rev 5 source controls: {r.controls.map((c, k) => <span key={c}>{k > 0 && ", "}<Link href={`/catalog/${c}`}>{label53(c)}</Link></span>)}. </>}
        </p>
        {problem && v.t.level && <p className="small" style={{ color: "var(--bad)", margin: "4px 0" }}>NOT MET and not eligible for a POA&amp;M: {problem}</p>}
        {res?.poam_id && <p className="small" style={{ margin: "4px 0" }}>POA&amp;M: <Link href={`/systems/${sys.id}/poam/${res.poam_id}`}>#{res.poam_id}</Link> {res.poam_status && <Chip v={res.poam_status} />}</p>}
        {lock && <p className="small" style={{ color: "var(--warn)", margin: "4px 0" }}>{lock}</p>}
        {owned && !lock && <p className="small" style={{ color: "var(--warn)", margin: "4px 0" }}>An external assessor is assigned: the result, objectives and notes are theirs to record. You can link evidence below.</p>}
        {res?.carried && !lock ? <p className="small" style={{ color: "var(--warn)", margin: "4px 0" }}>Carried forward from an earlier assessment and not yet confirmed. Re-verify it; saving confirms it as it stands.</p> : null}
      </div>

      {plan.length > 0 && (
        <div className="card">
          <h2>What the system security plan says</h2>
          {plan.map(({ n, e }) => (
            <div key={n} className="small" style={{ marginBottom: 6 }}>
              {plan.length > 1 || n !== r.id ? <b className="mono">{n} </b> : null}<Chip v={e!.status || "Status not set"} />{e!.planned_date && <span className="mut"> planned {e!.planned_date}</span>}
              {e!.responsible && <span className="mut"> · {e!.responsible}</span>}{e!.provided_by && <span className="mut"> · provided by {e!.provided_by.toLowerCase()}</span>}
              <div style={{ whiteSpace: "pre-wrap", marginTop: 4 }}>{e!.statement}</div>
            </div>
          ))}
          <Link className="small" href={`/systems/${sys.id}/frameworks/ssp?rev=${planRev}&family=${encodeURIComponent(planRev === "r3" ? r.family : plan[0].n.split(".").slice(0, 2).join("."))}`}>Edit the plan</Link>
        </div>
      )}
      {san && (
        <div className="card">
          <h2>Media sanitization log</h2>
          {san.list.length ? <>
            <p className="small">{san.summary.lastYear} record(s) in the last year; last {san.summary.last}. {san.summary.unverified ? `${san.summary.unverified} not verified. ` : ""}{san.summary.attention ? `${san.summary.attention} need attention.` : "Every record is complete."}</p>
            <div className="tx"><table className="small"><thead><tr><th scope="col">Date</th><th scope="col">Media</th><th scope="col">Method</th><th scope="col">Verified</th></tr></thead>
              <tbody>{san.list.slice(0, 8).map((x) => <tr key={x.id}><td className="nowrap">{x.performed_on}</td><td>{x.media_type}{x.serial ? ` ${x.serial}` : ""}</td><td>{x.method}{x.technique ? `, ${x.technique.toLowerCase()}` : ""}</td><td>{x.verified_by || "No"}</td></tr>)}</tbody></table></div>
          </> : <p className="small mut">Nothing recorded yet.</p>}
          <Link className="small" href={`/systems/${sys.id}/inventory/sanitization`}>Media sanitization log →</Link>
        </div>
      )}
      {psReq && (
        <div className="card">
          <h2>Personnel security</h2>
          <p className="small">{personnelControlLine(psReq.line, psReq.c)}</p>
          <Link className="small" href={`/systems/${sys.id}/prepare#personnel`}>Role holders&apos; status →</Link>
        </div>
      )}
      {certReq && (
        <div className="card">
          <h2>PKI certificates</h2>
          <p className={`small${certReq.inUse ? "" : " mut"}`}>{certControlLine(certReq)}</p>
          <Link className="small" href={`/systems/${sys.id}/crypto/certificates`}>PKI certificates →</Link>
        </div>
      )}
      {facReq && (
        <div className="card">
          <h2>Facilities</h2>
          <p className="small">{facilityControlLine(facReq.classification, facReq.rows, facReq.problems)}</p>
          <Link className="small" href={`/systems/${sys.id}/inventory/facilities`}>Facilities →</Link>
        </div>
      )}
      {maint && (
        <div className="card">
          <h2>Maintenance log</h2>
          {maint.list.length ? <>
            <p className="small">{maint.summary.lastYear} record(s) in the last year; last {maint.summary.last}. {maint.summary.nonlocal} nonlocal, {maint.summary.noMfa} without multifactor authentication. {maint.summary.attention ? `${maint.summary.attention} need attention.` : "Every record is complete."}</p>
            <div className="tx"><table className="small"><thead><tr><th scope="col">Date</th><th scope="col">Work</th><th scope="col">Where</th><th scope="col">Escort or authorized</th></tr></thead>
              <tbody>{maint.list.slice(0, 8).map((x) => <tr key={x.id}><td className="nowrap">{x.performed_on}</td><td>{x.kind}{x.component_name ? ` · ${x.component_name}` : ""}</td><td>{x.mode}{x.mode === "Nonlocal (remote)" ? (x.mfa ? ", multifactor" : ", no multifactor") : ""}</td><td>{x.authorized ? "Authorized" : x.escort || "No"}</td></tr>)}</tbody></table></div>
          </> : <p className="small mut">Nothing recorded yet.</p>}
          <Link className="small" href={`/systems/${sys.id}/inventory/maintenance`}>Maintenance log →</Link>
        </div>
      )}
      {crypto && (
        <div className="card">
          <h2>Cryptography protecting CUI</h2>
          {cuiCrypto.length ? (
            <table className="small">
              <thead><tr><th scope="col">Where</th><th scope="col">Algorithms</th><th scope="col">Module and validation</th><th scope="col">Checks</th></tr></thead>
              <tbody>{cuiCrypto.map((c) => { const k = crypto.check.get(c.id)!; return (
                <tr key={c.id}><td>{c.name}<div className="mut">{c.use}{c.status === "Planned" ? " · planned" : ""}</div></td><td>{c.algorithms || "Not recorded"}</td>
                  <td>{c.module || "Module not recorded"} <Chip v={c.validation || "Unknown"} />{c.cmvp_cert && <div className="mono">CMVP {c.cmvp_cert}{c.cert_status ? ` (${c.cert_status})` : ""}</div>}</td>
                  <td>{[...k.issues, ...k.warnings].join(" ") || "None"}</td></tr>
              ); })}</tbody>
            </table>
          ) : <p className="small mut">No cryptographic use on this system is marked as protecting CUI.</p>}
          <Link className="small" href={`/systems/${sys.id}/crypto`}>Cryptographic inventory →</Link>
        </div>
      )}
      <form action={fwResultAction} className="card" key={`${r.id}|${res?.updated_at ?? ""}|${a.status}`}>
        <Back to={here} /><Hidden name="aid" value={a.id} /><Hidden name="req" value={r.id} />{next && <Hidden name="next" value={next.id} />}
        <Hidden name="prev_result" value={Object.keys(objs).length ? "" : res?.result ?? ""} />
        {r.objectives.length > 0 && (
          <>
            <h3 style={{ marginTop: 0 }}>Assessment objectives</h3>
            <p className="small mut" style={{ marginTop: 0 }}>Determine if each objective is satisfied. Recording any objective decides the requirement: NOT MET if any objective is NOT MET, MET once every objective is MET or N/A (32 CFR 170.24(b)).</p>
            <table>
              <thead><tr><th scope="col" style={{ width: 150 }}>Objective</th><th scope="col">Determine if</th><th scope="col" style={{ width: 150 }}>Result</th></tr></thead>
              <tbody>{r.objectives.map((o) => (
                <tr key={o.id}>
                  <td className="mono small">{o.id}</td>
                  <td className="small">{o.text}</td>
                  <td>{edit ? (
                    <KeyedSelect name={`o:${o.id}`} defaultValue={objs[o.id] ?? ""} aria-label={`Result for objective ${o.id}`}>
                      <option value="">—</option>{RESULTS.filter((x) => !closeout || x !== "NOT MET" || res?.result === "NOT MET" || res?.closed_out).map((x) => <option key={x}>{x}</option>)}
                    </KeyedSelect>
                  ) : <Chip v={objs[o.id] ?? "—"} tone={TONE[objs[o.id] ?? ""]} />}</td>
                </tr>
              ))}</tbody>
            </table>
          </>
        )}
        <div className="row" style={{ marginTop: 10 }}>
          <label className="f">Requirement result{edit ? (
            <KeyedSelect name="result" defaultValue={Object.keys(objs).length ? "" : res?.result ?? ""}>
              <option value="">{r.objectives.length ? "From the objectives (or not assessed)" : "Not assessed"}</option>{options.map((x) => <option key={x}>{x}</option>)}
            </KeyedSelect>
          ) : <span><Chip v={res?.result ?? "Not assessed"} tone={TONE[res?.result ?? ""]} /></span>}</label>
          {r.partial && (
            <label className="chk" style={{ alignSelf: "flex-end", marginBottom: 12 }}>
              <input type="checkbox" name="partial" defaultChecked={!!res?.partial} disabled={!edit} /> NOT MET but partially effective: {r.partial.when.split(" (")[0].replace(/^./, (c) => c.toLowerCase())} ({r.partial.points} points{r.partial.poam ? ", POA&M permitted" : ""})
            </label>
          )}
        </div>
        <label className="f">Notes (why, or what evidence shows)<textarea name="note" maxLength={4000} defaultValue={res?.note ?? ""} readOnly={!edit} style={{ minHeight: 70 }} /></label>
        <fieldset style={{ border: 0, padding: 0, margin: "6px 0" }}>
          <legend className="small"><b>Evidence artifacts</b> <span className="mut">(listed with their SHA-256 in the artifact hash export{v.t.level ? "; kept, and not deletable, for six years from the CMMC Status Date" : ""})</span></legend>
          {arts.length ? (
            <div style={{ maxHeight: 220, overflow: "auto", border: "1px solid var(--line)", borderRadius: 6, padding: "4px 8px" }}>
              {arts.map((x) => (
                <label key={x.id} className="chk small" style={{ display: "flex" }}>
                  <input type="checkbox" name="art" value={x.id} defaultChecked={chosenArts.has(x.id)} disabled={!linkEvidence} />
                  <span>{x.title} <span className="mut">· {x.filename} · {x.category} · <span className="mono">{x.sha256.slice(0, 12)}…</span></span></span>
                </label>
              ))}
            </div>
          ) : <p className="small mut" style={{ margin: 0 }}>No artifacts on this system yet. Upload evidence under <Link href={`/systems/${sys.id}/artifacts`}>Artifacts</Link>.</p>}
        </fieldset>
        {linkEvidence && (
          <div className="actions">
            <button className="pri" name="go" value="stay">{edit ? "Save" : "Save evidence"}</button>
            {edit && next && <button name="go" value="next">Save and go to {next.id}</button>}
          </div>
        )}
        {res?.updated_at && <p className="small mut" style={{ marginBottom: 0 }}>Last recorded {res.updated_at.slice(0, 16).replace("T", " ")}{res.updated_by ? ` by ${res.updated_by}` : ""}.</p>}
      </form>

      {src.length > 0 && (
        <div className="card tight">
          <h2>SP 800-53 source controls on this system</h2>
          <p className="small mut" style={{ padding: "0 12px", marginTop: 0 }}>Rev 3 draws this requirement from these SP 800-53 Rev 5 controls. Their implementation and assessment on this system can serve as evidence; they do not decide the result.
            {src[0].approximate && " This system uses SP 800-53 Rev 4, so controls are matched by number and may differ."}</p>
          <table>
            <thead><tr><th scope="col">Control</th><th scope="col">Implementation</th><th scope="col">Assessment</th><th scope="col">Implementation statement</th></tr></thead>
            <tbody>{src.map((c) => (
              <tr key={c.id}>
                <td className="nowrap">{c.selected ? <Link className="mono" href={`/systems/${sys.id}/controls/${c.control_id}`}>{c.label}</Link> : <span className="mono">{c.label}</span>}</td>
                {!c.selected ? <td colSpan={3} className="small mut">Not in this system&apos;s baseline.</td> : !c.included ? <td colSpan={3} className="small mut">Tailored out of this system&apos;s baseline.</td> : (
                  <>
                    <td className="small"><Chip v={c.impl_status} />{c.control_type && c.control_type !== "System-Specific" && <div className="mut">{c.control_type}</div>}{c.responsible_role && <div className="mut">{c.responsible_role}</div>}</td>
                    <td className="small"><Chip v={c.assess_status} />{c.last_assessed && <div className="mut">{c.last_assessed.slice(0, 10)}</div>}</td>
                    <td className="small">{c.impl_statement ? (c.impl_statement.length > 300 ? <details><summary className="small">{c.impl_statement.slice(0, 140)}…</summary><div style={{ whiteSpace: "pre-wrap" }}>{c.impl_statement}</div></details> : <span style={{ whiteSpace: "pre-wrap" }}>{c.impl_statement}</span>) : <span className="mut">None written</span>}</td>
                  </>
                )}
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {(r.examine || r.interview || r.test) && (
        <details className="card"><summary>Assessment methods (examine, interview, test)</summary>
          <div className="small">{r.examine && <p><b>Examine:</b> {r.examine}</p>}{r.interview && <p><b>Interview:</b> {r.interview}</p>}{r.test && <p><b>Test:</b> {r.test}</p>}</div>
        </details>
      )}
      {r.discussion && <details className="card"><summary>Discussion</summary><div className="small" style={{ whiteSpace: "pre-wrap" }}>{r.discussion}</div></details>}
      {r.further && <details className="card"><summary>DoD further discussion, examples and assessment considerations</summary><div className="small" style={{ whiteSpace: "pre-wrap" }}>{r.further}</div><p className="small mut" style={{ marginBottom: 0 }}>From DoD&apos;s CMMC Assessment Guide, Level 3.</p></details>}
    </>
  );
}
