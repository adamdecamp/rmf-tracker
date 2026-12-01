import "server-only";
import crypto from "node:crypto";
import { all, get, run, tx, getSetting, setSetting } from "./db";
import { audit, hashPassword, passwordProblem, type User } from "./auth";
import { rob } from "./access";
import { ROLES } from "./access-core";
import { requestProblem, referenceCode, type AccountRequestInput } from "./account-request-core";
export * from "./account-request-core";

export type AccountRequest = { id: number; ref: string; username: string; display_name: string; email: string; organization: string; supervisor: string;
  system_id: number | null; system: string | null; role: string; justification: string; rob_version: string; rob_ack_at: string; status: string;
  decided_by: number | null; decider: string | null; decided_at: string | null; note: string; user_id: number | null; created_at: string };
const SELECT = `SELECT r.id, r.ref, r.username, r.display_name, r.email, r.organization, r.supervisor, r.system_id, s.name AS system, r.role, r.justification,
  r.rob_version, r.rob_ack_at, r.status, r.decided_by, d.display_name AS decider, r.decided_at, r.note, r.user_id, r.created_at
  FROM account_requests r LEFT JOIN systems s ON s.id = r.system_id LEFT JOIN users d ON d.id = r.decided_by`;

/** Whether people can request an account from the sign-in page (on unless an administrator turns it off). */
export const accountRequestsOn = () => getSetting("account_requests") !== "0";
export function setAccountRequests(u: User, on: boolean) {
  if (!u.is_admin) throw new Error("Only an administrator can change this.");
  setSetting("account_requests", on ? "1" : "0");
  audit(u, on ? "Allowed account requests from the sign-in page" : "Stopped account requests from the sign-in page");
}

export const pendingAccountRequests = () => all<AccountRequest>(`${SELECT} WHERE r.status = 'Pending' ORDER BY r.id`);
export const recentAccountRequests = () => all<AccountRequest>(`${SELECT} WHERE r.status <> 'Pending' ORDER BY r.decided_at DESC LIMIT 20`);
/** Systems someone can name in a request (active ones). */
export const requestSystems = () => all<{ id: number; name: string; acronym: string | null }>("SELECT id, name, acronym FROM systems WHERE disposed_at IS NULL ORDER BY name");

/** Record a request from someone not signed in. Returns its reference code. */
export function createAccountRequest(x: AccountRequestInput, password: string, confirm: string, robVersion: string) {
  if (!accountRequestsOn()) throw new Error("Account requests are turned off here; ask an administrator.");
  const r = rob();
  if (robVersion !== r.version) throw new Error("The rules of behavior changed while you were reading them; read the current version and acknowledge again.");
  const username = x.username.trim();
  const p = requestProblem({ ...x, username }, {
    passwordProblem: passwordProblem(password), passwordsMatch: password === confirm, roles: ROLES,
    usernameTaken: !!get("SELECT 1 AS x FROM users WHERE username = ? UNION SELECT 1 FROM account_requests WHERE username = ? AND status = 'Pending'", username, username),
    pending: get<{ n: number }>("SELECT COUNT(*) AS n FROM account_requests WHERE status = 'Pending'")!.n,
  });
  if (p) throw new Error(p);
  if (x.systemId && !get("SELECT 1 AS x FROM systems WHERE id = ? AND disposed_at IS NULL", x.systemId)) throw new Error("Choose a system from the list.");
  const t = (v: string, n: number) => v.trim().slice(0, n);
  let ref = "";
  for (let i = 0; i < 5 && (!ref || get("SELECT 1 AS x FROM account_requests WHERE ref = ?", ref)); i++) ref = referenceCode(crypto.randomBytes(10));
  run(`INSERT INTO account_requests(ref, username, display_name, email, organization, supervisor, system_id, role, justification, password_hash, rob_version, rob_ack_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,datetime('now'))`, ref, username, t(x.displayName, 120), t(x.email, 200), t(x.organization, 200), t(x.supervisor, 200),
    x.systemId, x.role, t(x.justification, 2000), hashPassword(password), r.version);
  audit(null, "Account requested", { details: { username, ref, system: x.systemId ?? undefined, role: x.role || undefined } });
  return ref;
}

/** A request's status for its requester, found only by both the reference code and the username. */
export function accountRequestStatus(ref: string, username: string) {
  const r = get<{ status: string; note: string; created_at: string; decided_at: string | null }>(
    "SELECT status, note, created_at, decided_at FROM account_requests WHERE ref = ? AND username = ?", ref.trim().toUpperCase(), username.trim());
  return r ?? null;
}

/**
 * An administrator approves (creating the account, not an administrator, with the requester's password and rules of behavior
 * acknowledgment) or denies (with a reason). The stored password hash is cleared either way.
 */
export function decideAccountRequest(u: User, id: number, approve: boolean, note: string) {
  if (!u.is_admin) throw new Error("Only an administrator can decide account requests.");
  const r = get<{ id: number; ref: string; username: string; display_name: string; email: string; password_hash: string; rob_version: string; rob_ack_at: string; status: string }>(
    "SELECT id, ref, username, display_name, email, password_hash, rob_version, rob_ack_at, status FROM account_requests WHERE id = ?", id);
  if (!r) throw new Error("Request not found.");
  if (r.status !== "Pending") throw new Error("This request has already been decided.");
  if (!approve && !note.trim()) throw new Error("Give the reason for denying it; the requester sees it.");
  return tx(() => {
    let userId: number | null = null;
    if (approve) {
      if (get("SELECT 1 AS x FROM users WHERE username = ?", r.username)) throw new Error(`The username ${r.username} was taken since the request; deny it and ask for another.`);
      userId = Number(run("INSERT INTO users(username, display_name, email, password_hash, is_admin, rob_version, rob_ack_at) VALUES (?,?,?,?,0,?,?)",
        r.username, r.display_name, r.email, r.password_hash, r.rob_version, r.rob_ack_at).lastInsertRowid);
    }
    run("UPDATE account_requests SET status = ?, decided_by = ?, decided_at = datetime('now'), note = ?, user_id = ?, password_hash = '' WHERE id = ?",
      approve ? "Approved" : "Denied", u.id, note.trim().slice(0, 1000), userId, id);
    audit(u, approve ? "Approved an account request" : "Denied an account request", { entity: "user", id: r.username, details: { ref: r.ref, note: note.trim() || undefined } });
    return userId;
  });
}
