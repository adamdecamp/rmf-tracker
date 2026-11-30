import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { sspPicture, sspVersions, isSspRev, orgOdps } from "@/lib/ssp171";
import { SSP_STATUSES, PROVIDED_BY, SSP_REVS, entryProblems, sspDue, sspRef, odpsOf, odpShort, odpLabel } from "@/lib/ssp171-core";
import { fwSspAction } from "@/app/actions";
import { EDITOR_ROLES } from "@/lib/rmf";
import { Back, Chip, Flash, Hidden, Kpi, fmtDate, KeyedSelect } from "@/components/ui";

export const metadata = { title: "SP 800-171 system security plan" };

const nextVersion = (v: string | undefined) => { const m = v?.match(/^(\d+)\.(\d+)$/); return m ? `${m[1]}.${Number(m[2]) + 1}` : v ? `${v}-next` : "1.0"; };

export default async function Ssp171({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const rev = isSspRev(sp.rev) ? sp.rev : "r2";
  const { list, entries, odps, gaps, c } = sspPicture(sys.id, rev);
  const fams = [...new Map(list.map((r) => [r.family, r.familyTitle])).entries()];
  const fam = fams.some(([f]) => f === sp.family) ? sp.family : fams[0][0];
  const shown = list.filter((r) => r.family === fam);
  const versions = sspVersions(sys.id, rev);
  const today = new Date().toISOString().slice(0, 10);
  const due = sspDue(versions[0] ?? null, today);
  const services = all<{ id: number; name: string }>("SELECT id, name FROM components WHERE system_id = ? AND kind = 'Service' ORDER BY name", sys.id);
  const edit = can(EDITOR_ROLES), manage = can(["ISSM", "SO"]);
  const base = `/systems/${sys.id}/frameworks/ssp`;
  const here = `${base}?rev=${rev}&family=${encodeURIComponent(fam)}`;
  // Remount the family form when any stored entry or parameter value changes (a draft action fills providers), so no select shows a stale value.
  const latest = (xs: { updated_at?: string | null }[]) => xs.reduce((m, e) => ((e.updated_at ?? "") > m ? e.updated_at ?? "" : m), "");
  const entriesKey = `${entries.size}|${latest([...entries.values()])}|${odps.size}|${latest([...odps.values()])}`;
  const famProblems = (f: string) => list.filter((r) => r.family === f && entryProblems(entries.get(r.id), gaps.get(r.id) ?? 0).length).length;
  const odpCount = list.reduce((n, r) => n + odpsOf(r.objectives).length, 0);
  const org = rev === "r3" ? orgOdps() : new Map<string, { value: string }>();
  const fillable = rev === "r3" ? list.flatMap((r) => odpsOf(r.objectives)).filter((o) => !odps.get(o.id)?.value.trim() && org.get(o.id)?.value.trim()).length : 0;
  return (
    <>
      <Flash sp={sp} />
      <div className="card">
        <div className="small"><Link href={`/systems/${sys.id}/frameworks`}>Frameworks</Link> ›</div>
        <div className="actions" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: "2px 0" }}>System security plan ({SSP_REVS[rev]})</h2>
          <div className="actions">
            <nav className="actions" aria-label="Revision">{(["r2", "r3"] as const).map((x) => <Link key={x} className={`btn sm ${x === rev ? "pri" : ""}`} aria-current={x === rev ? "page" : undefined} href={`${base}?rev=${x}`}>{x === "r2" ? "Rev 2" : "Rev 3"}</Link>)}</nav>
            <Link className="btn sm" href={`${base}/print?rev=${rev}`}>Print the draft</Link>
          </div>
        </div>
        <p className="small mut" style={{ margin: "4px 0 0" }}>
          For each requirement, record whether it is implemented, how, who is responsible, and whether a service provider provides it. CMMC requires a plan for every system in the
          assessment scope (CA.L2-3.12.4), updated at least once a year (&ldquo;periodically&rdquo;, 32 CFR 170.4). Rev 2 is the version CMMC assesses.
          {rev === "r3" && <> Rev 3 leaves {odpCount} organization-defined parameters to the organization (for example, how long an account may be inactive before it is disabled); record the value assigned to each. A requirement marked implemented or partially implemented needs a value for each of its parameters, and published versions include them. Where a contract or agency assigns values, use those.</>}
        </p>
      </div>
      <div className="grid g4">
        <Kpi l="Documented" v={`${c.documented} of ${c.total}`} h={`${c.pct}% complete`} />
        <Kpi l="Implemented" v={c.by.Implemented} h={`${c.by["Partially implemented"]} partially · ${c.by["Not applicable"]} not applicable`} />
        <Kpi l="Planned" v={c.by.Planned} h={`${c.problems.length} item(s) to complete`} />
        <Kpi l="Published" v={versions[0] ? `v${versions[0].version}` : "Never"} h={versions[0] ? <>{versions[0].published_on} · <Chip v={due.state === "Current" ? `update by ${due.due}` : due.state === "Due soon" ? `update due ${due.due}` : `update overdue since ${due.due}`} tone={due.state === "Current" ? "" : due.state === "Due soon" ? "warn" : "bad"} /></> : "No version yet"} />
      </div>
      <div className="grid" style={{ gridTemplateColumns: "240px 1fr" }}>
        <nav className="card" style={{ padding: 8 }} aria-label="Families">
          {fams.map(([f, t]) => (
            <Link key={f} href={`${base}?rev=${rev}&family=${encodeURIComponent(f)}`} aria-current={f === fam ? "page" : undefined}
              style={{ display: "block", padding: "4px 8px", borderRadius: 6, fontWeight: f === fam ? 700 : 400, background: f === fam ? "var(--pri-soft)" : undefined }}>
              <span className="mono">{f}</span> {t}{famProblems(f) ? <span className="small mut"> ({famProblems(f)} to do)</span> : null}
            </Link>
          ))}
        </nav>
        <form action={fwSspAction} className="card" key={`${rev}|${fam}|${entriesKey}`}>
          <Back to={here} /><Hidden name="system_id" value={sys.id} /><Hidden name="rev" value={rev} /><Hidden name="op" value="save" />
          <h2>{fams.find(([f]) => f === fam)?.[1]}</h2>
          {shown.map((r) => {
            const e = entries.get(r.id);
            const probs = entryProblems(e, gaps.get(r.id) ?? 0);
            const ps = rev === "r3" ? odpsOf(r.objectives) : [];
            return (
              <fieldset key={r.id} style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "8px 12px", margin: "0 0 10px" }}>
                <legend className="small"><b className="mono">{r.id}</b>{r.title && <b> {r.title}</b>}</legend>
                <p className="small" style={{ margin: "0 0 6px" }}>{r.text.length > 400 ? `${r.text.slice(0, 400)}…` : r.text}</p>
                {edit ? (
                  <>
                    <Hidden name="q" value={r.id} />
                    <div className="row">
                      <label className="f">Status<KeyedSelect name={`st:${r.id}`} defaultValue={e?.status ?? ""}><option value="">Not set</option>{SSP_STATUSES.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
                      <label className="f">Planned completion<input type="date" name={`pd:${r.id}`} defaultValue={e?.planned_date ?? ""} /></label>
                      <label className="f">Responsible<input name={`rs:${r.id}`} maxLength={300} defaultValue={e?.responsible ?? ""} /></label>
                      <label className="f">Provided by<KeyedSelect name={`pb:${r.id}`} defaultValue={e?.provided_by ?? ""}><option value="">—</option>{PROVIDED_BY.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
                      {services.length > 0 && <label className="f">Service provider<KeyedSelect name={`pv:${r.id}`} defaultValue={e?.provider_id ?? ""}><option value="">—</option>{services.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</KeyedSelect></label>}
                    </div>
                    <label className="f">How it is implemented (or planned, or why it is not applicable)<textarea name={`tx:${r.id}`} maxLength={8000} defaultValue={e?.statement ?? ""} style={{ minHeight: 70 }} /></label>
                    {ps.length > 0 && (
                      <fieldset style={{ border: 0, borderTop: "1px dashed var(--line)", padding: "6px 0 0", margin: "6px 0 0" }}>
                        <legend className="small" style={{ fontWeight: 600, padding: "0 4px 0 0" }}>Organization-defined parameters</legend>
                        {ps.map((o) => (
                          <div key={o.id}>
                            <Hidden name="o" value={o.id} />
                            <label className="f"><span><span className="mono">{odpShort(o.id)}</span> {odpLabel(o.text)}</span><input name={`ov:${o.id}`} maxLength={1000} defaultValue={odps.get(o.id)?.value ?? ""} placeholder={org.get(o.id)?.value ? `Organization value: ${org.get(o.id)!.value}` : undefined} /></label>
                          </div>
                        ))}
                        {(() => {
                          const last = ps.map((o) => odps.get(o.id)).filter((v) => v?.updated_at).sort((a, b) => (b!.updated_at! > a!.updated_at! ? 1 : -1))[0];
                          return last && <p className="small mut" style={{ margin: "2px 0 0" }}>Values last updated {last.updated_at!.slice(0, 16)}{last.updated_by ? ` by ${last.updated_by}` : ""}</p>;
                        })()}
                      </fieldset>
                    )}
                  </>
                ) : (
                  <>
                    <p className="small" style={{ whiteSpace: "pre-wrap", margin: 0 }}><Chip v={e?.status || "Not set"} /> {e?.statement}</p>
                    {ps.length > 0 && <ul className="small" style={{ margin: "4px 0 0" }}>{ps.map((o) => <li key={o.id}><span className="mono">{odpShort(o.id)}</span> {odpLabel(o.text)}: {odps.get(o.id)?.value || <span className="mut">not set</span>}</li>)}</ul>}
                  </>
                )}
                {probs.length > 0 && <p className="small" style={{ color: "var(--warn)", margin: "4px 0 0" }}>{probs.join(" ")}</p>}
                {e?.updated_at && <p className="small mut" style={{ margin: "2px 0 0" }}>Updated {e.updated_at.slice(0, 16)}{e.updated_by ? ` by ${e.updated_by}` : ""}</p>}
              </fieldset>
            );
          })}
          {edit && <div className="actions"><button className="pri">Save {fams.find(([f]) => f === fam)?.[1]}</button></div>}
        </form>
      </div>
      {edit && rev === "r3" && (
        <form action={fwSspAction} className="card">
          <Back to={here} /><Hidden name="system_id" value={sys.id} /><Hidden name="rev" value="r3" /><Hidden name="op" value="odp-org" />
          <h2>Parameter values from the organization</h2>
          <p className="small" style={{ marginTop: 0 }}>{org.size ? <>The organization has values for {org.size} of the {odpCount} parameters (<Link href="/frameworks/odp">see them</Link>). {fillable ? `${fillable} of this plan's blank parameters can be filled from them; values already entered here stay.` : "None of this plan's blank parameters has an organization value."}</> : <>The organization hasn&apos;t recorded values for the Rev 3 parameters yet (<Link href="/frameworks/odp">record them</Link>).</>}</p>
          <button disabled={!fillable}>Fill {fillable ? `${fillable} ` : ""}blank parameter{fillable === 1 ? "" : "s"} from the organization&apos;s values</button>
        </form>
      )}
      {edit && rev === "r3" && (
        <form action={fwSspAction} className="card">
          <Back to={here} /><Hidden name="system_id" value={sys.id} /><Hidden name="rev" value="r3" /><Hidden name="op" value="draft" />
          <h2>Draft the Rev 3 plan</h2>
          <p className="small" style={{ marginTop: 0 }}>Each Rev 3 requirement names the SP 800-53 Rev 5 controls it is drawn from. This fills every empty description with those controls&apos; implementation statements on this system, to edit and confirm; statuses are left for you to set.</p>
          <button>Draft empty descriptions from SP 800-53 statements</button>
        </form>
      )}
      {edit && rev === "r3" && (
        <form action={fwSspAction} className="card">
          <Back to={here} /><Hidden name="system_id" value={sys.id} /><Hidden name="rev" value="r3" /><Hidden name="op" value="draft-r2" />
          <p className="small" style={{ marginTop: 0 }}>Moving from Rev 2: Rev 3 keeps Rev 2&apos;s numbering, and the NIST catalog records where each withdrawn requirement went. This fills every empty Rev 3 description from the Rev 2 plan entry with the same number, plus the Rev 2 entries Rev 3 folded into it, each labeled with its source; the responsible party and provider carry over. Rev 3 wording differs, so review each one and set its status.</p>
          <button>Draft empty descriptions from the Rev 2 plan</button>
        </form>
      )}
      <div className="card">
        <h2>Published versions</h2>
        {versions.length ? (
          <table>
            <thead><tr><th scope="col">Version</th><th scope="col">Title</th><th scope="col">Published</th><th scope="col">Approved by</th><th scope="col">SHA-256</th><th scope="col"><span className="sr-only">Print</span></th></tr></thead>
            <tbody>{versions.map((v) => (
              <tr key={v.id}>
                <td className="nowrap">{v.version}</td><td className="small">{v.title}<div className="mut">Cite as: {sspRef(v)}</div></td>
                <td className="nowrap small">{v.published_on}{v.published_by && <div className="mut">{v.published_by}</div>}</td><td className="small">{v.approved_by || "—"}</td>
                <td className="mono small" title={v.sha256}>{v.sha256.slice(0, 16)}…</td><td className="nowrap"><Link className="btn sm" href={`${base}/print?v=${v.id}`} aria-label={`Print version ${v.version}`}>Print</Link>{versions.some((x) => x.id !== v.id && x.published_on <= v.published_on && x.id < v.id) && <> <Link className="btn sm" href={`${base}/compare?b=${v.id}`} aria-label={`Compare version ${v.version} with the one before`}>Changes</Link></>}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : <p className="mut" style={{ margin: 0 }}>No version published yet.</p>}
        {manage && (
          <form action={fwSspAction} style={{ marginTop: 10 }}>
            <Back to={here} /><Hidden name="system_id" value={sys.id} /><Hidden name="rev" value={rev} /><Hidden name="op" value="publish" />
            <h3>Publish a version</h3>
            {c.problems.length > 0 && <p className="small" style={{ color: "var(--warn)" }}>{c.problems.length} item(s) must be completed first.</p>}
            <div className="row">
              <label className="f" style={{ flex: 2 }}>Title<input name="title" required maxLength={300} defaultValue={versions[0]?.title ?? `${sys.acronym || sys.name} System Security Plan (${SSP_REVS[rev]})`} /></label>
              <label className="f">Version<input name="version" required maxLength={40} defaultValue={nextVersion(versions[0]?.version)} /></label>
              <label className="f">Date<input type="date" name="published_on" required max={today} defaultValue={today} /></label>
              <label className="f">Approved by<input name="approved_by" maxLength={200} placeholder="Name and title" /></label>
            </div>
            <button className="pri" disabled={c.problems.length > 0}>Publish version</button>
            <span className="small mut"> The version is kept unchanged with a SHA-256 of its content; assessments cite it by title, date and version.</span>
          </form>
        )}
      </div>
    </>
  );
}
