import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { getSetting } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { postureFor, activity, reportFor, concerns, trend, monthOf, monthsBack, monthLabel, MONTH_RE, POSTURE_ROWS, ACTIVITY_ROWS, REPORT_ROLES, ACK_ROLES, type Posture, type Activity } from "@/lib/conmon";
import { submitConmonReport, acknowledgeConmonReport } from "@/app/actions";
import { PrintButton } from "@/components/PrintButton";
import { catoPicture } from "@/lib/cato";
import { enabledModules } from "@/lib/modules";
import { Back, Chip, Flash, Hidden, fmtDate, KeyedSelect } from "@/components/ui";

export const metadata = { title: "ConMon report" };

const shortMonth = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
const arrow =(dir: string) => (dir === "up" ? "▲" : dir === "down" ? "▼" : dir === "same" ? "–" : "");

export default async function Conmon({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const me = await requireUser();
  const sp = await searchParams;
  const now = new Date();
  const thisMonth = monthOf(now);
  const month = MONTH_RE.test(sp.month ?? "") && sp.month! <= thisMonth ? sp.month! : thisMonth;
  const back = `/systems/${sys.id}/conmon?month=${month}`;
  const report = reportFor(sys.id, month);
  const live = postureFor(sys.id, month, now);
  // A submitted report is the record: show what was submitted, not today's figures.
  const p: Posture | null = report ? JSON.parse(report.posture) : live?.posture ?? null;
  const mods = enabledModules();
  const a: Activity = report ? JSON.parse(report.activity) : activity(sys.id, month, mods);
  const months = monthsBack(month, 6);
  const history = months.map((m) => (m === month && p ? p : postureFor(sys.id, m, now)?.posture ?? null));
  const prev = history[history.length - 2];
  const cs = p ? concerns(p) : [];
  const banner = getSetting("classification_banner");
  const canReport = can([...REPORT_ROLES]) && !report?.acknowledged_at;
  const canAck = !!report && !report.acknowledged_at && can([...ACK_ROLES]) && report.submitted_by !== me.id;
  const choices = monthsBack(thisMonth, 12).reverse();
  return (
    <>
      <Flash sp={sp} />
      <div className="actions noprint" style={{ marginBottom: 12 }}>
        <form method="get" className="actions"><KeyedSelect name="month" aria-label="Month" defaultValue={month}>{choices.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</KeyedSelect><button className="sm">Show</button></form>
        <PrintButton />
        <Link className="btn sm" href={`/systems/${sys.id}/conmon/cato`}>Toward continuous ATO (cATO)</Link>
      </div>
      <div className="card">
        {banner && <div className="small" style={{ textAlign: "center", fontWeight: 700 }}>{banner}</div>}
        <h2>Continuous monitoring report — {monthLabel(month)}</h2>
        <p className="small mut">{sys.name}{sys.acronym ? ` (${sys.acronym})` : ""} · CA-7, PM-31 · Authorization: {p?.atoStatus ?? sys.ato_status}{p?.atoDays != null ? `, ${p.atoDays < 0 ? `expired ${-p.atoDays} days ago` : `${p.atoDays} days to termination`}` : ""}</p>
        <p className="small">
          {report
            ? <>Submitted {fmtDate(report.submitted_at)} by <b>{report.submitter}</b>. {report.acknowledged_at ? <><Chip v="Acknowledged" tone="ok" /> by <b>{report.acknowledger}</b> on {fmtDate(report.acknowledged_at)}{report.ack_note ? ` — ${report.ack_note.replace(/[.\s]+$/, "")}` : ""}.</> : <Chip v="Awaiting AO acknowledgement" tone="warn" />}</>
            : <><Chip v="Not submitted" tone={month < thisMonth ? "bad" : "warn"} /> {live ? (live.live ? "Figures are live and will change until the report is submitted." : `Figures are the month-end snapshot taken ${fmtDate(live.asOf)}.`) : "No snapshot was recorded for this month."}</>}
        </p>
        {report?.summary && <><h3>Summary for the AO</h3><p style={{ whiteSpace: "pre-wrap" }}>{report.summary}</p></>}
        {p && (
          <>
            {month === thisMonth && (() => { const c = catoPicture(sys.id).summary; return <p className="small">Toward continuous authorization: {c.pass} of {c.pass + c.warn + c.fail} indicators in place{c.fail ? `, ${c.fail} gap${c.fail === 1 ? "" : "s"}` : ""}. <Link href={`/systems/${sys.id}/conmon/cato`}>See the cATO indicators</Link></p>; })()}
            <h3>Concerns</h3>
            {cs.length ? <ul>{cs.map((c, i) => <li key={i}><Chip v={c.level === "red" ? "Act now" : "Watch"} tone={c.level === "red" ? "bad" : "warn"} /> {c.text}</li>)}</ul> : <p className="small">None: no expiring authorization, overdue vulnerabilities, late POA&amp;M items or stale scans.</p>}
            <h3>Security posture</h3>
            <div className="tw"><table className="small">
              <thead><tr><th scope="col">Measure</th>{months.map((m) => <th scope="col" key={m} className="num">{shortMonth(m)}</th>)}<th scope="col">vs last month</th></tr></thead>
              <tbody>{POSTURE_ROWS.filter(({ key }) => history.some((h) => h?.[key] != null)).map(({ key, label }) => {
                const t = trend(prev, p, key);
                return (
                  <tr key={key}><td>{label}</td>{history.map((h, i) => <td key={i} className="num" style={i === history.length - 1 ? { fontWeight: 700 } : undefined}>{h?.[key] ?? "—"}</td>)}
                    <td className="nowrap" style={{ color: t.good == null ? undefined : t.good ? "var(--ok)" : "var(--bad)" }}>{arrow(t.dir)} {t.dir === "up" || t.dir === "down" ? Math.abs(t.delta) : ""}</td></tr>
                );
              })}</tbody>
            </table></div>
          </>
        )}
        <h3>Activity in {monthLabel(month)}</h3>
        <table className="small"><thead className="sr-only"><tr><th scope="col">Activity</th><th scope="col">Count</th></tr></thead><tbody>{ACTIVITY_ROWS.filter(({ key }) => a[key] != null).map(({ key, label }) => <tr key={key}><td style={label.startsWith("of which") ? { paddingLeft: 24 } : undefined}>{label}</td><td className="num"><b>{a[key] ?? "—"}</b></td></tr>)}</tbody></table>
        <p className="small mut noprint">Details: <Link href={`/systems/${sys.id}/scans`}>Scans</Link> · <Link href={`/systems/${sys.id}/poam`}>POA&amp;M</Link> · <Link href={`/systems/${sys.id}/monitor`}>Monitor (M-2 reassessments, changes)</Link> · <Link href={`/systems/${sys.id}/reviews`}>Reviews</Link> · <Link href={`/integrations/findings?system=${sys.id}`}>Security tool findings</Link> · <Link href={`/systems/${sys.id}/authorize`}>Authorization conditions</Link> · <Link href={`/systems/${sys.id}/interconnections`}>Interconnections</Link>{mods.has("stigs") && <> · <Link href={`/systems/${sys.id}/stigs`}>STIGs</Link></>}{mods.has("ppsm") && <> · <Link href={`/systems/${sys.id}/ppsm`}>PPSM</Link></>}{mods.has("privacy") && <> · <Link href={`/systems/${sys.id}/privacy`}>Privacy</Link></>}</p>
      </div>
      {canReport && (p || report) && (
        <form action={submitConmonReport} className="card noprint">
          <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="month" value={month} />
          <h2>{report ? "Update the submitted report" : "Submit this report to the AO (CA-7 g)"}</h2>
          <p className="small">Submitting freezes the posture and activity above into the report. You can update it until the AO acknowledges it.</p>
          <label className="f">Summary for the AO<textarea name="summary" required rows={4} defaultValue={report?.summary} placeholder="What changed this month, the main risks, and what is being done about them" /></label>
          <button className="pri sm">{report ? "Update report" : "Submit report"}</button>
        </form>
      )}
      {canAck && (
        <form action={acknowledgeConmonReport} className="card noprint">
          <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="month" value={month} />
          <h2>Acknowledge as AO</h2>
          <label className="f">Note (optional)<input name="ack_note" placeholder="Direction or questions for the system owner" /></label>
          <button className="pri sm">Acknowledge report</button>
        </form>
      )}
      {report && !report.acknowledged_at && can([...ACK_ROLES]) && report.submitted_by === me.id && <p className="small mut noprint">You submitted this report, so another AO or AODR must acknowledge it (separation of duties).</p>}
    </>
  );
}
