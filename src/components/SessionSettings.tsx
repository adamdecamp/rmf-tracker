import { sessionPolicy } from "@/lib/auth";
import { all } from "@/lib/db";
import { sessionState, IDLE_MIN, IDLE_MAX, MAX_HOURS_MIN, MAX_HOURS_MAX } from "@/lib/session-core";
import { saveSessionSettings, endSessions } from "@/app/actions";
import { Back, Chip, Hidden } from "@/components/ui";

type Row = { rowid: number; user_id: number; username: string; display_name: string; created_at: string; last_seen_at: string | null; expires_at: string; user_agent: string | null; ip: string | null };

const browser = (ua: string | null) => {
  if (!ua) return "—";
  const b = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${b} on ${os}` : b;
};
const utc = (t: string | null) => (t ? t.slice(0, 16).replace("T", " ") : "—");

export function SessionSettings({ back, me }: { back: string; me: number }) {
  const p = sessionPolicy();
  const now = Date.now();
  const rows = all<Row>("SELECT s.rowid, s.user_id, u.username, u.display_name, s.created_at, s.last_seen_at, s.expires_at, s.user_agent, s.ip FROM sessions s JOIN users u ON u.id = s.user_id ORDER BY COALESCE(s.last_seen_at, s.created_at) DESC")
    .filter((r) => sessionState(r, now, p).ok);
  return (
    <div className="card" id="sessions">
      <h2>Sessions (AC-11, AC-12)</h2>
      <p className="small">A session locks after the idle time: the page is hidden and the user must sign in again. Two minutes before, the browser warns and offers to stay signed in. Activity in any tab counts. Every session also ends at the time limit, however active. Both are enforced on the server; the browser only warns. Ending a session is audited.</p>
      <form action={saveSessionSettings}>
        <Back to={back} />
        <div className="row">
          <label className="f">Lock after (minutes idle)<input name="session_idle_minutes" type="number" min={IDLE_MIN} max={IDLE_MAX} defaultValue={p.idleMinutes} required /></label>
          <label className="f">End every session after (hours)<input name="session_max_hours" type="number" min={MAX_HOURS_MIN} max={MAX_HOURS_MAX} defaultValue={p.maxHours} required /></label>
          <button className="auto sm" style={{ marginBottom: 10 }}>Save session settings</button>
        </div>
        <p className="small mut">Allowed: {IDLE_MIN}–{IDLE_MAX} minutes idle and {MAX_HOURS_MIN}–{MAX_HOURS_MAX} hours. Use the values your system security plan sets (15 minutes is the usual DoD value for session lock). Shorter limits apply to sessions already open.</p>
      </form>
      <div className="tw"><table className="small">
        <thead><tr><th scope="col">User</th><th scope="col">Signed in (UTC)</th><th scope="col">Last activity</th><th scope="col">Ends by</th><th scope="col">Client</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{rows.map((r) => {
          const st = sessionState(r, now, p);
          return (
            <tr key={r.rowid}>
              <td><b>{r.display_name}</b> <span className="mut">{r.username}</span>{r.user_id === me && <> <Chip v="You" tone="info" /></>}</td>
              <td className="nowrap">{utc(r.created_at)}</td>
              <td className="nowrap">{utc(r.last_seen_at)}</td>
              <td className="nowrap">{st.ok ? `${Math.round(Math.min(st.idleLeftMs, st.absoluteLeftMs) / 60000)} min unless active` : "—"}</td>
              <td>{browser(r.user_agent)}{r.ip ? <span className="mut"> · {r.ip}</span> : null}</td>
              <td className="nowrap">
                <form action={endSessions} className="actions"><Back to={back} /><Hidden name="session" value={r.rowid} />
                  <button className="sm danger" title={r.user_id === me ? "Ends this session if it is the one you are using" : undefined}>End</button>
                  <button className="sm" name="all_for_user" value={r.user_id}>End all for user</button>
                </form>
              </td>
            </tr>
          );
        })}</tbody>
      </table></div>
    </div>
  );
}
