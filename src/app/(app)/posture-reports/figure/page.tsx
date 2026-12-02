import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { canViewPosture, latestPostureReports, postureTargets, figureRanking, figureChoices, freshness, targetText, postureHistory, figureTrend, TREND_POINTS } from "@/lib/posture-report";
import { Chip, KeyedSelect, Sparkline } from "@/components/ui";

export const metadata = { title: "Compare a figure" };
export const dynamic = "force-dynamic";

/** One figure across every organization's latest report, worst first, with change, target and the organization's remark. */
export default async function CompareFigure({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  if (!canViewPosture(u)) notFound();
  const sp = await searchParams;
  const orgs = latestPostureReports(), today = new Date().toISOString().slice(0, 10);
  const choices = figureChoices(orgs.map((o) => o.latest.report));
  const key = /^[a-z0-9_]{1,60}$/.test(sp.key ?? "") ? sp.key : choices[0]?.metrics[0]?.key ?? "";
  const targets = postureTargets();
  const r = key ? figureRanking(orgs, key, targets) : null;
  const target = r && targets[key] !== undefined && r.better ? targetText({ better: r.better, ...(r.share ? { of: 1 } : {}) }, targets[key]) : null;
  const withIt = r?.rows.filter((x) => x.m) ?? [];
  const byId = new Map(orgs.map((o) => [o.latest.id, o.latest]));
  const fmt = (l: number) => (r?.share ? `${l}%` : String(l));
  const trends = new Map((r?.rows ?? []).map((x) => [x.report_id, figureTrend(postureHistory(byId.get(x.report_id)!), key, r!.better)]));
  return (
    <div style={{ maxWidth: 1100 }}>
      <p className="small"><Link href="/posture-reports">← Reported posture</Link></p>
      <div className="head"><div><h1>Compare a figure</h1>
        <div className="sub">One figure from each organization&apos;s latest report, side by side, {r?.better === "up" ? "lowest first, since higher is better" : r?.better === "down" ? "highest first, since lower is better" : "largest first"}.</div></div></div>
      {!choices.length ? <p className="mut">No posture reports have been received.</p> : <>
        <form method="get" className="card actions noprint" aria-label="Choose a figure">
          <label className="small" style={{ flex: 1 }}>Figure <KeyedSelect name="key" defaultValue={key}>
            {choices.map((g) => <optgroup key={g.title} label={g.title}>{g.metrics.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</optgroup>)}
          </KeyedSelect></label>
          <button className="sm">Compare</button>
        </form>
        {r && !r.found ? <p className="mut">No organization&apos;s latest report carries that figure.</p> : r && (
          <section className="card tight" aria-labelledby="h-fig">
            <h2 id="h-fig" style={{ padding: "10px 12px 0" }}>{r.label}</h2>
            <p className="small mut" style={{ padding: "0 12px", margin: 0 }}>{r.group}. {withIt.length} of {r.rows.length} organization{r.rows.length === 1 ? "" : "s"} report it{target ? `; target ${target}` : ""}{withIt.length && r.better && target ? `; ${withIt.filter((x) => x.check && !x.check.met).length} miss it` : ""}.</p>
            <div className="tw"><table className="small">
              <thead><tr><th scope="col">Organization</th><th scope="col">As of</th><th scope="col" className="num">{r.share ? "Share" : "Count"}</th>{r.share && <th scope="col" className="num">Of</th>}<th scope="col" className="num">Change</th><th scope="col">Trend <span className="mut" style={{ fontWeight: 400 }}>(last {TREND_POINTS} reports)</span></th>{target && <th scope="col">Target</th>}<th scope="col">Remark</th></tr></thead>
              <tbody>{r.rows.map((x) => { const f = freshness(x.as_of, today); return (
                <tr key={x.report_id}>
                  <td><Link href={`/posture-reports/${x.report_id}`}>{x.organization}</Link>{x.unit && <div className="mut">{x.unit}</div>}</td>
                  <td className="nowrap">{x.as_of.slice(0, 10)} <Chip v={f.state} tone={f.tone} /></td>
                  {!x.m ? <td className="mut" colSpan={r.share ? 2 : 1}>not reported (module off there)</td> : <>
                    <td className="num"><b>{x.level === null ? "n/a" : r.share ? `${x.level}%` : x.level}</b></td>
                    {r.share && <td className="num nowrap">{x.m.value} of {x.m.of}</td>}</>}
                  <td className="num nowrap" style={{ color: x.change?.tone === "ok" ? "var(--ok)" : x.change?.tone === "bad" ? "var(--bad)" : undefined }}>{x.change?.text ?? "—"}</td>
                  <td className="nowrap">{(() => { const tr = trends.get(x.report_id)!; return tr.points.length < 2 ? <span className="mut">{tr.points.length ? "one report" : "—"}</span> : <>
                    <Sparkline points={tr.points} label={`${r.label}, ${x.organization}: ${tr.points.map((p) => `${p.as_of} ${fmt(p.level)}`).join("; ")}`} /> <Chip v={tr.word!} tone={tr.tone} />
                    <div className="mut">{fmt(tr.points[0].level)} on {tr.points[0].as_of} to {fmt(tr.points[tr.points.length - 1].level)}</div></>; })()}</td>
                  {target && <td>{x.check ? <Chip v={x.check.met ? "Met" : "Missed"} tone={x.check.met ? "ok" : "bad"} /> : ""}</td>}
                  <td style={{ whiteSpace: "pre-wrap" }}>{x.remark ?? ""}</td>
                </tr>); })}</tbody>
            </table></div>
          </section>)}
      </>}
    </div>
  );
}
