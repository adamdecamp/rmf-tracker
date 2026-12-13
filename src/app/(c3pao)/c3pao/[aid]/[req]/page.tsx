import Link from "next/link";
import { notFound } from "next/navigation";
import { all } from "@/lib/db";
import { requireAssessor } from "@/lib/auth";
import { fwView, fwLocked } from "@/lib/frameworks";
import { RESULTS, poamProblem } from "@/lib/frameworks-core";
import { sspEntries } from "@/lib/ssp171";
import { assignedAssessment } from "@/lib/c3pao";
import { c3paoResultAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, KeyedSelect } from "@/components/ui";

const TONE: Record<string, string> = { MET: "ok", "NOT MET": "bad", "N/A": "" };

export async function generateMetadata({ params }: { params: Promise<{ req: string }> }) {
  return { title: decodeURIComponent((await params).req) };
}

/** One requirement for the external assessor: the text, what the plan says, the linked evidence, and the result form. */
export default async function AssessorRequirement({ params, searchParams }: { params: Promise<{ aid: string; req: string }>; searchParams: Promise<Record<string, string>> }) {
  const u = await requireAssessor();
  const p = await params;
  const a = assignedAssessment(u, Number(p.aid));
  if (!a) notFound();
  const v = fwView(a);
  const id = decodeURIComponent(p.req);
  const i = v.reqs.findIndex((r) => r.id === id);
  if (i < 0) notFound();
  const r = v.reqs[i], prev = v.reqs[i - 1], next = v.reqs[i + 1];
  const res = v.res.get(r.id);
  const objs = JSON.parse(res?.objectives ?? "{}") as Record<string, string>;
  const sp = await searchParams;
  const base = `/c3pao/${a.id}`, here = `${base}/${encodeURIComponent(r.id)}`;
  const lock = fwLocked(a, res);
  const closeout = a.status === "Completed";
  const options = RESULTS.filter((x) => !closeout || x !== "NOT MET" || res?.result === "NOT MET" || res?.closed_out);
  const arts = all<{ id: number; title: string; filename: string; sha256: string; category: string }>(
    "SELECT id, title, filename, sha256, category FROM artifacts WHERE system_id = ? AND id IN (SELECT value FROM json_each(?)) ORDER BY title", a.system_id, res?.artifact_ids ?? "[]");
  const planRev = v.t.set === "r3" ? "r3" : "r2";
  const planAll = sspEntries(a.system_id, planRev);
  const plan = (planRev === "r3" ? [r.id] : r.nist).map((n) => ({ n, e: planAll.get(n) })).filter((x) => x.e?.status || x.e?.statement);
  const problem = res?.result === "NOT MET" ? poamProblem(r, { result: "NOT MET", partial: !!res.partial }, v.t) : null;
  return (
    <>
      <Flash sp={sp} />
      <div className="card">
        <div className="small"><Link href="/c3pao">Your assessments</Link> › <Link href={`${base}?family=${encodeURIComponent(r.family)}`}>{a.name}</Link> › {r.familyTitle}</div>
        <div className="actions" style={{ justifyContent: "space-between" }}>
          <h1 style={{ margin: "4px 0", fontSize: 22 }}><span className="mono">{r.id}</span>{r.title && ` ${r.title}`}</h1>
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
          {r.points != null && v.t.set !== "l3" && <>Value if NOT MET: {r.ssp ? "none; without an SSP the assessment cannot be completed" : `${r.points} point${r.points === 1 ? "" : "s"}${r.partial ? ` (${r.partial.points} when ${r.partial.when.replace(/^./, (c) => c.toLowerCase())})` : ""}`}. </>}
          {v.t.level && v.t.level > 1 && <>POA&amp;M: {r.poam ? "permitted" : r.partial?.poam ? `permitted only at ${r.partial.points} points` : r.excluded ? "never permitted" : "not permitted (worth more than 1 point)"} for Conditional status.</>}
        </p>
        {problem && <p className="small" style={{ color: "var(--bad)", margin: "4px 0" }}>NOT MET and not eligible for a POA&amp;M: {problem}</p>}
        {lock && <p className="small" style={{ color: "var(--warn)", margin: "4px 0" }}>{lock}</p>}
        {res?.carried && !lock ? <p className="small" style={{ color: "var(--warn)", margin: "4px 0" }}>Carried forward from an earlier assessment and not yet confirmed. Re-verify it; saving confirms it as it stands.</p> : null}
      </div>
      <div className="grid g2">
        <div className="card">
          <h2>What the system security plan says</h2>
          {plan.length ? plan.map(({ n, e }) => (
            <div key={n} className="small" style={{ marginBottom: 6 }}>
              {plan.length > 1 || n !== r.id ? <b className="mono">{n} </b> : null}<Chip v={e!.status || "Status not set"} />{e!.responsible && <span className="mut"> · {e!.responsible}</span>}{e!.provided_by && <span className="mut"> · provided by {e!.provided_by.toLowerCase()}</span>}
              <div style={{ whiteSpace: "pre-wrap", marginTop: 4 }}>{e!.statement}</div>
            </div>
          )) : <p className="small mut">The plan has no entry for this requirement.</p>}
        </div>
        <div className="card">
          <h2>Evidence ({arts.length})</h2>
          {arts.length ? <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{arts.map((x) => <li key={x.id}><a href={`/api/c3pao/${a.id}/artifacts/${x.id}`}>{x.title}</a> <span className="mut">· {x.filename} · {x.category} · <span className="mono" title={x.sha256}>{x.sha256.slice(0, 12)}…</span></span></li>)}</ul>
            : <p className="small mut">The organization hasn&apos;t linked evidence to this requirement.</p>}
        </div>
      </div>
      <form action={c3paoResultAction} className="card" key={`${r.id}|${res?.updated_at ?? ""}|${a.status}`}>
        <Back to={here} /><Hidden name="aid" value={a.id} /><Hidden name="req" value={r.id} />{next && <Hidden name="next" value={next.id} />}
        <Hidden name="prev_result" value={Object.keys(objs).length ? "" : res?.result ?? ""} />
        {r.objectives.length > 0 && (
          <>
            <h3 style={{ marginTop: 0 }}>Assessment objectives</h3>
            <p className="small mut" style={{ marginTop: 0 }}>Recording any objective decides the requirement: NOT MET if any objective is NOT MET, MET once every objective is MET or N/A (32 CFR 170.24(b)).</p>
            <table>
              <thead><tr><th scope="col" style={{ width: 150 }}>Objective</th><th scope="col">Determine if</th><th scope="col" style={{ width: 150 }}>Result</th></tr></thead>
              <tbody>{r.objectives.map((o) => (
                <tr key={o.id}>
                  <td className="mono small">{o.id}</td>
                  <td className="small">{o.text}</td>
                  <td>{!lock ? (
                    <KeyedSelect name={`o:${o.id}`} defaultValue={objs[o.id] ?? ""} aria-label={`Result for objective ${o.id}`}>
                      <option value="">—</option>{options.map((x) => <option key={x}>{x}</option>)}
                    </KeyedSelect>
                  ) : <Chip v={objs[o.id] ?? "—"} tone={TONE[objs[o.id] ?? ""]} />}</td>
                </tr>
              ))}</tbody>
            </table>
          </>
        )}
        <div className="row" style={{ marginTop: 10 }}>
          <label className="f">Requirement result{!lock ? (
            <KeyedSelect name="result" defaultValue={Object.keys(objs).length ? "" : res?.result ?? ""}>
              <option value="">{r.objectives.length ? "From the objectives (or not assessed)" : "Not assessed"}</option>{options.map((x) => <option key={x}>{x}</option>)}
            </KeyedSelect>
          ) : <span><Chip v={res?.result ?? "Not assessed"} tone={TONE[res?.result ?? ""]} /></span>}</label>
          {r.partial && (
            <label className="chk" style={{ alignSelf: "flex-end", marginBottom: 12 }}>
              <input type="checkbox" name="partial" defaultChecked={!!res?.partial} disabled={!!lock} /> NOT MET but partially effective: {r.partial.when.split(" (")[0].replace(/^./, (c) => c.toLowerCase())} ({r.partial.points} points)
            </label>
          )}
        </div>
        <label className="f">Notes (the finding, or what the evidence shows)<textarea name="note" maxLength={4000} defaultValue={res?.note ?? ""} readOnly={!!lock} style={{ minHeight: 90 }} /></label>
        {!lock && (
          <div className="actions">
            <button className="pri" name="go" value="stay">Save</button>
            {next && <button name="go" value="next">Save and go to {next.id}</button>}
          </div>
        )}
        {res?.updated_at && <p className="small mut" style={{ marginBottom: 0 }}>Last recorded {res.updated_at.slice(0, 16).replace("T", " ")}{res.updated_by ? ` by ${res.updated_by}` : ""}.</p>}
      </form>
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
