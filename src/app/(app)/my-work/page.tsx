import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { myWork } from "@/lib/assign";
import { myFrameworkItems } from "@/lib/compliance";
import { ownedConditions } from "@/lib/ato-conditions";
import { conditionState } from "@/lib/ato-conditions-core";
import { Chip, Flash, Hidden, Kpi } from "@/components/ui";
import { offeredKinds } from "@/lib/calendar";
import { apiSettings } from "@/lib/api";
import { calendarLinkAction } from "@/app/actions";

import { APPOINTMENT_LEAD_DAYS } from "@/lib/appointments-core";
import { all } from "@/lib/db";
import { roleName } from "@/lib/rmf";
import { myRequirements } from "@/lib/profile-assess";
import { portfolioAccreditation } from "@/lib/accred";
import { enabledModules } from "@/lib/modules";
import { acceptancesToRenew } from "@/lib/poam-accept";
import { acceptanceLabel, acceptanceTone } from "@/lib/poam-accept-core";
export const metadata = { title: "My work" };

const TONE: Record<string, string> = { Late: "bad", "Milestone overdue": "warn", "Due soon": "warn", "No date": "", Open: "info", "Past planned date": "bad", "Not implemented": "warn", "Assessment overdue": "bad", "Never assessed": "",
  "Exception expired": "bad", "Exception expiring": "warn", Exception: "", Verify: "info" };

export default async function MyWork({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const w = myWork(u);
  const mods = enabledModules();
  const fw = myFrameworkItems(u);
  const conds = ownedConditions(u);
  const reqs = myRequirements(u);
  const renew = acceptancesToRenew(u);
  // My own written appointments that have ended or end within 60 days.
  const appts = all<{ system_id: number; system: string; acronym: string | null; role: string; expires_on: string }>(
    "SELECT a.system_id, s.name AS system, s.acronym, a.role, a.expires_on FROM role_appointments a JOIN systems s ON s.id = a.system_id WHERE a.user_id = ? AND s.disposed_at IS NULL AND a.expires_on IS NOT NULL ORDER BY a.expires_on", u.id)
    .filter((a) => a.expires_on <= new Date(Date.now() + APPOINTMENT_LEAD_DAYS * 86_400_000).toISOString().slice(0, 10));
  const today = new Date().toISOString().slice(0, 10);
  const sys = (x: { system: string; acronym: string | null }) => x.acronym || x.system;
  // Accreditation steps due on systems where I hold a role that records them.
  const accSystems = all<{ id: number; name: string; acronym: string | null }>("SELECT DISTINCT s.id, s.name, s.acronym FROM effective_roles r JOIN systems s ON s.id = r.system_id WHERE r.user_id = ? AND r.role IN ('SO','ISSM','ISSO') AND s.disposed_at IS NULL ORDER BY s.name", u.id);
  const accDue = portfolioAccreditation(accSystems, today).flatMap((r) => r.deadlines.map((d) => ({ ...d, r }))).sort((a, b) => a.due.localeCompare(b.due));
  return (
    <>
      <div className="head"><div><h1>My work</h1><div className="sub">POA&amp;M items, security tool findings and controls you own, and evidence requests assigned to you. Reviews and approvals waiting on your role are under <Link href="/approvals">Approvals</Link>.</div></div></div>
      <div className="grid g4">
        <Kpi l="POA&M items I own" v={w.poams.length} h={`${w.poams.filter((p) => p.state === "Late").length} late · ${w.poams.filter((p) => p.state === "Due soon").length} due within 14 days`} />
        <Kpi l="Controls I own" v={w.ownedControls} h={`${w.controls.length} need attention`} />
        {mods.has("integrations") && <Kpi l="Security tool findings I own" v={w.findings.length} h={`${w.findings.filter((f) => f.state === "Late").length} late · ${w.findings.filter((f) => f.state === "Exception expiring" || f.state === "Exception expired").length} exception(s) expiring`} />}
        <Kpi l="Needs attention now" v={<span style={{ color: w.attention ? "var(--bad)" : undefined }}>{w.attention}</span>} h={`Late or due-soon items, expiring exceptions, overdue assessments, and certificates or facilities you own that need attention${w.evidence.length ? ` · ${w.evidence.length} evidence request(s) waiting` : ""}`} />
      </div>
      {mods.has("directives") && w.directives.length > 0 && (
        <section className="card tight" aria-labelledby="h-dir">
          <h2 id="h-dir" style={{ padding: "10px 12px 0" }}>Security directives awaiting my systems&apos; response</h2>
          <table>
            <thead><tr><th scope="col">System</th><th scope="col">Directive</th><th scope="col">Response</th><th scope="col">Where it stands</th></tr></thead>
            <tbody>{w.directives.map((x) => (
              <tr key={`${x.d.id}-${x.r.system_id}`}><td className="small">{x.system}</td>
                <td><Link href={`/directives/${x.d.id}?respond=${x.r.system_id}#respond`}>{x.d.number}</Link><div className="small mut">{x.d.title}</div></td>
                <td className="small">{x.r.status}</td>
                <td><Chip v={x.k.state} tone={x.k.tone || "info"} />{x.k.due && <div className="small mut">{x.k.state === "Not acknowledged" ? "acknowledge by" : "due"} {x.k.due}</div>}</td></tr>
            ))}</tbody>
          </table>
        </section>
      )}
      {accDue.length > 0 && (
        <section className="card tight" aria-labelledby="h-acc">
          <h2 id="h-acc" style={{ padding: "10px 12px 0" }}>Accreditation steps due on my systems</h2>
          <table>
            <thead><tr><th scope="col">System</th><th scope="col">Program</th><th scope="col">Step</th><th scope="col">Due</th></tr></thead>
            <tbody>{accDue.map((d) => (
              <tr key={`${d.r.system.id}-${d.r.st.program.id}-${d.item.id}`}><td className="small">{d.r.system.acronym || d.r.system.name}</td><td className="small">{d.r.st.program.name}</td>
                <td className="small"><Link href={`/systems/${d.r.system.id}/accreditation/${d.r.st.program.id}#${d.stage.id}`}>{d.item.title}</Link></td>
                <td><Chip v={`${d.overdue ? "Was due" : "Due"} ${d.due}`} tone={d.overdue ? "bad" : "warn"} /></td></tr>))}</tbody>
          </table>
        </section>
      )}
      {appts.length > 0 && (
        <section className="card tight" aria-labelledby="h-appt">
          <h2 id="h-appt" style={{ padding: "10px 12px 0" }}>My appointments ending</h2>
          <table>
            <thead><tr><th scope="col">System</th><th scope="col">Role</th><th scope="col">Appointment ends</th></tr></thead>
            <tbody>{appts.map((a, i) => (
              <tr key={i}><td className="small"><Link href={`/systems/${a.system_id}/prepare#roles`}>{a.acronym || a.system}</Link></td><td className="small">{roleName(a.role)}</td>
                <td><Chip v={a.expires_on < today ? `Ended ${a.expires_on}` : `Ends ${a.expires_on}`} tone={a.expires_on < today ? "bad" : "warn"} /></td></tr>
            ))}</tbody>
          </table>
        </section>
      )}
      {renew.length > 0 && (
        <section className="card tight" aria-labelledby="h-renew">
          <h2 id="h-renew" style={{ padding: "10px 12px 0" }}>POA&amp;M risk acceptances to renew</h2>
          <p className="small mut" style={{ padding: "0 12px" }}>Risk-accepted items on systems where you are AO or AODR whose acceptance has expired, expires within 30 days, or has no expiry. Renew with a new expiry, or send the item back for remediation.</p>
          <table>
            <thead><tr><th scope="col">System</th><th scope="col">Item</th><th scope="col">Severity</th><th scope="col">Acceptance</th></tr></thead>
            <tbody>{renew.map((r) => (
              <tr key={r.id}><td className="small">{r.acronym || r.system}</td><td><Link href={`/systems/${r.system_id}/poam/${r.id}`}>#{r.id} {r.weakness.slice(0, 140)}</Link></td><td className="small">{r.severity}</td>
                <td><Chip v={acceptanceLabel(r.state)} tone={acceptanceTone(r.state)} />{r.acceptance_expires && <div className="small mut">{r.state === "Expired" ? "expired" : "expires"} {r.acceptance_expires}</div>}</td></tr>
            ))}</tbody>
          </table>
        </section>
      )}
      {conds.length > 0 && (
        <section className="card tight" aria-labelledby="h-cond">
          <h2 id="h-cond" style={{ padding: "10px 12px 0" }}>Conditions of authorization I own</h2>
          <table>
            <thead><tr><th scope="col">System</th><th scope="col">Condition</th><th scope="col">Due</th><th scope="col">State</th></tr></thead>
            <tbody>{conds.map((c) => { const st = conditionState(c, today); return (
              <tr key={c.id}><td className="small"><Link href={`/systems/${c.system_id}/authorize#conditions`}>{c.acronym || c.system}</Link></td><td><Link href={`/systems/${c.system_id}/authorize#conditions`}>{c.text.slice(0, 140)}</Link></td><td className="small nowrap">{c.due_date ?? "—"}</td>
                <td><Chip v={st} tone={st === "Overdue" ? "bad" : st === "Due soon" || st === "No due date" ? "warn" : "info"} /></td></tr>
            ); })}</tbody>
          </table>
        </section>
      )}
      {mods.has("frameworks") && fw.length > 0 && (
        <section className="card tight" aria-labelledby="h-fw">
          <h2 id="h-fw" style={{ padding: "10px 12px 0" }}>Frameworks (SP 800-171, CMMC)</h2>
          <table>
            <thead><tr><th scope="col">System</th><th scope="col">What</th><th scope="col">State</th></tr></thead>
            <tbody>{fw.map((x, i) => (
              <tr key={i}><td className="small"><Link href={`/systems/${x.system_id}/frameworks`}>{x.acronym || x.system}</Link></td><td><Link href={x.path}>{x.title}</Link></td><td><Chip v={x.urgency} tone={x.urgency === "Overdue" ? "bad" : x.urgency === "Due soon" ? "warn" : "info"} /></td></tr>
            ))}</tbody>
          </table>
        </section>
      )}
      {mods.has("profiles") && reqs.length > 0 && (
        <section className="card tight" aria-labelledby="h-preq">
          <h2 id="h-preq" style={{ padding: "10px 12px 0" }}>Assessment requirements assigned to me</h2>
          <table>
            <thead><tr><th scope="col">Assessment</th><th scope="col">Requirement</th><th scope="col">Due</th><th scope="col">State</th></tr></thead>
            <tbody>{reqs.map((r) => (
              <tr key={`${r.assessment_id}-${r.req_ref}`}><td className="small"><Link href={`/frameworks/profiles/assessments/${r.assessment_id}?show=Assigned+to+me`}>{r.assessment}</Link><div className="mut">{r.profile} {r.edition} · {r.system ?? "Organization"}</div></td>
                <td className="mono">{r.req_ref}</td><td className="small nowrap">{r.due_date ?? "—"}</td>
                <td><Chip v={r.state === "Done" ? r.result : r.state} tone={r.state === "Late" ? "bad" : r.state === "Due soon" ? "warn" : r.state === "Done" ? "ok" : ""} /></td></tr>
            ))}</tbody>
          </table>
        </section>
      )}
      <section className="card tight" aria-labelledby="h-poam">
        <h2 id="h-poam" style={{ padding: "10px 12px 0" }}>POA&amp;M items</h2>
        <table>
          <thead><tr><th scope="col">System</th><th scope="col">Item</th><th scope="col">Severity</th><th scope="col">Scheduled</th><th scope="col">State</th></tr></thead>
          <tbody>{w.poams.map((p) => (
            <tr key={p.id}><td className="small"><Link href={`/systems/${p.system_id}/poam`}>{sys(p)}</Link></td><td><Link href={`/systems/${p.system_id}/poam/${p.id}`}>#{p.id} {p.weakness}</Link></td><td><Chip v={p.severity} /></td><td className="small nowrap">{p.scheduled_completion ?? "—"}</td><td><Chip v={p.state} tone={TONE[p.state]} /></td></tr>
          ))}</tbody>
        </table>
        {!w.poams.length && <div className="empty">You don&apos;t own any open POA&amp;M items.</div>}
      </section>
      {mods.has("integrations") && <section className="card tight" aria-labelledby="h-tf">
        <h2 id="h-tf" style={{ padding: "10px 12px 0" }}>Security tool findings {w.findings.length > 0 && <Link className="small" style={{ fontWeight: 400 }} href="/integrations/findings?owner=me&status=all">All of them in Findings</Link>}</h2>
        <table>
          <thead><tr><th scope="col">System</th><th scope="col">Finding</th><th scope="col">Severity</th><th scope="col" className="num">Risk</th><th scope="col">Due</th><th scope="col">State</th></tr></thead>
          <tbody>{w.findings.map((f) => (
            <tr key={f.id}>
              <td className="small"><Link href={`/integrations/findings?system=${f.system_id}&owner=me`}>{sys(f)}</Link></td>
              <td><Link href={`/integrations/findings/${f.id}`}>{f.title}</Link><div className="small mut">{f.type}{f.kev ? " · KEV" : ""}</div></td>
              <td>{f.severity ? <Chip v={f.severity} /> : <span className="small mut">unknown</span>}</td>
              <td className="num">{f.risk ?? "—"}</td>
              <td className="small nowrap">{f.status === "Exception" ? `exception until ${f.exception_until ?? "—"}` : f.due_date ?? "—"}</td>
              <td><Chip v={f.state} tone={TONE[f.state]} /></td>
            </tr>
          ))}</tbody>
        </table>
        {!w.findings.length && <div className="empty">You don&apos;t own any open security tool findings.</div>}
      </section>}
      <section className="card tight" aria-labelledby="h-ctl">
        <h2 id="h-ctl" style={{ padding: "10px 12px 0" }}>Controls needing attention</h2>
        <table>
          <thead><tr><th scope="col">System</th><th scope="col">Control</th><th scope="col">Implementation</th><th scope="col">Assessment</th><th scope="col">Needs</th></tr></thead>
          <tbody>{w.controls.map((c) => (
            <tr key={`${c.system_id}-${c.control_id}`}><td className="small"><Link href={`/systems/${c.system_id}/controls?mine=1`}>{sys(c)}</Link></td><td><Link href={`/systems/${c.system_id}/controls/${c.control_id}`}><b className="mono">{c.label}</b> {c.title}</Link></td><td><Chip v={c.impl} /></td><td><Chip v={c.assess} /></td><td><Chip v={c.need!} tone={TONE[c.need!]} /></td></tr>
          ))}</tbody>
        </table>
        {!w.controls.length && <div className="empty">{w.ownedControls ? "Every control you own is implemented and its assessment is current." : "You don't own any controls."}</div>}
      </section>
      {mods.has("pki") && w.certs.length > 0 && (
        <section className="card tight" aria-labelledby="h-cert">
          <h2 id="h-cert" style={{ padding: "10px 12px 0" }}>PKI certificates I own</h2>
          <div className="tx"><table>
            <thead><tr><th scope="col">System</th><th scope="col">Certificate</th><th scope="col">Expires</th><th scope="col">Status</th></tr></thead>
            <tbody>{w.certs.map(({ c, k }) => (
              <tr key={c.id}><td className="small">{c.acronym || c.system}</td><td><Link href={`/systems/${c.system_id}/crypto/certificates?edit=${c.id}#cert-form`}>{c.name}</Link></td>
                <td className="small nowrap">{c.not_after ?? "—"}{k.daysLeft !== null && <div className="mut">{k.daysLeft < 0 ? `${-k.daysLeft} days ago` : `in ${k.daysLeft} days`}</div>}</td>
                <td><Chip v={k.state} tone={k.tone} />{[...k.problems, ...k.warnings].length > 0 && <div className="small mut">{[...k.problems, ...k.warnings][0]}</div>}</td></tr>
            ))}</tbody>
          </table></div>
        </section>
      )}
      {mods.has("facilities") && w.facs.length > 0 && (
        <section className="card tight" aria-labelledby="h-fac">
          <h2 id="h-fac" style={{ padding: "10px 12px 0" }}>Facilities I own</h2>
          <div className="tx"><table>
            <thead><tr><th scope="col">System</th><th scope="col">Facility</th><th scope="col">Review due</th><th scope="col">Status</th></tr></thead>
            <tbody>{w.facs.map(({ f, k }) => (
              <tr key={f.id}><td className="small">{f.acronym || f.system}</td><td><Link href={`/systems/${f.system_id}/inventory/facilities?edit=${f.id}#facility-form`}>{f.name}</Link></td>
                <td className="small nowrap">{f.review_due ?? "—"}</td>
                <td><Chip v={k.tone === "bad" ? "Not approved" : "Check"} tone={k.tone} />{[...k.problems, ...k.warnings].length > 0 && <div className="small mut">{[...k.problems, ...k.warnings][0]}</div>}</td></tr>
            ))}</tbody>
          </table></div>
        </section>
      )}
      {w.evidence.length > 0 && (
        <section className="card tight" aria-labelledby="h-ev">
          <h2 id="h-ev" style={{ padding: "10px 12px 0" }}>Evidence requests</h2>
          <table>
            <thead><tr><th scope="col">System</th><th scope="col">Request</th><th scope="col">Due</th><th scope="col">Status</th></tr></thead>
            <tbody>{w.evidence.map((e) => (
              <tr key={e.id}><td className="small">{e.system_name}</td><td><Link href={`/systems/${e.system_id}/evidence?r=${e.id}#request`}>#{e.id} {e.title}</Link></td><td className="small nowrap">{e.due_date ?? "—"}</td><td><Chip v={e.status} /></td></tr>
            ))}</tbody>
          </table>
        </section>
      )}
      <section className="card" id="calendar" aria-labelledby="h-cal">
        <h2 id="h-cal">Calendar of due dates</h2>
        {/* The only messages this page gets are this card's, and the address that brings them scrolls here. */}
        <Flash sp={sp} />
        <p className="small mut" style={{ marginTop: 0 }}>
          The dates on every system you can see, as events for Outlook or another calendar program. Each event names its record, such as a system&apos;s authorization or &quot;POA&amp;M #57&quot;, and links back here;
          a weakness or a condition&apos;s wording is never put in a calendar. Untick the kinds you don&apos;t want.
        </p>
        <form method="get" action="/api/calendar">
          {/* Sent even when every box is unticked, so that choosing nothing is not read as asking for everything. */}
          <Hidden name="kinds" value="" />
          <fieldset style={{ border: 0, padding: 0, margin: "0 0 10px" }}>
            <legend className="small"><b>Include</b></legend>
            <div className="actions">{offeredKinds().map((k) => <label key={k.id} className="chk" style={{ margin: 0 }}><input type="checkbox" name="kinds" value={k.id} defaultChecked /> {k.label}</label>)}</div>
          </fieldset>
          <div className="actions">
            <button className="pri">Download (.ics)</button>
            {apiSettings().enabled && <button formAction={calendarLinkAction}>Create a subscription link</button>}
          </div>
          <p className="small mut" style={{ margin: "8px 0 0" }}>
            The download is a copy as of now, to import once. {apiSettings().enabled
              ? "A subscription link keeps the calendar up to date: your calendar program fetches it every few hours until the link expires, and you can revoke it on your Account page."
              : "A subscription link that keeps the calendar up to date needs API access, which is off. An administrator turns it on under Settings & data."}
          </p>
        </form>
      </section>
    </>
  );
}
