import "server-only";
import crypto from "node:crypto";
import { all, get, run, getSetting } from "./db";
import { audit, canView, hasRole, type User } from "./auth";
import type { RoleId } from "./rmf";
import { sendMail } from "./smtp";
import { smtpConfig, reminderSettings } from "./reminder-settings";
import { parseMentions, bodyProblem, mentionProblem, canResolve, canDelete, MAX_BODY, type Entity } from "./comment-core";
export * from "./comment-core";

/** Roles that work a record day to day; read-only reviewers can comment but not resolve others' threads. */
export const WORK_ROLES: RoleId[] = ["AO", "AODR", "SO", "ISSM", "ISSO", "SCA", "CCP", "PO"];

export type Comment = {
  id: number; system_id: number; entity: Entity; ref: string; parent_id: number | null; author_id: number | null; author: string | null; username: string | null;
  body: string; created_at: string; deleted_at: string | null; deleter: string | null; resolved_at: string | null; resolver: string | null;
};
const SELECT = `SELECT c.*, au.display_name AS author, au.username, du.display_name AS deleter, ru.display_name AS resolver FROM comments c
  LEFT JOIN users au ON au.id = c.author_id LEFT JOIN users du ON du.id = c.deleted_by LEFT JOIN users ru ON ru.id = c.resolved_by`;

export type Thread = { root: Comment; replies: Comment[] };
export function threadsFor(systemId: number, entity: Entity, ref: string): Thread[] {
  const rows = all<Comment>(`${SELECT} WHERE c.system_id = ? AND c.entity = ? AND c.ref = ? ORDER BY c.id`, systemId, entity, ref);
  return rows.filter((r) => !r.parent_id).map((root) => ({ root, replies: rows.filter((r) => r.parent_id === root.id) }));
}
export const openThreadCount = (systemId: number) => get<{ n: number }>("SELECT COUNT(*) AS n FROM comments WHERE system_id = ? AND parent_id IS NULL AND resolved_at IS NULL AND deleted_at IS NULL", systemId)!.n;

/** Where a comment's record lives, and what to call it. */
export function linkFor(systemId: number, entity: Entity, ref: string) {
  if (entity === "control") return `/systems/${systemId}/controls/${ref}#discussion`;
  if (entity === "poam") return `/systems/${systemId}/poam/${ref}#discussion`;
  if (entity === "assessment") return `/frameworks/profiles/assessments/${ref}#discussion`;
  return `/systems/${systemId}/evidence?r=${ref}#discussion`;
}
export function labelFor(entity: Entity, ref: string) {
  if (entity === "control") return get<{ label: string }>("SELECT label FROM controls WHERE id = ?", ref)?.label ?? ref.toUpperCase();
  if (entity === "assessment") return `Assessment "${get<{ name: string }>("SELECT name FROM profile_assessments WHERE id = ?", Number(ref))?.name ?? ref}"`;
  return entity === "poam" ? `POA&M #${ref}` : `Evidence request #${ref}`;
}
function recordExists(systemId: number, entity: Entity, ref: string) {
  if (entity === "control") return !!get("SELECT 1 AS x FROM system_controls WHERE system_id = ? AND control_id = ?", systemId, ref);
  if (entity === "poam") return !!get("SELECT 1 AS x FROM poam_items WHERE system_id = ? AND id = ?", systemId, Number(ref));
  if (entity === "assessment") return !!get("SELECT 1 AS x FROM profile_assessments WHERE system_id = ? AND id = ?", systemId, Number(ref));
  return !!get("SELECT 1 AS x FROM evidence_requests WHERE system_id = ? AND id = ?", systemId, Number(ref));
}
const load = (systemId: number, id: number) => {
  const c = get<Comment>(`${SELECT} WHERE c.system_id = ? AND c.id = ?`, systemId, id);
  if (!c) throw new Error("Comment not found.");
  return c;
};

export function addComment(u: User, systemId: number, x: { entity: Entity; ref: string; body: string; parent_id: number | null }) {
  if (!canView(u, systemId)) throw new Error("You don't have access to this system.");
  if (!recordExists(systemId, x.entity, x.ref)) throw new Error("That record is not part of this system.");
  const p = bodyProblem(x.body);
  if (p) throw new Error(p);
  let parent: Comment | null = null;
  if (x.parent_id) {
    parent = load(systemId, x.parent_id);
    if (parent.parent_id || parent.entity !== x.entity || parent.ref !== x.ref) throw new Error("Reply to a thread on this record.");
    if (parent.deleted_at) throw new Error("That thread was deleted.");
  }
  // Resolve each mention to an active user who can see the system.
  const names = parseMentions(x.body);
  const users = names.length ? all<User>(`SELECT * FROM users WHERE active = 1 AND lower(username) IN (${names.map(() => "?").join(",")})`, ...names) : [];
  const byName = new Map(users.map((m) => [m.username.toLowerCase(), m]));
  const mp = mentionProblem(names, new Map(names.filter((n) => byName.has(n)).map((n) => [n, canView(byName.get(n)!, systemId)])));
  if (mp) throw new Error(mp);
  const body = x.body.trim().slice(0, MAX_BODY);
  const id = Number(run("INSERT INTO comments(system_id, entity, ref, parent_id, author_id, body) VALUES (?,?,?,?,?,?)", systemId, x.entity, x.ref, parent?.id ?? null, u.id, body).lastInsertRowid);
  const notify = users.filter((m) => m.id !== u.id);
  for (const m of notify) run("INSERT INTO comment_mentions(comment_id, user_id) VALUES (?,?) ON CONFLICT DO NOTHING", id, m.id);
  const root = parent?.id ?? id;
  // Replying settles your own mentions in this thread, and a reply reopens a resolved thread.
  run("UPDATE comment_mentions SET seen_at = datetime('now') WHERE user_id = ? AND seen_at IS NULL AND comment_id IN (SELECT id FROM comments WHERE id = ? OR parent_id = ?)", u.id, root, root);
  if (parent?.resolved_at) run("UPDATE comments SET resolved_at = NULL, resolved_by = NULL WHERE id = ?", parent.id);
  audit(u, parent ? "Replied to comment" : "Commented", { system: systemId, entity: "comment", id, details: { on: `${x.entity}:${x.ref}`, thread: parent?.id, sha256: crypto.createHash("sha256").update(body).digest("hex"), mentions: notify.length ? notify.map((m) => m.username) : undefined } });
  void emailMentions(u, systemId, x.entity, x.ref, body, notify);
  return id;
}

/** E-mail people who were mentioned, when SMTP is set up. Failures never block the comment. */
async function emailMentions(u: User, systemId: number, entity: Entity, ref: string, body: string, to: User[]) {
  const cfg = smtpConfig();
  const rcpt = to.filter((m) => m.email);
  if (!rcpt.length || !cfg.host || !cfg.from) return;
  const sys = get<{ name: string }>("SELECT name FROM systems WHERE id = ?", systemId)?.name ?? `System ${systemId}`;
  const b = getSetting("classification_banner") || "";
  const base = reminderSettings().baseUrl.replace(/\/$/, "");
  const what = labelFor(entity, ref);
  const excerpt = body.length > 600 ? body.slice(0, 600) + "…" : body;
  for (const m of rcpt) {
    try {
      await sendMail(cfg, {
        to: [m.email!], subject: `${b ? `${b} // ` : ""}${u.display_name} mentioned you on ${what} (${sys})`,
        text: `${b ? `${b}\n\n` : ""}${u.display_name} mentioned you in a comment on ${what} for ${sys}:\n\n${excerpt}\n\n${base ? `Open it: ${base}${linkFor(systemId, entity, ref)}\n` : "Open it from Approvals in RAMP.\n"}${b ? `\n${b}` : ""}`,
      });
    } catch (e) {
      audit(null, "Mention email failed", { system: systemId, details: { to: m.username, error: e instanceof Error ? e.message : String(e) } });
    }
  }
}

export function deleteComment(u: User, systemId: number, id: number) {
  const c = load(systemId, id);
  if (c.deleted_at) throw new Error("That comment is already deleted.");
  if (!canDelete({ userId: u.id, authorId: c.author_id, isAdmin: !!u.is_admin })) throw new Error("You can delete only your own comments.");
  // The text is kept for the record (AU-11) but no longer shown; pending mentions are cleared.
  run("UPDATE comments SET deleted_at = datetime('now'), deleted_by = ? WHERE id = ?", u.id, id);
  run("UPDATE comment_mentions SET seen_at = datetime('now') WHERE comment_id = ? AND seen_at IS NULL", id);
  audit(u, "Deleted comment", { system: systemId, entity: "comment", id, details: { author: c.username, by_admin: c.author_id !== u.id || undefined } });
}

export function resolveThread(u: User, systemId: number, id: number, resolved: boolean) {
  const c = load(systemId, id);
  if (c.parent_id) throw new Error("Resolve the thread, not a reply.");
  if (!canResolve({ userId: u.id, authorId: c.author_id, worksRecord: hasRole(u, systemId, WORK_ROLES) })) throw new Error("Only the person who started the thread, or someone with a role on this system, can resolve it.");
  if (!!c.resolved_at === resolved) throw new Error(resolved ? "That thread is already resolved." : "That thread is already open.");
  run("UPDATE comments SET resolved_at = ?, resolved_by = ? WHERE id = ?", resolved ? new Date().toISOString().slice(0, 19).replace("T", " ") : null, resolved ? u.id : null, id);
  if (resolved) run("UPDATE comment_mentions SET seen_at = datetime('now') WHERE seen_at IS NULL AND comment_id IN (SELECT id FROM comments WHERE id = ? OR parent_id = ?)", id, id);
  audit(u, resolved ? "Resolved comment thread" : "Reopened comment thread", { system: systemId, entity: "comment", id });
}

export type Mention = { comment_id: number; system_id: number; system_name: string; entity: Entity; ref: string; author: string | null; body: string; created_at: string };
/** Unread mentions of this user on systems they can still see. */
export function mentionsFor(u: User): Mention[] {
  return all<Mention>(`SELECT c.id AS comment_id, c.system_id, s.name AS system_name, c.entity, c.ref, au.display_name AS author, c.body, c.created_at
    FROM comment_mentions m JOIN comments c ON c.id = m.comment_id JOIN systems s ON s.id = c.system_id LEFT JOIN users au ON au.id = c.author_id
    WHERE m.user_id = ? AND m.seen_at IS NULL AND c.deleted_at IS NULL AND s.disposed_at IS NULL ORDER BY c.id DESC`, u.id).filter((m) => canView(u, m.system_id));
}

/** Mark a mention read; returns where it points. */
export function readMention(u: User, commentId: number) {
  const c = get<{ system_id: number; entity: Entity; ref: string }>("SELECT c.system_id, c.entity, c.ref FROM comment_mentions m JOIN comments c ON c.id = m.comment_id WHERE m.comment_id = ? AND m.user_id = ?", commentId, u.id);
  if (!c) throw new Error("Mention not found.");
  run("UPDATE comment_mentions SET seen_at = datetime('now') WHERE comment_id = ? AND user_id = ? AND seen_at IS NULL", commentId, u.id);
  return c;
}
export const readAllMentions = (u: User) => run("UPDATE comment_mentions SET seen_at = datetime('now') WHERE user_id = ? AND seen_at IS NULL", u.id).changes;

/** People who can be mentioned on a system: active users with a role on it. */
export const mentionable = (systemId: number) => all<{ username: string; display_name: string; roles: string }>(
  "SELECT u.username, u.display_name, group_concat(DISTINCT r.role) AS roles FROM effective_roles r JOIN users u ON u.id = r.user_id WHERE r.system_id = ? AND u.active = 1 GROUP BY u.id ORDER BY u.display_name", systemId);
