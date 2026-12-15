import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { all, get } from "@/lib/db";
import { createUser, updateUser, setUserCertIds, saveAccountSettings, submitAccountReview, importRosterAction, accountRequestDecision } from "@/app/actions";
import { pendingAccountRequests, recentAccountRequests, accountRequestsOn } from "@/lib/account-requests";
import { roleName } from "@/lib/rmf";
import { accountSettings, accounts, reviewStatus, listReviews, lastActivity, daysSince, REVIEW_MONTHS } from "@/lib/account-review";
import { Back, Chip, Flash, Hidden, fmtDate, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Users" };
const PAGE = 100;

export default async function Users({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const me = await requireAdminPage();
  const sp = await searchParams;
  // The account list is searched and paged, so a large organization's thousands of accounts don't make one huge page.
  const q = (sp.q ?? "").trim(), pageNo = Math.max(1, Math.floor(Number(sp.page) || 1));
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const where = q ? "WHERE (u.username LIKE ? ESCAPE '\\' OR u.display_name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' OR u.cert_edipi LIKE ? ESCAPE '\\')" : "";
  const args = q ? [like, like, like, like] : [];
  const total = get<{ n: number }>(`SELECT COUNT(*) n FROM users u ${where}`, ...args)!.n;
  const pages = Math.max(1, Math.ceil(total / PAGE)), pg = Math.min(pageNo, pages);
  const href = (p: number, extra = "") => { const u = new URLSearchParams(); if (q) u.set("q", q); if (p > 1) u.set("page", String(p)); const s = u.toString(); return `/admin/users${s ? `?${s}` : ""}${extra}`; };
  const back = href(pg);
  const users = all<{ id: number; username: string; display_name: string; email: string | null; is_admin: number; active: number; locked_until: string | null; last_login_at: string | null; roles: string | null; cert_edipi: string | null; cert_upn: string | null; cert_subject: string | null; oidc_sub: string | null; oidc_iss: string | null; ldap_dn: string | null; mfa_on: number; admin_source: string | null; org_roles: string | null; disabled_reason: string | null; inactivity_exempt: number; created_at: string; reenabled_at: string | null; external_org: string | null }>(
    `SELECT u.*, (u.totp_enabled_at IS NOT NULL) AS mfa_on, (SELECT string_agg(r.role || '@' || s.name || CASE WHEN r.source = 'sso' THEN ' (SSO)' ELSE '' END, ', ') FROM system_roles r JOIN systems s ON s.id = r.system_id WHERE r.user_id = u.id) roles, (SELECT string_agg(r.role || ' for ' || o.name, ', ') FROM org_roles r JOIN org_units o ON o.id = r.org_unit_id WHERE r.user_id = u.id) AS org_roles FROM users u ${where} ORDER BY u.display_name, u.id LIMIT ? OFFSET ?`, ...args, PAGE, (pg - 1) * PAGE);
  const now = new Date().toISOString();
  const cfg = accountSettings();
  const status = reviewStatus();
  const reviews = listReviews(10);
  const toReview = accounts().filter((a) => a.active);
  const at = new Date();
  const reqs = pendingAccountRequests(), decided = recentAccountRequests(), reqOn = accountRequestsOn();
  return (
    <>
      <div className="head"><div><h1>Users</h1><div className="sub">Accounts (AC-2). System roles are assigned on each system's Prepare page; eligibility, investigations and SF 312s are under <Link href="/admin/personnel">Personnel security</Link>.</div></div></div>
      <Flash sp={sp} />
      <div className="card">
        <h2>Account management (AC-2)</h2>
        <p className="small">
          Account review: {status.never ? <Chip v="Never done" tone="bad" /> : status.overdue ? <Chip v="Overdue" tone="bad" /> : <Chip v="Current" tone="ok" />}{" "}
          {status.last ? <>Last completed {status.last.slice(0, 10)} by {reviews[0]?.reviewer}. </> : null}Next due {status.due} (every {cfg.reviewMonths} month{cfg.reviewMonths === 1 ? "" : "s"}).{" "}
          Inactive accounts: {cfg.inactiveDays ? <>disabled automatically after {cfg.inactiveDays} days without sign-in (AC-2(3)), checked daily after 02:00 server time.</> : "not disabled automatically."}
        </p>
        <form action={saveAccountSettings}>
          <Back to={back} />
          <div className="row">
            <label className="chk auto"><input type="checkbox" name="inactive_off" defaultChecked={!cfg.inactiveDays} /> Do not disable inactive accounts</label>
            <label className="f">Disable after (days without sign-in)<input name="inactive_days" type="number" min={1} max={365} defaultValue={cfg.inactiveDays ?? 35} /></label>
            <label className="f">Review accounts every<KeyedSelect name="account_review_months" defaultValue={cfg.reviewMonths}>{REVIEW_MONTHS.map((m) => <option key={m} value={m}>{m === 1 ? "month" : m === 12 ? "year" : `${m} months`}</option>)}</KeyedSelect></label>
            <button className="auto sm" style={{ marginBottom: 10 }}>Save</button>
          </div>
          <p className="small mut">Activity is the latest sign-in, account creation or re-enabling, so a re-enabled account gets a fresh period. Accounts marked exempt (for example an emergency account) and the last active administrator are never disabled automatically. Every disable is audited and ends the account&apos;s sessions.</p>
        </form>
        {sp.review !== "1" ? (
          <p id="review"><Link href="/admin/users?review=1#review"><b>Start an account review</b></Link> ({toReview.length} active account{toReview.length === 1 ? "" : "s"})</p>
        ) : (
          <div id="review">
          <h3 style={{ marginBottom: 4 }}>Account review ({toReview.length} active account{toReview.length === 1 ? "" : "s"}) <Link className="small" href={back}>Cancel</Link></h3>
          <form action={submitAccountReview} style={{ marginTop: 8 }}>
            <Back to={back} />
            <p className="small">Confirm each active account is still needed and its access is right. Accounts marked Disable are disabled when you submit, with your reason recorded. The review is kept as AC-2 evidence and can be exported as CSV.</p>
            <div className="tx"><table className="small">
              <thead><tr><th scope="col">User</th><th scope="col">System roles</th><th scope="col">Last activity (UTC)</th><th scope="col">Decision</th><th scope="col">Reason / note</th></tr></thead>
              <tbody>{toReview.map((a) => {
                const last = lastActivity(a); const d = daysSince(last, at);
                return (
                  <tr key={a.id}>
                    <td><b>{a.display_name}</b><div className="mut">{a.username}{a.is_admin ? " · administrator" : ""}</div></td>
                    <td>{a.roles ?? <span className="mut">None</span>}</td>
                    <td className="nowrap">{last.slice(0, 16)}<div className={d >= (cfg.inactiveDays ?? 35) ? "" : "mut"}>{d} day{d === 1 ? "" : "s"} ago{a.last_login_at ? "" : " (never signed in)"}</div></td>
                    <td className="nowrap"><label className="chk"><input type="radio" name={`d_${a.id}`} value="keep" required /> Keep</label><label className="chk"><input type="radio" name={`d_${a.id}`} value="disable" disabled={a.id === me.id} /> Disable</label></td>
                    <td><input name={`n_${a.id}`} aria-label={`Reason or note for ${a.display_name}`} placeholder={a.id === me.id ? "Your own account" : "Required to disable"} style={{ width: 200 }} /></td>
                  </tr>
                );
              })}</tbody>
            </table></div>
            <label className="f">Review notes<textarea name="review_notes" rows={2} placeholder="Scope, sources checked (for example the personnel roster), follow-ups" /></label>
            <button className="pri sm">Record the review</button>
          </form>
          </div>
        )}
        {reviews.length > 0 && (
          <table className="small" style={{ marginTop: 10 }}><thead><tr><th scope="col">Completed (UTC)</th><th scope="col">Reviewer</th><th scope="col" className="num">Accounts</th><th scope="col" className="num">Kept</th><th scope="col" className="num">Disabled</th><th scope="col">Notes</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{reviews.map((r) => <tr key={r.id}><td className="nowrap">{r.at.slice(0, 16)}</td><td>{r.reviewer}</td><td className="num">{r.accounts}</td><td className="num">{r.kept}</td><td className="num">{r.disabled}</td><td>{r.notes}</td><td><a href={`/api/admin/account-review?id=${r.id}`}>CSV</a></td></tr>)}</tbody></table>
        )}
      </div>
      <div className="card tight" id="accounts">
        <form method="get" action="/admin/users#accounts" className="row" role="search" aria-label="Find a user" style={{ alignItems: "flex-end", padding: "10px 12px 0" }}>
          <label className="f">Find an account<input name="q" defaultValue={q} placeholder="Username, name, email or DoD ID" /></label>
          <button className="auto sm" style={{ marginBottom: 10 }}>Search</button>
          {q && <Link className="auto small" href="/admin/users#accounts" style={{ marginBottom: 14 }}>Clear</Link>}
        </form>
        <p className="small mut" style={{ padding: "0 12px" }}>
          {total === 0 ? (q ? "No account matches." : "No accounts.") : `${(pg - 1) * PAGE + 1}–${(pg - 1) * PAGE + users.length} of ${total} account${total === 1 ? "" : "s"}${q ? " matching" : ""}`}
          {pages > 1 && <>{" · "}{pg > 1 && <Link href={href(pg - 1, "#accounts")}>Previous</Link>}{pg > 1 && pg < pages && " · "}{pg < pages && <Link href={href(pg + 1, "#accounts")}>Next</Link>}{` (page ${pg} of ${pages})`}</>}
        </p>
        <table>
          <thead><tr><th scope="col">User</th><th scope="col">Status</th><th scope="col">System roles · CAC/PIV identity</th><th scope="col">Last sign-in</th><th scope="col">Actions</th></tr></thead>
          <tbody>{users.map((u) => (
            <tr key={u.id}>
              <td><b>{u.display_name}</b><div className="small mut">{u.username}{u.email ? ` · ${u.email}` : ""}</div><Link className="small" href={`/admin/personnel?edit=${u.id}#person-form`}>Personnel security record</Link></td>
              <td><Chip v={u.active ? "Active" : "Disabled"} tone={u.active ? "ok" : "bad"} />{!u.active && u.disabled_reason && <div className="small mut">{u.disabled_reason}</div>}{!u.active && (u.roles || u.org_roles) && <div><Link className="small" href="/admin/personnel#disabled"><Chip v="Still holds roles" tone="warn" /></Link></div>}{!!u.inactivity_exempt && <> <Chip v="Exempt from inactivity" tone="info" /></>}{u.external_org && <div title="An external assessor's account: it reaches only the CMMC assessments it is assigned to"><Chip v={`External assessor · ${u.external_org}`} tone="info" /></div>}{!!u.is_admin && <> <Chip v={u.admin_source === "sso" ? "Admin (SSO)" : "Admin"} tone="info" /></>}{u.locked_until && u.locked_until > now && <> <Chip v="Locked" tone="bad" /></>}{u.oidc_sub && <div title={`${u.oidc_iss} · ${u.oidc_sub}`}><Chip v="SSO linked" tone="info" /></div>}{u.ldap_dn && <div title={u.ldap_dn}><Chip v="Directory linked" tone="info" /></div>}{!!u.mfa_on && <div><Chip v="Two-factor on" tone="ok" /></div>}</td>
              <td className="small">{u.roles ?? (u.org_roles ? null : <span className="mut">None</span>)}{u.org_roles && <div>Organization: {u.org_roles}</div>}
                <form action={setUserCertIds} className="actions" style={{ marginTop: 6 }} title={u.cert_subject ?? "CAC/PIV identifiers"}><Back to={back} /><Hidden name="user_id" value={u.id} />
                  <input name="cert_edipi" aria-label={`DoD ID (EDIPI) for ${u.display_name}`} defaultValue={u.cert_edipi ?? ""} placeholder="DoD ID (EDIPI)" inputMode="numeric" style={{ width: 130 }} />
                  <input name="cert_upn" aria-label={`PIV UPN for ${u.display_name}`} defaultValue={u.cert_upn ?? ""} placeholder="PIV UPN" style={{ width: 160 }} />
                  <button className="sm">Save</button></form>
              </td>
              <td className="small">{u.last_login_at ? fmtDate(u.last_login_at) : <span className="mut">Never</span>}{u.active ? <div className="mut">{daysSince(lastActivity(u), at)} days since activity</div> : null}</td>
              <td>
                {u.id !== me.id && (
                  <form action={updateUser} className="actions"><Back to={back} /><Hidden name="user_id" value={u.id} />
                    <button className="sm" name="op" value={u.active ? "disable" : "enable"}>{u.active ? "Disable" : "Enable"}</button>
                    {!u.external_org && <button className="sm" name="op" value={u.is_admin ? "revoke_admin" : "grant_admin"}>{u.is_admin ? "Remove admin" : "Make admin"}</button>}
                    {u.locked_until && u.locked_until > now && <button className="sm" name="op" value="unlock">Unlock</button>}
                    <button className="sm" name="op" value={u.inactivity_exempt ? "unexempt" : "exempt"} title="Exempt accounts (for example an emergency account) are never disabled for inactivity">{u.inactivity_exempt ? "Remove exemption" : "Exempt from inactivity"}</button>
                    {u.oidc_sub && <button className="sm" name="op" value="unlink_sso" title="The next SSO sign-in links the account again by the matching claim">Unlink SSO</button>}
                    {!!u.mfa_on && <button className="sm" name="op" value="reset_mfa" title="For a lost or replaced phone: removes the authenticator and recovery codes and signs the person out everywhere">Reset two-factor</button>}
                    {u.ldap_dn && <button className="sm" name="op" value="unlink_ldap" title="With linking on, the next directory sign-in links the account again to the entry that then holds its login name and email">Unlink directory</button>}
                  </form>
                )}
                <details><summary className="small">Reset password</summary>
                  <form action={updateUser} className="actions" style={{ marginTop: 6 }}><Back to={back} /><Hidden name="user_id" value={u.id} /><Hidden name="op" value="reset" />
                    <input type="password" name="password" aria-label={`New password for ${u.display_name}`} minLength={15} required autoComplete="new-password" placeholder="New password (15+)" style={{ width: 200 }} /><button className="sm">Set</button></form>
                </details>
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="card" id="requests">
        <h2>Account requests ({reqs.length} waiting)</h2>
        <form action={accountRequestDecision} className="row" style={{ alignItems: "center" }}><Back to={`${back}#requests`} /><Hidden name="op" value="toggle" />
          <label className="chk auto"><input type="checkbox" name="on" defaultChecked={reqOn} /> People can request an account from the sign-in page</label><button className="sm auto">Save</button></form>
        <p className="small mut">A request names the person, their organization and supervisor, why they need an account, and what they&apos;ll work on; they set their own password and acknowledge the rules of behavior. Approving creates the account (not an administrator). Roles on systems are asked for afterward under Request access, so the supervisor and system approver still decide those. Confirm who the person is before approving.</p>
        {reqs.length === 0 ? <p className="small mut">None waiting.</p> : <div className="tw"><table className="small">
          <thead><tr><th scope="col">Requested</th><th scope="col">Person</th><th scope="col">Needs</th><th scope="col">Decision</th></tr></thead>
          <tbody>{reqs.map((r) => (
            <tr key={r.id}>
              <td>{r.created_at.slice(0, 16)} UTC<div className="mut mono">{r.ref}</div></td>
              <td><b>{r.display_name}</b> ({r.username})<div>{r.email}</div><div className="mut">{r.organization} · supervisor: {r.supervisor}</div></td>
              <td style={{ maxWidth: 340 }}>{r.justification}{(r.system || r.role) && <div className="mut">Wants: {r.role ? `${roleName(r.role)} ` : ""}{r.system ? `on ${r.system}` : ""}</div>}<div className="mut">Rules of behavior {r.rob_version} acknowledged</div></td>
              <td><form action={accountRequestDecision}><Back to={`${back}#requests`} /><Hidden name="request_id" value={r.id} />
                <input name="note" placeholder="Note (required to deny)" aria-label={`Note for ${r.username}`} style={{ marginBottom: 4 }} />
                <div className="actions"><button className="sm pri" name="op" value="approve">Approve</button><button className="sm danger" name="op" value="deny">Deny</button></div></form></td>
            </tr>))}</tbody></table></div>}
        {decided.length > 0 && <details><summary className="small">Recently decided ({decided.length})</summary><ul className="small">{decided.map((r) => <li key={r.id}>{r.username}: {r.status} by {r.decider ?? "—"} {r.decided_at?.slice(0, 10)}{r.note ? ` (${r.note})` : ""}</li>)}</ul></details>}
      </div>
      <form action={createUser} className="card" style={{ maxWidth: 760 }}>
        <Back to={back} />
        <h2>Create a user</h2>
        <div className="row">
          <label className="f">Username<input name="username" required autoComplete="off" /></label>
          <label className="f">Display name<input name="display_name" /></label>
          <label className="f">Email<input name="email" type="email" /></label>
        </div>
        <div className="row">
          <label className="f">Initial password<input type="password" name="password" minLength={15} required autoComplete="new-password" /></label>
          <label className="chk auto"><input type="checkbox" name="is_admin" /> Administrator</label>
          <button className="auto pri" style={{ marginBottom: 10 }}>Create</button>
        </div>
      </form>
      <form action={importRosterAction} className="card" style={{ maxWidth: 760 }} id="roster">
        <Back to={`${back}#roster`} />
        <h2>Import accounts (roster)</h2>
        <p className="small mut" style={{ marginTop: 0 }}>
          Create or update many accounts at once from a CSV or Excel roster with the columns Username, Name, Email, DoD ID (EDIPI), UPN, System roles and Unit roles.
          Roles are written as <span className="mono">DMA:ISSO; ECS:VIEW</span>, using a system&apos;s acronym or name, or a unit&apos;s name.
          New accounts get no usable password: with a DoD ID or UPN they sign in with CAC/PIV, otherwise through single sign-on or after you set a password.
          The import only adds; it never removes roles, disables accounts or makes anyone an administrator. If any row has a problem, nothing is imported.
          {" "}<a href="/api/admin/roster">Download the current roster</a> to start from.
        </p>
        <input type="file" name="file" accept=".csv,.tsv,.txt,.xlsx" required aria-label="Account roster (.csv or .xlsx)" style={{ marginBottom: 6 }} />
        <label className="chk"><input type="checkbox" name="check_only" defaultChecked /> Check only: show what would change without changing anything</label>
        <button className="pri sm">Import roster</button>
      </form>
    </>
  );
}
