import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { roleName } from "@/lib/rmf";
import { robStatus, myRequests, requestableSystems, isPending, approverRoles, ROLES } from "@/lib/access";
import { accessAction, acknowledgeRobAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, fmtDate, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Request access" };

const TONE: Record<string, string> = { Approved: "ok", Denied: "bad", Withdrawn: "", "Pending supervisor": "warn", "Pending approval": "warn" };

export default async function Access({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const rb = robStatus(u.id);
  const mine = myRequests(u);
  const systems = requestableSystems();
  const people = all<{ id: number; display_name: string; username: string }>("SELECT id, display_name, username FROM users WHERE active = 1 AND id <> ? ORDER BY display_name", u.id);
  return (
    <>
      <div className="head"><div><h1>Request access</h1><div className="sub">Ask for a role on a system. Your supervisor approves first, then the system&apos;s approver; the role is granted when both approve (AC-2).</div></div></div>
      <Flash sp={sp} />
      <div className="grid g-21">
        <form action={accessAction} className="card">
          <Back to="/access" /><Hidden name="op" value="request" /><Hidden name="rob_version" value={rb.version} />
          <h2>New request</h2>
          <div className="row">
            <label className="f">System<KeyedSelect name="system_id" required defaultValue=""><option value="" disabled>Choose…</option>{systems.map((s) => <option key={s.id} value={s.id}>{s.name}{s.acronym ? ` (${s.acronym})` : ""}</option>)}</KeyedSelect></label>
            <label className="f">Role<KeyedSelect name="role" required defaultValue=""><option value="" disabled>Choose…</option>{ROLES.map((r) => <option key={r} value={r}>{roleName(r)} ({r})</option>)}</KeyedSelect></label>
          </div>
          <p className="small mut" style={{ marginTop: 0 }}>Authorizing official, AO designated representative, system owner, ISSM and assessor roles are approved by the system&apos;s AO. Other roles are approved by its ISSM or system owner. Approvers are warned when the new role conflicts with one you already hold, such as an assessor who also secures the system.</p>
          <label className="f">Justification<textarea name="justification" required minLength={20} style={{ minHeight: 70 }} placeholder="Your duties on this system and why they need this role" /></label>
          <label className="f">Supervisor<KeyedSelect name="supervisor_id" required defaultValue=""><option value="" disabled>Choose…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.display_name} ({p.username})</option>)}</KeyedSelect></label>
          <details open={!rb.current} style={{ margin: "6px 0 10px" }}>
            <summary className="small">Rules of behavior (PL-4){rb.current ? ` · acknowledged ${rb.ackAt?.slice(0, 10)}` : ""}</summary>
            <pre className="small" style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", background: "var(--line2)", padding: 10, borderRadius: 6, maxHeight: 260, overflow: "auto" }} tabIndex={0} aria-label="Rules of behavior text">{rb.text}</pre>
          </details>
          <label className="chk"><input type="checkbox" name="rob_ack" required /> I have read and will follow the rules of behavior (version {rb.version}).</label>
          <button className="pri">Send request</button>
        </form>
        <div>
          <div className="card">
            <h2>Rules of behavior</h2>
            {rb.current ? <p className="small"><Chip v="Acknowledged" tone="ok" /> Version {rb.version}, on {rb.ackAt?.slice(0, 10)}.</p> : (
              <form action={acknowledgeRobAction}>
                <Back to="/access" /><Hidden name="rob_version" value={rb.version} />
                <p className="small">{rb.ackVersion ? "The rules changed since you last acknowledged them." : "You haven't acknowledged the rules of behavior yet."} Read them in the request form, then:</p>
                <button className="sm">Acknowledge version {rb.version}</button>
              </form>
            )}
          </div>
          <div className="card">
            <h2>Your requests</h2>
            {mine.map((r) => (
              <div key={r.id} id={`r${r.id}`} className="small" style={{ borderLeft: "3px solid var(--line)", paddingLeft: 10, marginBottom: 10 }}>
                <div><b>{r.role}</b> on <Link href={`/systems/${r.system_id}`}>{r.system_name}</Link> <Chip v={r.status} tone={TONE[r.status]} /></div>
                <div className="mut">Requested {fmtDate(r.created_at)} · supervisor {r.supervisor ?? "—"}{r.status === "Pending approval" && ` · waiting for the system's ${approverRoles(r.role).join(" or ")}`}</div>
                {r.supervisor_note && <div>Supervisor: {r.supervisor_note}</div>}
                {r.approver_note && <div>Approver ({r.approver}): {r.approver_note}</div>}
                {isPending(r.status) && <form action={accessAction}><Back to="/access" /><Hidden name="op" value="withdraw" /><Hidden name="request_id" value={r.id} /><button className="link small">Withdraw</button></form>}
              </div>
            ))}
            {!mine.length && <p className="small mut">None yet.</p>}
          </div>
        </div>
      </div>
    </>
  );
}
