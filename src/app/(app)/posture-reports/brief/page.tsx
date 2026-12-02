import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { canViewPosture, latestPostureReports, combine, figure, freshness, postureTargets, targetChecks, checkTarget, remarkOn, expectedPicture, worseSince, reportedDirectives, ourOpenDirectives, POSTURE_OLD_DAYS, POSTURE_STALE_DAYS, type PostureMetric } from "@/lib/posture-report";
import { PrintButton } from "@/components/PrintButton";
import { Chip } from "@/components/ui";

export const metadata = { title: "Posture briefing" };
export const dynamic = "force-dynamic";

const share = (m: PostureMetric | null) => (!m ? "—" : m.of !== undefined ? `${m.value} of ${m.of}${m.of ? ` (${Math.round((m.value / m.of) * 100)}%)` : ""}` : String(m.value));
const KEYS: [string, string][] = [["authorized", "Current authorization"], ["expired", "Expired"], ["poam_late", "Late POA&M"], ["cat1_open", "CAT I open"], ["kev_overdue", "KEV past due"]];

/**
 * Reported posture as a printable briefing for leadership: where reporting stands, each organization's latest figures and
 * the targets they miss, and the combined figures against the targets. The figures are each organization's own, as reported.
 */
export default async function PostureBriefing() {
  const u = await requireUser();
  if (!canViewPosture(u)) notFound();
  const now = new Date(), today = now.toISOString().slice(0, 10);
  const orgs = latestPostureReports();
  const fresh = orgs.map((o) => freshness(o.latest.as_of, today));
  const targets = postureTargets(), hasTargets = Object.keys(targets).length > 0;
  const judged = orgs.map((o) => targetChecks(o.latest.report, targets));
  const combined = combine(orgs.map((o) => o.latest.report));
  const exp = expectedPicture(today);
  const late = exp.rows.filter((r) => r.state === "Overdue" || r.state === "Never reported");
  const red = orgs.reduce((a, o) => a + o.latest.report.attention.red, 0);
  const systems = orgs.reduce((a, o) => a + o.latest.report.systems_count, 0);
  const missing = judged.filter((j) => j.missed.length).length;
  const worse = worseSince(orgs);
  const dirBehind = reportedDirectives(orgs.map((o) => o.latest), ourOpenDirectives()).directives.filter((x) => x.behind > 0);
  const combinedMissed = combined.flatMap((g) => g.metrics).map((m) => checkTarget(m, targets)).filter((c) => c && !c.met);
  return (
    <div style={{ maxWidth: 1000 }}>
      <p className="small noprint"><Link href="/posture-reports">← Reported posture</Link> <span style={{ float: "right" }}><PrintButton /></span></p>
      <h1>Posture briefing</h1>
      <p><b>{getSetting("org_name") || "This organization"}</b> · as of {now.toISOString().slice(0, 16).replace("T", " ")} UTC · prepared by {u.display_name}</p>

      <h2>Summary</h2>
      {orgs.length === 0 ? <p>No posture reports have been received.</p> : (
        <ul>
          <li>{orgs.length} organization{orgs.length === 1 ? "" : "s"} reporting, covering {systems} system{systems === 1 ? "" : "s"}: {fresh.filter((f) => f.state === "Current").length} current, {fresh.filter((f) => f.state === "Old").length} old (over {POSTURE_OLD_DAYS} days), {fresh.filter((f) => f.state === "Stale").length} stale (over {POSTURE_STALE_DAYS} days).</li>
          <li>{red ? `${red} red item${red === 1 ? "" : "s"} needing attention now, on ${orgs.reduce((a, o) => a + o.latest.report.attention.systems_red, 0)} system(s), across ${orgs.filter((o) => o.latest.report.attention.red).length} organization(s).` : "No red items reported."}</li>
          {hasTargets && <li>{missing ? `${missing} of ${orgs.length} organization${orgs.length === 1 ? "" : "s"} ${missing === 1 ? "misses" : "miss"} at least one target.` : "Every organization meets the targets that apply to it."}{combinedMissed.length ? ` Combined, ${combinedMissed.length} target${combinedMissed.length === 1 ? " is" : "s are"} missed: ${combinedMissed.map((c) => `${c!.label} (${c!.actual}${c!.share ? "%" : ""}, target ${c!.text})`).join("; ")}.` : " Combined, every target is met."}</li>}
          {exp.rows.length > 0 && <li>{late.length ? `${late.length} expected report${late.length === 1 ? " is" : "s are"} late or never sent: ${late.map((r) => `${r.expected.organization}${r.expected.unit ? ` (${r.expected.unit})` : ""}`).join("; ")}.` : `Every one of the ${exp.rows.length} expected reports is in.`}</li>}
          {worse.length > 0 && <li>{worse.length} organization{worse.length === 1 ? "" : "s"} reported figures worse than in {worse.length === 1 ? "its" : "their"} previous report: {worse.slice(0, 4).map((w) => `${w.organization} (${w.worse.length})`).join("; ")}{worse.length > 4 ? "; …" : ""}.</li>}
          {dirBehind.length > 0 && <li>{dirBehind.length} security directive{dirBehind.length === 1 ? " has" : "s have"} an organization behind: {dirBehind.slice(0, 4).map((x) => `${x.number} (${x.behind})`).join("; ")}{dirBehind.length > 4 ? "; …" : ""}.</li>}
        </ul>)}

      {worse.length > 0 && <>
        <h2>Worse since the previous report</h2>
        <div className="tx"><table className="small">
          <thead><tr><th scope="col">Organization</th><th scope="col">Reports</th><th scope="col">Figures worse (largest change first)</th><th scope="col" className="num">Better</th></tr></thead>
          <tbody>{worse.map((w) => (
            <tr key={w.report_id}><td>{w.organization}{w.unit && <div className="mut">{w.unit}</div>}</td><td className="nowrap">{w.since.slice(0, 10)} to {w.as_of.slice(0, 10)}</td>
              <td>{w.worse.map((m) => `${m.label} ${m.text}`).join("; ")}</td><td className="num">{w.better}</td></tr>))}</tbody>
        </table></div></>}

      {dirBehind.length > 0 && <>
        <h2>Security directives with an organization behind</h2>
        <div className="tx"><table className="small">
          <thead><tr><th scope="col">Directive</th><th scope="col">Comply by</th><th scope="col">Organizations behind</th></tr></thead>
          <tbody>{dirBehind.map((x) => (
            <tr key={x.key}><td><b>{x.number}</b>{x.title && ` ${x.title}`}{x.issuer && <div className="mut">{x.issuer}</div>}</td><td className="nowrap">{x.comply_due ?? "—"}</td>
              <td>{x.orgs.filter((o) => ["Not met", "Overdue", "Not acknowledged", "Not recorded"].includes(o.st.state)).map((o) => `${o.organization}${o.unit ? ` (${o.unit})` : ""}: ${o.st.state.toLowerCase()}`).join("; ")}</td></tr>))}</tbody>
        </table></div></>}

      {exp.rows.length > 0 && <>
        <h2>Expected reports</h2>
        <div className="tx"><table className="small">
          <thead><tr><th scope="col">Organization</th><th scope="col">Every</th><th scope="col">Latest report</th><th scope="col">Next due</th><th scope="col">State</th></tr></thead>
          <tbody>{exp.rows.map((r) => <tr key={r.expected.id}><td>{r.expected.organization}{r.expected.unit && ` · ${r.expected.unit}`}</td><td>{r.expected.every_days} days</td><td>{r.last?.as_of.slice(0, 10) ?? "none"}</td><td>{r.due ?? "—"}</td><td><Chip v={r.state} tone={r.tone} /></td></tr>)}</tbody>
        </table></div></>}

      {orgs.length > 0 && <>
        <h2>Each organization&apos;s latest report</h2>
        <div className="tx"><table className="small">
          <thead><tr><th scope="col">Organization</th><th scope="col">As of</th><th scope="col" className="num">Systems</th>{KEYS.map(([, l]) => <th scope="col" key={l} className="num">{l}</th>)}<th scope="col" className="num">Red</th>{hasTargets && <th scope="col">Targets missed</th>}</tr></thead>
          <tbody>{orgs.map((o, i) => (
            <tr key={o.latest.id}>
              <td>{o.latest.organization}{o.latest.unit && <div className="mut">{o.latest.unit}</div>}{o.latest.came_through && <div className="mut">through {o.latest.came_through}</div>}</td>
              <td className="nowrap">{o.latest.as_of.slice(0, 10)}<div className="mut">{fresh[i].state}, {fresh[i].days} d</div></td>
              <td className="num">{o.latest.report.systems_count}</td>
              {KEYS.map(([k]) => <td key={k} className="num">{share(figure(o.latest.report, k))}</td>)}
              <td className="num">{o.latest.report.attention.red}</td>
              {hasTargets && <td>{!judged[i].checks.length ? "none apply" : judged[i].missed.length ? judged[i].missed.map((c) => { const why = remarkOn(o.latest.report, c.key); return `${c.label} (${c.actual}${c.share ? "%" : ""}, target ${c.text})${why ? `: "${why}"` : ""}`; }).join("; ") : `none of ${judged[i].checks.length}`}</td>}
            </tr>))}</tbody>
        </table></div>

        {orgs.some((o) => o.latest.report.remarks?.statement) && <>
          <h2>Statements from the organizations</h2>
          {orgs.filter((o) => o.latest.report.remarks?.statement).map((o) => <p key={o.latest.id} className="small" style={{ whiteSpace: "pre-wrap" }}><b>{o.latest.organization}{o.latest.unit ? ` (${o.latest.unit})` : ""}:</b> {o.latest.report.remarks!.statement}</p>)}
        </>}

        <h2>Combined figures</h2>
        <p className="small">Added across each organization&apos;s latest report; a figure counts only the reports that carry it.</p>
        {combined.map((g) => (
          <div key={g.title} className="tx"><table className="small">
            <thead><tr><th scope="col">{g.title}</th><th scope="col" className="num">Combined</th><th scope="col" className="num">Reports</th>{hasTargets && <th scope="col">Target</th>}</tr></thead>
            <tbody>{g.metrics.map((m) => { const k = checkTarget(m, targets); return (
              <tr key={m.key}><th scope="row" style={{ fontWeight: 400 }}>{m.label}</th><td className="num">{share(m)}</td><td className="num">{m.reports} of {orgs.length}</td>
                {hasTargets && <td>{k ? `${k.met ? "Met" : "Missed"}: ${k.text}` : ""}</td>}</tr>); })}</tbody>
          </table></div>))}
      </>}
      <p className="small mut">Each figure is as its organization reported it, checked against the report&apos;s SHA-256 checksum on receipt; the checksum shows a file wasn&apos;t changed after it was produced, not who produced it. RAMP records reported posture; the authoritative records stay in each organization&apos;s systems of record.</p>
    </div>
  );
}
