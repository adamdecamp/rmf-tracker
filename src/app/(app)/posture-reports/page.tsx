import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { canViewPosture, latestPostureReports, signatureState, trustedKeyMap, combine, figure, freshness, change, postureTargets, targetChecks, POSTURE_OLD_DAYS, POSTURE_STALE_DAYS, worseSince, type PostureMetric } from "@/lib/posture-report";
import { postureReportAction } from "@/app/actions";
import { Back, Chip, Flash, Kpi } from "@/components/ui";
import { PostureSources } from "@/components/PostureSources";
import { PostureViewers } from "@/components/PostureViewers";
import { PostureExpected } from "@/components/PostureExpected";
import { PostureTargetsCard } from "@/components/PostureTargetsCard";
import { PostureKeys } from "@/components/PostureKeys";
import { PullsFromHere } from "@/components/PullsFromHere";

export const metadata = { title: "Reported posture" };
export const dynamic = "force-dynamic";

const share = (m: PostureMetric | null) => (!m ? "—" : m.of !== undefined ? `${m.value} of ${m.of}${m.of ? ` (${Math.round((m.value / m.of) * 100)}%)` : ""}` : String(m.value));

/** Posture received from the organizations this one oversees: each one's latest report, side by side and combined. */
export default async function ReportedPosture({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  if (!canViewPosture(u)) notFound();
  const admin = !!u.is_admin;
  const sp = await searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const orgs = latestPostureReports();
  const fresh = orgs.map((o) => freshness(o.latest.as_of, today));
  const combined = combine(orgs.map((o) => o.latest.report));
  const targets = postureTargets(), hasTargets = Object.keys(targets).length > 0;
  const judged = orgs.map((o) => targetChecks(o.latest.report, targets));
  const keys = trustedKeyMap(), signed = orgs.map((o) => signatureState(o.latest.report, keys));
  const KEYS: [string, string][] = [["authorized", "Current authorization"], ["expired", "Expired"], ["poam_late", "Late POA&M"], ["cat1_open", "CAT I open"], ["kev_overdue", "KEV past due"]];
  return (
    <>
      <div className="head"><div><h1>Reported posture</h1>
        <div className="sub">Posture reports from the organizations this one oversees, each as its organization produced it. Import the files they send (exported from their Security metrics page); every file&apos;s checksum is verified. A report is old after {POSTURE_OLD_DAYS} days and stale after {POSTURE_STALE_DAYS}.</div></div>
        <div className="actions"><Link className="btn" href="/posture-reports/systems">Reported systems</Link><Link className="btn" href="/posture-reports/directives">Reported directives</Link>{orgs.length > 0 && <Link className="btn" href="/posture-reports/figure">Compare a figure</Link>}<Link className="btn" href="/posture-reports/brief">Briefing (print)</Link>{orgs.length > 0 && <a className="btn" href="/api/posture-reports/csv">Download CSV</a>}</div></div>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Organizations reporting" v={orgs.length} h={`${orgs.reduce((a, o) => a + o.count, 0)} report(s) kept`} />
        <Kpi l="Current" v={fresh.filter((f) => f.state === "Current").length} h={`${fresh.filter((f) => f.state === "Old").length} old · ${fresh.filter((f) => f.state === "Stale").length} stale`} />
        <Kpi l="Systems reported" v={orgs.reduce((a, o) => a + o.latest.report.systems_count, 0)} h="In the latest report of each" />
        <Kpi l="Needs attention now" v={<span style={{ color: orgs.some((o) => o.latest.report.attention.red) ? "var(--bad)" : undefined }}>{orgs.reduce((a, o) => a + o.latest.report.attention.red, 0)}</span>} h={`Red items, on ${orgs.reduce((a, o) => a + o.latest.report.attention.systems_red, 0)} system(s)`} />
      </div>
      {(() => { const ws = worseSince(orgs); return ws.length > 0 && (
        <section className="card" aria-labelledby="h-worse">
          <h2 id="h-worse">Worse since the previous report</h2>
          <p className="small mut" style={{ marginTop: 0 }}>Figures that moved the wrong way, by each figure&apos;s direction, in each organization&apos;s latest report against its previous one; the largest change first.</p>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{ws.slice(0, 12).map((w) => (
            <li key={w.report_id} style={{ marginBottom: 4 }}>
              <Link href={`/posture-reports/${w.report_id}`}><b>{w.organization}</b>{w.unit ? ` (${w.unit})` : ""}</Link> <span className="mut">{w.since.slice(0, 10)} to {w.as_of.slice(0, 10)}:</span>{" "}
              {w.worse.length} worse{w.better ? `, ${w.better} better` : ""}.{" "}
              {w.worse.slice(0, 4).map((m, i) => <span key={m.key}>{i ? "; " : ""}<Link href={`/posture-reports/figure?key=${m.key}`}>{m.label}</Link> <span style={{ color: "var(--bad)" }}>{m.text}</span></span>)}{w.worse.length > 4 ? "; …" : ""}
            </li>))}</ul>
          {ws.length > 12 && <p className="small mut" style={{ marginBottom: 0 }}>And {ws.length - 12} more organization{ws.length - 12 === 1 ? "" : "s"}.</p>}
        </section>); })()}
      {admin && <form action={postureReportAction} className="card row" style={{ alignItems: "flex-end" }}>
        <Back to="/posture-reports" />
        <label className="f" style={{ flex: 2 }}>Posture report files (.json)<input type="file" name="file" accept=".json,application/json" multiple required /></label>
        <button className="pri" style={{ marginBottom: 10 }}>Import</button>
      </form>}
      <PostureExpected back="/posture-reports" admin={admin} />
      {admin && <PostureSources back="/posture-reports" />}
      <section className="card tight" aria-labelledby="h-orgs">
        <h2 id="h-orgs" style={{ padding: "10px 12px 0" }}>Latest report from each organization</h2>
        {orgs.length === 0 ? <p className="small" style={{ padding: "0 12px" }}>No reports yet. Each organization downloads its report from Security metrics (Posture report) and sends you the file.</p> : (
          <div className="tw"><table>
            <thead><tr><th scope="col">Organization</th><th scope="col">As of</th><th scope="col" className="num">Systems</th>{KEYS.map(([, l]) => <th scope="col" key={l} className="num">{l}</th>)}<th scope="col" className="num">Needs attention</th>{hasTargets && <th scope="col">Targets</th>}</tr></thead>
            <tbody>{orgs.map((o, i) => (
              <tr key={o.latest.id}>
                <td><Link href={`/posture-reports/${o.latest.id}`}><b>{o.latest.organization}</b></Link>{o.latest.unit && <div className="small mut">{o.latest.unit}</div>}{o.latest.came_through && <div className="small mut">through {o.latest.came_through}</div>}<div className="small" style={{ color: signed[i].tone === "ok" ? "var(--ok)" : signed[i].tone === "bad" ? "var(--bad)" : "var(--mut)" }}>{signed[i].state === "Trusted" ? "Signed, trusted key" : signed[i].state === "Unsigned" ? "Unsigned" : signed[i].state === "Unregistered key" ? "Signed, key not trusted yet" : `Signed with ${signed[i].registeredTo}'s key`}</div></td>
                <td className="small nowrap">{o.latest.as_of.slice(0, 10)} <Chip v={`${fresh[i].state}, ${fresh[i].days} d`} tone={fresh[i].tone} /></td>
                <td className="num">{o.latest.report.systems_count}</td>
                {KEYS.map(([k]) => { const m = figure(o.latest.report, k), c = m && o.previous ? change(m, figure(o.previous.report, k)) : null; return (
                  <td key={k} className="num small">{share(m)}{c && c.text !== "no change" && <div style={{ color: c.tone === "ok" ? "var(--ok)" : c.tone === "bad" ? "var(--bad)" : undefined }}>{c.text}</div>}</td>); })}
                <td className="num">{o.latest.report.attention.red ? <Chip v={`${o.latest.report.attention.red} red`} tone="bad" /> : <Chip v="None red" tone="ok" />}<div className="small mut">{o.latest.report.attention.amber} amber</div></td>
                {hasTargets && <td className="small">{!judged[i].checks.length ? <span className="mut">none apply</span> : judged[i].missed.length ? <><Chip v={`${judged[i].missed.length} of ${judged[i].checks.length} missed`} tone="bad" /><div className="mut">{judged[i].missed.slice(0, 3).map((c) => c.label).join("; ")}{judged[i].missed.length > 3 ? "; …" : ""}</div></> : <Chip v={`All ${judged[i].checks.length} met`} tone="ok" />}</td>}
              </tr>))}</tbody>
          </table></div>)}
      </section>
      {orgs.length > 0 && (
        <section className="card tight" aria-labelledby="h-comb">
          <h2 id="h-comb" style={{ padding: "10px 12px 0" }}>Combined, from each organization&apos;s latest report</h2>
          <p className="small mut" style={{ padding: "0 12px" }}>Figures are added across organizations; one an organization doesn&apos;t report (its module is off there) counts only the reports that have it. Choose a figure to compare it organization by organization.</p>
          {combined.map((g) => (
            <div key={g.title} className="tx"><table className="small">
              <thead><tr><th scope="col">{g.title}</th><th scope="col" className="num">Combined</th><th scope="col" className="num">Reports</th></tr></thead>
              <tbody>{g.metrics.map((m) => <tr key={m.key}><th scope="row" style={{ fontWeight: 400 }}><Link href={`/posture-reports/figure?key=${m.key}`} title="Compare this figure across organizations">{m.label}</Link></th><td className="num">{share(m)}</td><td className="num">{m.reports} of {orgs.length}</td></tr>)}</tbody>
            </table></div>))}
        </section>)}
      {orgs.length > 0 && <PostureTargetsCard back="/posture-reports" admin={admin} />}
      <PostureKeys back="/posture-reports" admin={admin} />
      {admin && <PullsFromHere />}
      {admin && <PostureViewers back="/posture-reports" />}
    </>
  );
}
