import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { get, q } from "@/lib/db";
import { portfolio } from "@/lib/portfolio";
import { myQueue } from "@/lib/systems";
import { directiveList, reportState, canManageDirectives } from "@/lib/directives";
import { STEPS, WORKFLOWS } from "@/lib/rmf";
import { Chip, Kpi, Bar, fmtDate } from "@/components/ui";

import { certsAcross, EXPIRY_URGENT_DAYS } from "@/lib/certs";
import { facilitiesAcross } from "@/lib/facility";
import { allPersonnel, disabledPersonnel } from "@/lib/personnel";
import { openAssessmentsFor, myRequirements, assessmentsToReview } from "@/lib/profile-assess";
import { libraryWaitingOn } from "@/lib/lib-evidence";
import { applicability, stateOf as applicabilityStateOf, reassessRows } from "@/lib/applicability";
import { hasRole } from "@/lib/auth";
import { enabledModules } from "@/lib/modules";
import { moduleAttention } from "@/lib/attention";
import { canViewPosture, expectedPicture, dutyPicture, latestPostureReports, reportedDirectives, ourOpenDirectives, pullsFromHere } from "@/lib/posture-report";
export const metadata = { title: "Dashboard" };

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  // Getting started, for administrators of a new installation: until it has a system and a second account.
  const start = u.is_admin ? {
    systems: get<{ n: number }>("SELECT COUNT(*) AS n FROM systems")!.n, users: get<{ n: number }>("SELECT COUNT(*) AS n FROM users")!.n,
    requests: get<{ n: number }>("SELECT COUNT(*) AS n FROM account_requests WHERE status = 'Pending'")!.n, kev: get<{ n: number }>("SELECT COUNT(*) AS n FROM kev_catalog")!.n,
  } : null;
  const showStart = !!start && (sp.welcome === "1" || start.systems === 0 || start.users < 2);
  // People in their first two weeks get a pointer to the first-week guide for their role.
  const isNew = !showStart && !!(await q.get<{ n: number }>("SELECT 1 AS n FROM users WHERE id = ? AND created_at >= datetime('now', '-14 days')", u.id));
  // Sections of turned-off modules don't show.
  const mods = enabledModules();
  const rows = portfolio(u);
  const live = rows.filter((r) => !r.s.disposed_at);
  const queue = myQueue(u.id, !!u.is_admin);
  const authorized = live.filter((r) => ["ATO", "ATO with Conditions", "IATT"].includes(r.s.ato_status) && (r.atoDays ?? 1) >= 0).length;
  const expiring = live.filter((r) => r.atoDays != null && r.atoDays <= 90);
  const poamOpen = live.reduce((a, r) => a + r.st.poamOpen, 0), poamLate = live.reduce((a, r) => a + r.st.poamLate, 0);
  // Open directives where one of the user's systems is overdue, unacknowledged or due within a week (SI-5).
  const allDirs = mods.has("directives") ? directiveList(u) : [];
  const dirs = allDirs.filter((d) => d.status !== "Closed" && d.sum.overdue + d.sum.notAcknowledged + d.sum.dueSoon > 0);
  // Compliance reports to issuers that are overdue: for those who record directives.
  // PKI certificates expired or within the urgent window, and facilities needing attention, on the user's systems.
  const certsDue = !mods.has("pki") ? [] : certsAcross(u).filter((x) => x.k.daysLeft !== null && x.k.daysLeft <= EXPIRY_URGENT_DAYS);
  const facsDue = !mods.has("facilities") ? [] : facilitiesAcross(u).filter((x) => x.k.tone !== "ok");
  // The org-wide module pages with systems their "Need attention" filter would show, for modules that are on.
  const attn = moduleAttention(u, mods).filter((x) => x.n > 0);
  // Administrators keep personnel records: counts only.
  const ps = !!u.is_admin && mods.has("personnel") ? allPersonnel() : [];
  const psShort = ps.filter((p) => p.highest && p.check.tone === "bad").length, psLeavers = !!u.is_admin && mods.has("personnel") ? disabledPersonnel().length : 0;
  // Open here, though the organization above closed or rescinded it: for those who record directives.
  const closedAbove = canManageDirectives(u) ? allDirs.filter((d) => d.status !== "Closed" && d.closed_above_at) : [];
  const lateReports = canManageDirectives(u) ? allDirs.filter((d) => reportState(d, new Date().toISOString().slice(0, 10))?.state === "Overdue") : [];
  const fwOpen = openAssessmentsFor(u), toReview = assessmentsToReview(u), myLate = myRequirements(u).filter((r) => r.state === "Late" || r.state === "Due soon"), libWait = libraryWaitingOn(u);
  const unassessed = applicability(u).filter((d) => applicabilityStateOf(d).label === "No assessment yet" || applicabilityStateOf(d).label === "Review overdue");
  const reassess = reassessRows().filter((r) => (r.system_id ? hasRole(u, r.system_id, ["ISSM", "SCA"]) : !!u.is_admin));
  // Organizations expected to report posture whose report is late or was never sent: for those who see reported posture.
  const postureLate = canViewPosture(u) ? expectedPicture().rows.filter((r) => r.state === "Overdue" || r.state === "Never reported") : [];
  // This organization's own report to the organization above, when it is due soon, late or never produced: for administrators.
  // Directives on which an organization below is behind (not met, overdue, not acknowledged, or an open one here it never recorded).
  const dirBehind = canViewPosture(u) ? reportedDirectives(latestPostureReports().map((o) => o.latest), ourOpenDirectives()).directives.filter((x) => x.behind > 0) : [];
  // Organizations below whose RAMP stopped pulling from here (an active account with no read for two days).
  const pullsStopped = u.is_admin ? pullsFromHere().filter((p) => p.late && p.active) : [];
  const duty = u.is_admin ? dutyPicture() : null, dutyDue = duty && duty.state !== "On time" ? duty : null;
  const showFw = mods.has("profiles") && (reassess.length > 0 || fwOpen.length > 0 || toReview.length > 0 || myLate.length > 0 || libWait.mappings.length + libWait.evidence.length > 0 || unassessed.length > 0);
  return (
    <>
      <div className="head">
        <div><h1>Dashboard</h1><div className="sub">Authorization posture across your systems</div></div>
        <div className="actions"><Link className="btn" href="/portfolio">Portfolio report</Link><Link className="btn pri" href="/systems/new">Register a system</Link></div>
      </div>
      {showStart && start && <div className="card">
        <h2>{sp.welcome === "1" ? "Setup is done. Here's what to do next" : "Getting started"}</h2>
        <ol className="small" style={{ paddingLeft: 18, margin: 0 }}>
          <li><Link href="/admin/settings">Review the settings</Link>: the sign-in notice, rules of behavior, session limits and, if connected, the outbound hosts allowed.</li>
          <li>{start.users > 1 ? <span className="mut">Accounts: {start.users} so far. </span> : null}<Link href="/admin/users">Add people</Link>: create accounts, import a roster, or approve requests from the sign-in page{start.requests ? ` (${start.requests} waiting)` : ""}.</li>
          <li>{start.systems ? <span className="mut">Systems: {start.systems} registered. </span> : null}<Link href="/systems/new">Register your first system</Link>, then work through its RMF steps from Prepare.</li>
          <li>{start.kev ? <span className="mut">KEV catalog loaded. </span> : null}<Link href="/admin/settings#kev">Load reference data</Link>: the CISA KEV catalog, and the FedRAMP Marketplace data if you use FedRAMP cloud services.</li>
        </ol>
        <p className="small mut" style={{ marginBottom: 0 }}>This card goes away once there is a system and a second account. New people can start from the <Link href="/help/start">first-week guide</Link> for their role.</p>
      </div>}
      {isNew && <div className="card">
        <h2>New to RAMP?</h2>
        <p className="small" style={{ marginBottom: 0 }}>The <Link href="/help/start">first-week guide</Link> lists what to do first in your role, with the page for each step. <Link href="/help">Help</Link> in the sidebar has the whole manual, and each page links to its own topic.</p>
      </div>}
      <div className="grid g4">
        <Kpi l="Systems" v={live.length} h={`${rows.length - live.length} decommissioned`} />
        <Kpi l="Authorized" v={authorized} h={`${live.length - authorized} not currently authorized`} />
        <Kpi l="ATOs expiring ≤ 90 days" v={expiring.length} h={expiring.slice(0, 3).map((r) => r.s.acronym || r.s.name).join(", ") || "None"} />
        <Kpi l="Open POA&M items" v={poamOpen} h={`${poamLate} past scheduled completion`} />
      </div>
      {queue.length > 0 && (
        <div className="card">
          <h2>Waiting on you</h2>
          <table><tbody>{queue.map((w) => (
            <tr key={w.id}><td><Link href={`/systems/${w.system_id}/approvals#w${w.id}`}>{WORKFLOWS[w.kind]?.name}</Link></td><td>{w.system_name}</td><td className="mut">submitted {fmtDate(w.submitted_at)}</td><td><Chip v={WORKFLOWS[w.kind]?.stages[w.stage]} tone="info" /></td></tr>
          ))}</tbody></table>
        </div>
      )}
      {lateReports.length > 0 && (
        <div className="flash err" role="status">Compliance report{lateReports.length === 1 ? "" : "s"} overdue to the issuer: {lateReports.map((d, i) => <span key={d.id}>{i > 0 && ", "}<Link href={`/directives/${d.id}#report`}>{d.number}</Link></span>)}.</div>
      )}
      {closedAbove.length > 0 && (
        <div className="flash" role="status">Closed by the organization above, still open here: {closedAbove.slice(0, 5).map((d, i) => <span key={d.id}>{i > 0 && ", "}<Link href={`/directives/${d.id}#close`}>{d.number}</Link></span>)}{closedAbove.length > 5 ? ` and ${closedAbove.length - 5} more` : ""}. Close each once your systems are done, or now if it was rescinded.</div>
      )}
      {(postureLate.length > 0 || dutyDue || dirBehind.length > 0 || pullsStopped.length > 0) && (
        <div className="card">
          <h2>Reported posture</h2>
          {dutyDue && <p className="small" style={{ margin: postureLate.length ? "0 0 6px" : 0 }}><Link href="/metrics#duty">Your posture report to {dutyDue.duty.to || "the organization above"}</Link> {dutyDue.state === "Never sent" ? `is expected every ${dutyDue.duty.every_days} days and none has been produced yet.` : dutyDue.state === "Overdue" ? `was due ${dutyDue.due}.` : `is due ${dutyDue.due}.`}</p>}
          {postureLate.length > 0 && <p className="small" style={{ margin: 0 }}><Link href="/posture-reports#expected">{postureLate.length} expected posture report{postureLate.length === 1 ? "" : "s"}</Link> late or never sent: {postureLate.slice(0, 4).map((r) => `${r.expected.organization}${r.expected.unit ? ` (${r.expected.unit})` : ""}, ${r.state === "Never reported" ? "never sent" : `due ${r.due}`}`).join("; ")}{postureLate.length > 4 ? "; …" : ""}</p>}
          {pullsStopped.length > 0 && <p className="small" style={{ margin: postureLate.length || dutyDue ? "6px 0 0" : 0 }}><Link href="/posture-reports#pulls">{pullsStopped.length === 1 ? "An organization below" : `${pullsStopped.length} organizations below`}</Link> stopped pulling targets and directives from here: {pullsStopped.slice(0, 3).map((p) => `${p.name} (last ${p.last.slice(0, 10)})`).join("; ")}{pullsStopped.length > 3 ? "; …" : ""}.</p>}
          {dirBehind.length > 0 && <p className="small" style={{ margin: postureLate.length || dutyDue || pullsStopped.length ? "6px 0 0" : 0 }}><Link href="/posture-reports/directives?show=behind">{dirBehind.length} security directive{dirBehind.length === 1 ? "" : "s"}</Link> with an organization below behind: {dirBehind.slice(0, 3).map((x) => `${x.number} (${x.behind} organization${x.behind === 1 ? "" : "s"})`).join("; ")}{dirBehind.length > 3 ? "; …" : ""}</p>}
        </div>
      )}
      {attn.length > 0 && (
        <div className="card">
          <h2>Security operations and assets</h2>
          <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
            {attn.map((x) => <li key={x.module}><Link href={x.path}>{x.label}</Link>: {x.n} of {x.of} system{x.of === 1 ? "" : "s"} need{x.n === 1 ? "s" : ""} attention</li>)}
          </ul>
        </div>
      )}
      {(certsDue.length > 0 || facsDue.length > 0 || psShort > 0 || psLeavers > 0) && (
        <div className="card">
          <h2>Certificates, facilities and personnel</h2>
          <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
            {certsDue.length > 0 && <li><Link href="/certificates">{certsDue.length} PKI certificate{certsDue.length === 1 ? "" : "s"}</Link> expired or expiring within {EXPIRY_URGENT_DAYS} days: {certsDue.slice(0, 3).map((x) => `${x.c.name} (${x.s.acronym || x.s.name})`).join(", ")}{certsDue.length > 3 ? ", …" : ""}</li>}
            {facsDue.length > 0 && <li><Link href="/facilities">{facsDue.length} facilit{facsDue.length === 1 ? "y" : "ies"}</Link> needing attention: {facsDue.slice(0, 3).map((x) => `${x.f.name} (${x.s.acronym || x.s.name})`).join(", ")}{facsDue.length > 3 ? ", …" : ""}</li>}
            {psShort > 0 && <li><Link href="/admin/personnel?show=attention">{psShort} account{psShort === 1 ? "" : "s"}</Link> on classified systems not cleared for them</li>}
            {psLeavers > 0 && <li><Link href="/admin/personnel#disabled">{psLeavers} disabled account{psLeavers === 1 ? "" : "s"}</Link> with roles, owned work or a debriefing left</li>}
          </ul>
        </div>
      )}
      {showFw && (
        <div className="card">
          <h2>Framework profiles</h2>
          {fwOpen.length > 0 && (
            <table className="small">
              <thead><tr><th scope="col">Open assessment</th><th scope="col">Scope</th><th scope="col">Readiness</th><th scope="col">Attention</th></tr></thead>
              <tbody>{fwOpen.slice(0, 6).map(({ a, sc, unraised }) => (
                <tr key={a.id}><td><Link href={`/frameworks/profiles/assessments/${a.id}`}>{a.name}</Link><div className="mut">{a.profile} {a.edition} · {a.type}</div></td>
                  <td>{a.system ?? "Organization"}{a.status === "In review" && <div><Chip v="In review" tone="warn" /></div>}</td>
                  <td>{sc.satisfied} of {sc.inScope} satisfied{sc.notAssessed ? `, ${sc.notAssessed} not assessed` : ""}<Bar parts={[{ v: sc.satisfied, cls: "ok" }, { v: sc.partial, cls: "warn" }, { v: sc.notSatisfied, cls: "bad" }, { v: sc.notAssessed }]} /></td>
                  <td>{unraised > 0 && <Chip v={`${unraised} shortfall(s) without a POA&M item`} tone="warn" />}{sc.evidenceMissing + sc.evidenceStale > 0 && <> <Chip v={`${sc.evidenceMissing + sc.evidenceStale} evidence gap(s)`} tone="warn" /></>}</td></tr>
              ))}</tbody>
            </table>
          )}
          {fwOpen.length > 6 && <p className="small" style={{ margin: "4px 0 0" }}><Link href="/frameworks/profiles">All {fwOpen.length} open assessments</Link></p>}
          <ul className="small" style={{ paddingLeft: 18, margin: "8px 0 0" }}>
            {reassess.length > 0 && <li><Link href="/frameworks/profiles/posture">{reassess.length} reassessment(s) due</Link>: {reassess.slice(0, 3).map((r) => `${r.title} for ${r.system} (${r.state === "Never assessed" ? "never assessed" : `${r.state.toLowerCase()} ${r.due}`})`).join("; ")}</li>}
            {toReview.length > 0 && <li><Link href="/approvals">{toReview.length} assessment(s) submitted for your review</Link>{toReview[0].submitted_at ? `, the oldest since ${toReview[0].submitted_at.slice(0, 10)}` : ""}</li>}
            {myLate.length > 0 && <li><Link href="/my-work">{myLate.length} assessment requirement(s) assigned to you</Link> late or due within 14 days ({myLate.filter((r) => r.state === "Late").length} late)</li>}
            {libWait.mappings.length + libWait.evidence.length > 0 && <li><Link href="/approvals">{libWait.mappings.length} mapping(s) and {libWait.evidence.length} evidence item(s)</Link> waiting for your review</li>}
            {unassessed.length > 0 && <li><Link href="/frameworks/profiles/applicability">{unassessed.length} applicability decision(s)</Link> need attention: {unassessed.slice(0, 3).map((d) => `${d.title} for ${d.system ?? d.unit ?? "the organization"} (${applicabilityStateOf(d).label.toLowerCase()})`).join("; ")}</li>}
          </ul>
        </div>
      )}
      {dirs.length > 0 && (
        <div className="card">
          <h2>Security directives needing attention</h2>
          <table>
            <thead className="sr-only"><tr><th scope="col">Directive</th><th scope="col">Comply by</th><th scope="col">Done</th><th scope="col">Attention</th></tr></thead>
            <tbody>{dirs.slice(0, 6).map((d) => (
              <tr key={d.id}>
                <td><Link href={`/directives/${d.id}`}>{d.number}</Link> <span className="small">{d.title}</span></td>
                <td className="small nowrap">comply by {d.comply_due ?? "—"}</td>
                <td className="small nowrap">{d.sum.done} of {d.sum.systems} done</td>
                <td>{d.sum.overdue > 0 && <Chip v={`${d.sum.overdue} overdue`} tone="bad" />} {d.sum.notAcknowledged > 0 && <Chip v={`${d.sum.notAcknowledged} not acknowledged`} tone="bad" />} {d.sum.dueSoon > 0 && <Chip v={`${d.sum.dueSoon} due within a week`} tone="warn" />}</td>
              </tr>
            ))}</tbody>
          </table>
          {dirs.length > 6 && <p className="small" style={{ marginBottom: 0 }}><Link href="/directives">All {dirs.length} directives needing attention</Link></p>}
        </div>
      )}
      <div className="card tight">
        <h2>Systems</h2>
        {rows.length === 0 ? <div className="empty">{u.is_admin ? <>No systems yet. <Link href="/systems/new">Register the first system</Link> to start the RMF.</> : <>You don&apos;t hold a role on any system yet. <Link href="/access">Request access</Link>.</>}</div> : (
          <div className="tw"><table>
            <thead><tr><th scope="col">System</th><th scope="col">RMF step</th><th scope="col">Impact</th><th scope="col">Authorization</th><th scope="col">Expires</th><th scope="col">Implemented</th><th scope="col">Assessed</th><th scope="col" className="num">Open POA&amp;M</th>{mods.has("zerotrust") && <th scope="col" className="num">ZT Target</th>}<th scope="col" className="num">A.U.D.I.T.</th><th scope="col">Frameworks</th></tr></thead>
            <tbody>{rows.map(({ s, st, impact, atoDays, ztTarget, auditPct, auditAge, fws }) => (
              <tr key={s.id}>
                <td><Link href={`/systems/${s.id}`}><b>{s.name}</b></Link>{s.acronym && <span className="mut"> ({s.acronym})</span>}{!!s.is_ccp && <> <Chip v="CCP" tone="info" /></>}</td>
                <td>{s.disposed_at ? <Chip v="Disposed" /> : STEPS.find((x) => x.id === s.current_step)?.name}</td>
                <td><Chip v={impact ?? "Not categorized"} tone={impact ? undefined : ""} /></td>
                <td><Chip v={atoDays != null && atoDays < 0 ? "Expired" : s.ato_status} /></td>
                <td className="nowrap">{fmtDate(s.ato_expiration)}{atoDays != null && atoDays >= 0 && atoDays <= 90 && <span className="chip warn" style={{ marginLeft: 6 }}>{atoDays}d</span>}</td>
                <td style={{ minWidth: 110 }}>{st.total ? <>{st.implPct}%<Bar parts={[{ v: st.implPct, cls: "ok" }, { v: 100 - st.implPct }]} /></> : <span className="mut">No baseline</span>}</td>
                <td style={{ minWidth: 110 }}>{st.total ? <>{st.assessPct}%<Bar parts={[{ v: st.satisfied, cls: "ok" }, { v: st.ots, cls: "bad" }, { v: st.notAssessed }]} /></> : "—"}</td>
                <td className="num">{st.poamOpen}{st.poamLate > 0 && <span className="chip bad" style={{ marginLeft: 6 }}>{st.poamLate} late</span>}</td>
                {mods.has("zerotrust") && <td className="num">{ztTarget == null ? "—" : `${ztTarget}%`}</td>}
                <td className="num">{auditPct == null ? "—" : <span title={`Oldest snapshot ${auditAge} days old`}>{auditPct}%{auditAge != null && auditAge > 30 && <span className="chip warn" style={{ marginLeft: 6 }}>stale</span>}</span>}</td>
                <td>{fws.length ? fws.map((x) => <span key={x.target} title={`${x.t.label}: ${x.standing.detail}`}><Chip v={`${x.t.short}: ${x.standing.state}`} tone={x.standing.tone} />{" "}</span>) : <span className="mut small">RMF only</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
