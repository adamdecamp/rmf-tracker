import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { canViewPosture, latestPostureReports, reportedDirectives, filterDirectives, ourOpenDirectives, DIRECTIVE_SHOWS, type DirectiveShow } from "@/lib/posture-report";
import { Chip, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Reported directives" };
export const dynamic = "force-dynamic";

/**
 * Every security directive (TASKORD, CISA directive) the organizations below reported, from the latest report of each
 * that included its directives, with where each organization stands, so headquarters sees who is behind on which order.
 * An open directive passed on from here also shows the reporting organizations that never recorded it.
 */
export default async function ReportedDirectives({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  if (!canViewPosture(u)) notFound();
  const sp = await searchParams;
  const show = (DIRECTIVE_SHOWS.find(([k]) => k === sp.show)?.[0] ?? "all") as DirectiveShow, q = (sp.q ?? "").slice(0, 100);
  const latest = latestPostureReports().map((o) => o.latest);
  const { directives, without } = reportedDirectives(latest, ourOpenDirectives());
  const reporting = without.length < latest.length;
  const shown = filterDirectives(directives, show, q);
  const qs = new URLSearchParams(Object.entries({ show: show === "all" ? "" : show, q }).filter(([, v]) => v)).toString();
  return (
    <>
      <p className="small"><Link href="/posture-reports">← Reported posture</Link></p>
      <div className="head"><div><h1>Reported directives</h1>
        <div className="sub">Where each organization&apos;s systems stand on each security directive, from the latest posture report of each organization that included its directives, organizations behind first.</div></div>
        {directives.length > 0 && <a className="btn" href={`/api/posture-reports/directives${qs ? `?${qs}` : ""}`}>Download CSV</a>}</div>
      {without.length > 0 && <div className="note small"><b>No directives</b> in the latest report from {without.join("; ")}. Ask them to tick &ldquo;Include where your systems stand on each security directive&rdquo; when they download it, or set it on their reporting source.</div>}
      <form method="get" className="card actions noprint" aria-label="Filter reported directives">
        <label className="small">Show <KeyedSelect name="show" defaultValue={show}>{DIRECTIVE_SHOWS.map(([k, l]) => <option key={k} value={k}>{l} ({filterDirectives(directives, k).length})</option>)}</KeyedSelect></label>
        <label className="small">Search <input name="q" defaultValue={q} maxLength={100} placeholder="Number, title, issuer or organization" /></label>
        <button className="sm">Show</button>
      </form>
      {!directives.length ? <p className="mut">{reporting ? "No reported directive applies to any system yet, and none is open here." : "No received report includes directives yet."}</p>
        : !shown.length ? <p className="mut">No reported directive matches.</p>
        : shown.map((x) => (
          <section key={x.key} className="card tight" aria-labelledby={`h-d-${x.key.replace(/[^a-z0-9]+/g, "-")}`}>
            <h2 id={`h-d-${x.key.replace(/[^a-z0-9]+/g, "-")}`} style={{ padding: "10px 12px 0" }}>{x.number}{x.title && <span style={{ fontWeight: 400 }}>: {x.title}</span>}</h2>
            <p className="small mut" style={{ padding: "0 12px", margin: 0 }}>
              {[x.kind, x.issuer && `issued by ${x.issuer}`, x.comply_due && `comply by ${x.comply_due}`].filter(Boolean).join(", ")}{x.ours ? " · passed on from here" : ""}.
              {" "}{x.totals.done} of {x.totals.systems} system{x.totals.systems === 1 ? "" : "s"} done{x.totals.not_met ? `, ${x.totals.not_met} not met` : ""}{x.totals.overdue ? `, ${x.totals.overdue} overdue` : ""}.
              {" "}{x.behind ? <Chip v={`${x.behind} of ${x.orgs.length} organization${x.orgs.length === 1 ? "" : "s"} behind`} tone="bad" /> : <Chip v="No organization behind" tone="ok" />}
            </p>
            <div className="tw"><table className="small">
              <thead><tr><th scope="col">Organization</th><th scope="col">Standing</th><th scope="col" className="num">Systems</th><th scope="col" className="num">Done</th><th scope="col" className="num">Not met</th><th scope="col" className="num">Open / overdue</th><th scope="col">Reported to issuer</th></tr></thead>
              <tbody>{x.orgs.map((o) => (
                <tr key={o.report_id}>
                  <td><Link href={`/posture-reports/${o.report_id}`}>{o.organization}</Link>{o.unit && <div className="mut">{o.unit}</div>}<div className="mut nowrap">as of {o.as_of.slice(0, 10)}{o.came_through ? `, through ${o.came_through}` : ""}</div></td>
                  <td><Chip v={o.st.state} tone={o.st.tone} />{!o.d && <div className="mut">Its report lists directives, but not this one.</div>}</td>
                  {o.d ? <>
                    <td className="num">{o.d.systems}</td><td className="num">{o.d.done}</td><td className="num">{o.d.not_met}</td>
                    <td className="num">{o.d.open} / {o.d.overdue}{o.d.not_acknowledged ? <div className="mut">{o.d.not_acknowledged} not acknowledged</div> : null}</td>
                    <td className="nowrap">{o.d.reported_on ?? "—"}</td>
                  </> : <td colSpan={5} className="mut">—</td>}
                </tr>))}</tbody>
            </table></div>
          </section>))}
      <p className="small mut">Figures are as each organization reported them, over the systems its report covers; their own RAMP holds the responses. Closed directives stay in reports for a year. &ldquo;Not recorded&rdquo; means an open directive passed on from here (Security directives, Pass on) is missing from that organization&apos;s directives.</p>
    </>
  );
}
