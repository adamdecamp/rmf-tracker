import Link from "next/link";
import { requireUser, visibleSystemIds } from "@/lib/auth";
import { all, getSetting } from "@/lib/db";
import { TASKS, TASK_STATUSES, SEVERITIES } from "@/lib/rmf";
import { taskStatuses } from "@/lib/systems";
import { setOrgTask, saveOrgText, addRisk, deleteRisk, appointmentRolesAction } from "@/app/actions";
import { requiredAppointmentRoles } from "@/lib/appointments";
import { SYSTEM_ROLES } from "@/lib/rmf";
import { Back, Chip, Flash, Hidden, Select, KeyedSelect } from "@/components/ui";
import { OrgUnits } from "@/components/OrgUnits";
import { familyCoverage } from "@/lib/policies";

export const metadata = { title: "Organization (Prepare)" };

export default async function Organization({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const back = "/organization";
  const admin = !!u.is_admin;
  const st = taskStatuses(0);
  // Every CCP is listed (any system may inherit from one); its page opens only for those who can see it.
  const vis = visibleSystemIds(u), seeAll = vis === "all", seen = new Set(seeAll ? [] : vis);
  const ccps = all<{ id: number; name: string; offered: number; consumers: number }>("SELECT s.id, s.name, (SELECT COUNT(*) FROM system_controls c WHERE c.system_id = s.id AND c.offered_as_common = 1) offered, (SELECT COUNT(DISTINCT i.system_id) FROM system_controls i JOIN systems ci ON ci.id = i.system_id WHERE i.inherited_from = s.id AND i.included = 1 AND ci.disposed_at IS NULL) consumers FROM systems s WHERE s.is_ccp = 1 AND s.disposed_at IS NULL ORDER BY s.name");
  const cov = familyCoverage();
  const covered = cov.filter((c) => c.state === "Covered").length;
  const risks = all<{ id: number; title: string; threat: string; likelihood: string; impact: string; risk: string; response: string }>("SELECT * FROM risk_assessments WHERE system_id = 0 ORDER BY id DESC");
  return (
    <>
      <div className="head"><div><h1>Organization — Prepare (P-1 to P-7)</h1><div className="sub">Organization-wide risk management activities that every system builds on</div></div></div>
      <Flash sp={sp} />
      <div className="card">
        <h2>Policy and procedure library (the -1 controls) <Link className="small" href="/organization/policies">Open the library</Link></h2>
        <p className="small">{covered} of {cov.length} control families have an approved, in-date policy and procedures.{cov.some((c) => c.state === "Review overdue") && <> <Chip v={`${cov.filter((c) => c.state === "Review overdue").length} review(s) overdue`} tone="bad" /></>}</p>
      </div>
      <div className="card">
        <h2>System templates (S-1 to S-3) <Link className="small" href="/organization/templates">Open the templates</Link></h2>
        <p className="small">Saved control selections, with statements where chosen, that a new system can start from on its Select step.</p>
      </div>
      <div className="card tight">
        <h2>Organization-level tasks</h2>
        <table>
          <thead><tr><th scope="col">Task</th><th scope="col">Outcome</th><th scope="col">Responsibility</th><th scope="col">Status</th></tr></thead>
          <tbody>{TASKS.filter((t) => t.level === "org").map((t) => {
            const cur = st.get(t.id);
            return (
              <tr key={t.id}>
                <td className="nowrap"><b className="mono">{t.id}</b> {t.title}{t.optional && <span className="small mut"> (optional)</span>}</td>
                <td className="small">{t.outcome}{cur?.notes && <div className="mut">{cur.notes}</div>}</td>
                <td className="small mut">{t.roles}</td>
                <td>{admin ? (
                  <form action={setOrgTask} className="actions"><Back to={back} /><Hidden name="task_id" value={t.id} />
                    <KeyedSelect name="status" aria-label={`Status of task ${t.id}`} defaultValue={cur?.status ?? "Not Started"} style={{ width: 130 }}>{TASK_STATUSES.map((s) => <option key={s}>{s}</option>)}</KeyedSelect>
                    <input name="notes" aria-label={`Notes for task ${t.id}`} defaultValue={cur?.notes} placeholder="Notes / document reference" style={{ width: 200 }} />
                    <button className="sm">Set</button></form>
                ) : <Chip v={cur?.status ?? "Not Started"} />}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      <form action={saveOrgText} className="card">
        <Back to={back} />
        <h2>Risk management strategy (P-2) and organization ConMon strategy (P-7)</h2>
        <div className="grid g3">
          <label className="f">Risk management strategy<textarea name="risk_strategy" defaultValue={getSetting("risk_strategy")} disabled={!admin} style={{ minHeight: 140 }} /></label>
          <label className="f">Risk tolerance<textarea name="risk_tolerance" defaultValue={getSetting("risk_tolerance")} disabled={!admin} style={{ minHeight: 140 }} /></label>
          <label className="f">Continuous monitoring strategy<textarea name="conmon_org" defaultValue={getSetting("conmon_org")} disabled={!admin} style={{ minHeight: 140 }} /></label>
        </div>
        {admin && <button>Save</button>}
      </form>
      <OrgUnits admin={admin} back="/organization#units" />
      {(() => {
        const need = requiredAppointmentRoles();
        return (
          <div className="card" id="appointments">
            <h2>Appointments in writing (P-1)</h2>
            <p className="small" style={{ marginTop: 0 }}>Choose the roles whose holders must be appointed in writing. Each system&apos;s Prepare step then records the signed appointment and the letter, package readiness lists holders without one, and the digests warn before a fixed-term appointment ends. Many DoD Components require written appointments for the AO, ISSM, ISSO and SCA.</p>
            <form action={appointmentRolesAction} key={need.join(",")}>
              <Back to="/organization#appointments" />
              <div className="row" style={{ flexWrap: "wrap", gap: 12 }}>{SYSTEM_ROLES.filter((r) => r.id !== "VIEW").map((r) => <label key={r.id} className="chk"><input type="checkbox" name="role" value={r.id} defaultChecked={need.includes(r.id)} disabled={!admin} /> {r.id} ({r.name})</label>)}</div>
              {admin && <button style={{ marginTop: 8 }}>Save</button>}
            </form>
          </div>
        );
      })()}
      <div className="grid g2">
        <div className="card tight">
          <h2>Common control providers (P-5)</h2>
          <table><tbody>{ccps.map((c) => <tr key={c.id}><td>{seeAll || seen.has(c.id) ? <Link href={`/systems/${c.id}`}>{c.name}</Link> : c.name}</td><td className="num">{c.offered} controls offered</td><td className="num">inherited by {c.consumers} system(s)</td></tr>)}</tbody></table>
          {!ccps.length && <div className="empty">No common control providers. Register a system and mark it as a CCP.</div>}
        </div>
        <div className="card tight">
          <h2>Organization risk register (P-3) <Link className="small" href="/organization/risks">Open the full register</Link></h2>
          <table><tbody>{risks.map((r) => (
            <tr key={r.id}><td>{r.title}<div className="small mut">{r.threat}</div></td><td><Chip v={r.risk} /></td><td className="small">{r.response}</td>
              <td>{admin && <form action={deleteRisk}><Back to={back} /><Hidden name="id" value={r.id} /><button className="sm danger" aria-label={`Delete risk ${r.title}`}>Delete</button></form>}</td></tr>
          ))}</tbody></table>
          {admin && (
            <form action={addRisk} style={{ padding: 16 }}>
              <Back to={back} /><Hidden name="system_id" value={0} />
              <div className="row"><label className="f">Risk<input name="title" required /></label><label className="f">Threat<input name="threat" /></label></div>
              <div className="row">
                <label className="f">Likelihood<Select name="likelihood" required value="Moderate" options={SEVERITIES} /></label>
                <label className="f">Impact<Select name="impact" required value="Moderate" options={SEVERITIES} /></label>
                <label className="f">Response<Select name="response" required value="Mitigate" options={["Accept", "Avoid", "Mitigate", "Share", "Transfer"]} /></label>
                <button className="auto" style={{ marginBottom: 10 }}>Add</button>
              </div>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
