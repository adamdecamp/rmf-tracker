import "server-only";
import { isDate } from "./accred-core";
import { all, get, run, tx } from "./db";
import { systemRows } from "./org-batch";
import { audit, hasRole, visibleSystemIds, type User } from "./auth";
import { splitConditions, type Condition } from "./ato-conditions-core";
import { notifyUsers } from "./notify";
import { getSystem } from "./systems";

/** Tell a new owner, as POA&M and control owners are told (e-mail when SMTP is set up). */
function tellOwner(u: User, systemId: number, ownerId: number | null, text: string, due: string | null) {
  if (!ownerId || ownerId === u.id) return;
  const sys = getSystem(systemId);
  if (!sys) return;
  notifyUsers([ownerId], `A condition of the authorization of ${sys.acronym || sys.name} was assigned to you`,
    `${u.display_name} made you the owner of a condition of the authorization of ${sys.name}${due ? `, due ${due}` : ""}: ${text.slice(0, 300)}`, `/systems/${systemId}/authorize#conditions`);
}

export type ConditionRow = Condition & { system_id: number; authorization_id: number | null; owner: string | null; closer: string | null; created_at: string; updated_at: string };

export const conditionsFor = (systemId: number) => systemRows<ConditionRow>("conditionsFor", systemId, "c.system_id", (where, by) =>
  `SELECT c.*, o.display_name AS owner, x.display_name AS closer FROM ato_conditions c LEFT JOIN users o ON o.id = c.owner_id LEFT JOIN users x ON x.id = c.closed_by
   WHERE ${where} ORDER BY ${by}c.status <> 'Open', COALESCE(c.due_date, '9999'), c.id`);

const ownerOk = (systemId: number, id: number | null) => !id || !!get("SELECT 1 FROM effective_roles e JOIN users u ON u.id = e.user_id WHERE e.system_id = ? AND e.user_id = ? AND e.role <> 'VIEW' AND u.active = 1", systemId, id);

export function addCondition(u: User, systemId: number, x: { text: string; due_date: string; owner_id: number | null }) {
  const text = x.text.trim().slice(0, 2000);
  if (!text) throw new Error("Describe the condition.");
  if (x.due_date && !isDate(x.due_date)) throw new Error("Give the due date as a date.");
  if (!ownerOk(systemId, x.owner_id)) throw new Error("The owner needs an active account and a role on this system.");
  const auth = get<{ id: number }>("SELECT id FROM authorizations WHERE system_id = ? ORDER BY id DESC LIMIT 1", systemId);
  const id = Number(run("INSERT INTO ato_conditions(system_id, authorization_id, text, due_date, owner_id, created_by) VALUES (?,?,?,?,?,?)", systemId, auth?.id ?? null, text, x.due_date || null, x.owner_id, u.id).lastInsertRowid);
  audit(u, "Added a condition of authorization", { system: systemId, entity: "ato_condition", id, details: { text, due_date: x.due_date || null } });
  tellOwner(u, systemId, x.owner_id, text, x.due_date || null);
  return id;
}

/** Open conditions a person owns, on systems they can still see. */
export function ownedConditions(u: User) {
  const ids = visibleSystemIds(u);
  return all<ConditionRow & { system: string; acronym: string | null }>(
    `SELECT c.*, s.name AS system, s.acronym, NULL AS owner, NULL AS closer FROM ato_conditions c JOIN systems s ON s.id = c.system_id
     WHERE c.owner_id = ? AND c.status = 'Open' AND s.disposed_at IS NULL ORDER BY COALESCE(c.due_date, '9999'), c.id`, u.id)
    .filter((c) => ids === "all" || ids.includes(c.system_id));
}

/** The conditions written into a decision, one per line, as conditions to track. */
export function conditionsFromDecision(u: User, systemId: number, authorizationId: number, text: string) {
  let n = 0;
  tx(() => { for (const line of splitConditions(text)) { run("INSERT INTO ato_conditions(system_id, authorization_id, text, created_by) VALUES (?,?,?,?)", systemId, authorizationId, line.slice(0, 2000), u.id); n++; } });
  if (n) audit(u, "Listed the conditions of an authorization", { system: systemId, entity: "authorization", id: authorizationId, details: { conditions: n } });
  return n;
}

/**
 * Update a condition. Closing it as Met needs the evidence; only the AO or AODR may waive one, with the reason. Reopening
 * clears the closure. Editors set due dates and owners.
 */
export function updateCondition(u: User, id: number, op: string, x: { evidence: string; due_date: string; owner_id: number | null; on: string }) {
  const c = get<ConditionRow>("SELECT * FROM ato_conditions WHERE id = ?", id);
  if (!c) throw new Error("Condition not found.");
  const ao = hasRole(u, c.system_id, ["AO", "AODR"]), editor = hasRole(u, c.system_id, ["ISSM", "SO", "ISSO"]);
  const today = new Date().toISOString().slice(0, 10);
  const on = isDate(x.on) && x.on <= today ? x.on : today;
  // A closed condition is reopened before it is closed another way: otherwise an editor could turn the AO's waiver
  // into "Met" (or the AO a met condition into a waiver), overwriting the recorded reason and closer.
  if ((op === "met" || op === "waive") && c.status !== "Open") throw new Error(`This condition is already ${c.status.toLowerCase()}; reopen it first.`);
  if (op === "met") {
    if (!ao && !editor) throw new Error("The ISSM, ISSO, system owner, AO or AODR records a condition as met.");
    const ev = x.evidence.trim();
    if (!ev) throw new Error("Say how the condition was met, and where the evidence is.");
    run("UPDATE ato_conditions SET status = 'Met', evidence = ?, closed_on = ?, closed_by = ?, updated_at = datetime('now') WHERE id = ?", ev.slice(0, 4000), on, u.id, id);
  } else if (op === "waive") {
    if (!ao) throw new Error("Only the AO or AODR can waive a condition of the authorization.");
    const why = x.evidence.trim();
    if (!why) throw new Error("Give the reason for waiving it.");
    run("UPDATE ato_conditions SET status = 'Waived', evidence = ?, closed_on = ?, closed_by = ?, updated_at = datetime('now') WHERE id = ?", why.slice(0, 4000), on, u.id, id);
  } else if (op === "reopen") {
    if (c.status === "Open") throw new Error("This condition is already open.");
    if (!ao && !hasRole(u, c.system_id, ["ISSM"])) throw new Error("The ISSM, AO or AODR reopens a condition.");
    run("UPDATE ato_conditions SET status = 'Open', closed_on = NULL, closed_by = NULL, updated_at = datetime('now') WHERE id = ?", id);
  } else if (op === "plan") {
    if (!ao && !editor) throw new Error("The ISSM, ISSO, system owner, AO or AODR sets a condition's due date and owner.");
    if (x.due_date && !isDate(x.due_date)) throw new Error("Give the due date as a date.");
    if (x.owner_id !== c.owner_id && !ownerOk(c.system_id, x.owner_id)) throw new Error("The owner needs an active account and a role on this system.");
    run("UPDATE ato_conditions SET due_date = ?, owner_id = ?, updated_at = datetime('now') WHERE id = ?", x.due_date || null, x.owner_id, id);
    if (x.owner_id !== c.owner_id) tellOwner(u, c.system_id, x.owner_id, c.text, x.due_date || null);
  } else throw new Error("Unknown action.");
  audit(u, "Updated a condition of authorization", { system: c.system_id, entity: "ato_condition", id, details: { op, due_date: x.due_date || null, owner_id: x.owner_id, on: op === "met" || op === "waive" ? on : undefined } });
  return c.system_id;
}
