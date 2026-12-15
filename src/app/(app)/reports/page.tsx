import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { runReport, savedViews, viewFor, specFromParams, specParams, defaultSpec, describe, sourceOf, SOURCES, OPS, MAX_FILTERS, MAX_COLUMNS, PREVIEW_ROWS, EXPORT_ROWS, type Spec } from "@/lib/report";
import { saveViewAction, deleteViewAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Reports" };

// Every operator, once: the server keeps only those that fit the chosen column (report-core.ts cleanSpec).
const ALL_OPS = [...new Map(Object.values(OPS).flat().map((o) => [o.id, o])).values()];

/**
 * The report builder: pick what to list, the columns and up to four filters, see it, download it, and save it as a view
 * to come back to or share. Rows come only from systems the person can open.
 */
export default async function Reports({ searchParams }: { searchParams: Promise<Record<string, string | string[]>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const one = (k: string) => { const v = sp[k]; return Array.isArray(v) ? v[0] : v; };
  const many = (k: string) => { const v = sp[k]; return v == null ? [] : Array.isArray(v) ? v : [v]; };
  const views = await savedViews(u);
  const { view: viewParam } = sp;
  const view = viewParam ? await viewFor(u, Number(Array.isArray(viewParam) ? viewParam[0] : viewParam)) : null;
  // The form's own fields win over a loaded view, so a view can be changed and saved again.
  const spec: Spec = one("source") ? specFromParams(one, many) : view ? view.spec : defaultSpec();
  const src = sourceOf(spec.source)!;
  const ran = !!one("source") || !!view;
  const result = ran ? await runReport(u, spec) : null;
  const params = specParams(spec).toString();
  const mine = views.filter((v) => v.mine), shared = views.filter((v) => !v.mine);
  const fl = (i: number) => spec.filters[i] ?? { col: "", op: "", value: "" };
  const choices = [...new Set(src.columns.flatMap((c) => c.choices ?? []))];

  return (
    <>
      <div className="head"><div><h1>Reports</h1><div className="sub">List systems, POA&amp;M items, controls or inventory across the systems you can open, with the columns and filters you choose. Save a report as a view to come back to it, or share it.</div></div></div>
      <Flash sp={sp as Record<string, string>} />

      {views.length > 0 && (
        <div className="card tight" id="views">
          <h2>Saved views</h2>
          <div className="tw"><table>
            <thead><tr><th scope="col">View</th><th scope="col">Shows</th><th scope="col">Saved by</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{[...mine, ...shared].map((v) => (
              <tr key={v.id}>
                <td><Link href={`/reports?view=${v.id}`}><b>{v.name}</b></Link>{v.shared ? <> <Chip v="Shared" tone="" /></> : null}</td>
                <td className="small">{v.summary}</td>
                <td className="small">{v.mine ? "You" : v.owner ?? "—"} · {v.updated_at.slice(0, 10)}</td>
                <td>{(v.mine || u.is_admin) && <form action={deleteViewAction}><Back to="/reports" /><Hidden name="view_id" value={v.id} /><button className="sm danger">Delete</button></form>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </div>
      )}

      <form className="card" method="get" id="build">
        <h2>{view ? `Build: ${view.name}` : "Build a report"}</h2>
        {view && <Hidden name="view" value={view.id} />}
        <div className="row">
          <label className="f">List<KeyedSelect name="source" defaultValue={spec.source}>{SOURCES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</KeyedSelect></label>
          <p className="small mut" style={{ flex: 3, alignSelf: "end" }}>Changing what to list resets the columns to that list&apos;s usual ones when you press Show report.</p>
        </div>
        <fieldset className="f">
          <legend>Columns (up to {MAX_COLUMNS})</legend>
          <div className="row" style={{ flexWrap: "wrap", gap: "4px 16px" }}>
            {src.columns.map((c) => <label key={c.key} className="chk"><input type="checkbox" name="col" value={c.key} defaultChecked={spec.columns.includes(c.key)} /> {c.label}</label>)}
          </div>
        </fieldset>
        <fieldset className="f">
          <legend>Filters</legend>
          {Array.from({ length: MAX_FILTERS }, (_, i) => (
            <div className="row" key={i}>
              <label className="f">{i === 0 ? "Where" : "and"}<KeyedSelect name={`f${i + 1}c`} defaultValue={fl(i).col}><option value="">(no filter)</option>{src.columns.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</KeyedSelect></label>
              <label className="f"><span className="sr-only">Condition {i + 1}</span>&nbsp;<KeyedSelect name={`f${i + 1}o`} defaultValue={fl(i).op || "contains"}>{ALL_OPS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</KeyedSelect></label>
              <label className="f" style={{ flex: 2 }}><span className="sr-only">Value {i + 1}</span>&nbsp;<input name={`f${i + 1}v`} defaultValue={fl(i).value} list="report-values" placeholder="Value, a date (YYYY-MM-DD) or a number of days" /></label>
            </div>
          ))}
          <datalist id="report-values">{choices.map((c) => <option key={c} value={c} />)}</datalist>
          <p className="small mut" style={{ margin: 0 }}>A condition that doesn&apos;t fit its column (a date condition on a name, say) is left out, and the summary above the results says which filters were used.</p>
        </fieldset>
        <div className="row">
          <label className="f">Sort by<KeyedSelect name="sort" defaultValue={spec.sort}><option value="">The usual order</option>{src.columns.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</KeyedSelect></label>
          <label className="f">Direction<KeyedSelect name="dir" defaultValue={spec.dir}><option value="asc">A to Z, oldest first, lowest first</option><option value="desc">Z to A, newest first, highest first</option></KeyedSelect></label>
          <button className="pri auto" style={{ marginBottom: 10 }}>Show report</button>
        </div>
      </form>

      {result && (
        <>
          <div className="card tight" id="result">
            <div className="row" style={{ padding: "12px 16px 0", alignItems: "baseline" }}>
              <div style={{ flex: 1 }}><h2 style={{ margin: 0 }}>{describe(spec)}</h2>
                <div className="small mut">{result.more ? `The first ${PREVIEW_ROWS} ${src.noun}s are shown; the download has up to ${EXPORT_ROWS.toLocaleString("en-US")}.` : `${result.rows.length} ${src.noun}${result.rows.length === 1 ? "" : "s"}.`} Only systems you can open are included{src.id !== "systems" ? ", and decommissioned systems are left out" : ""}.</div></div>
              <a className="btn auto" href={`/api/reports?${params}`}>Download CSV</a>
            </div>
            {result.rows.length === 0 ? <p className="small" style={{ padding: "0 16px" }}>Nothing matches. Remove a filter or widen one.</p> : (
              <div className="tw"><table className="small">
                <thead><tr>{result.columns.map((c) => <th key={c.key} scope="col" className={c.type === "number" ? "num" : undefined}>{c.label}</th>)}</tr></thead>
                <tbody>{result.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={result.columns[j].type === "number" ? "num" : undefined}>{v ?? ""}</td>)}</tr>)}</tbody>
              </table></div>
            )}
          </div>

          <form action={saveViewAction} className="card row" style={{ alignItems: "end" }} id="save">
            <Back to={`/reports?${params}`} /><Hidden name="spec" value={JSON.stringify(spec)} />
            <label className="f" style={{ flex: 2 }}>Save as a view<input name="name" required maxLength={120} defaultValue={view?.mine ? view.name : ""} placeholder="Overdue High POA&M items" /></label>
            <label className="chk" style={{ marginBottom: 14 }}><input type="checkbox" name="shared" defaultChecked={!!view?.shared} /> Share with everyone (each person sees only the systems they can open)</label>
            {view?.mine ? <>
              <button className="auto" name="view_id" value={view.id} style={{ marginBottom: 10 }}>Save changes</button>
              <button className="auto" name="view_id" value="" style={{ marginBottom: 10 }}>Save as a new view</button>
            </> : <button className="auto" style={{ marginBottom: 10 }}>Save view</button>}
          </form>
        </>
      )}
    </>
  );
}
