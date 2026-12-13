import "server-only";
import { isDate } from "./accred-core";
import { all, get, run, tx } from "./db";
import { perSystem, bySystemId } from "./org-batch";
import { getSystem } from "./systems";
import { audit, hasRole, visibleSystemIds, type User } from "./auth";
import { parseControlId } from "./rev";
import { findPackages } from "./packages";
import { readTable, hasColumns } from "./table-core";
import { isoDate } from "./inventory-core";
import {
  DONE, addDays, mergeResponse, directivesFromRows, directiveProblem, directiveUpdate, UPDATABLE, directiveSummary, firstControl, responseProblem, responseState,
  type Directive, type DirectiveInput, type DirectiveUpdate, type DirResponse, type ResponseInput,
} from "./directives-core";
export * from "./directives-core";

/** Who answers for a system: its owner, ISSM and ISSO. Owners and ISSMs also add their systems to a directive. */
const RESPOND = ["SO", "ISSM", "ISSO"] as const;
const ASSIGN = ["SO", "ISSM"] as const;

/** Administrators record directives, and so does anyone who is an ISSM on a system: the ISSM usually receives them from the CSSP. */
export function canManageDirectives(u: User) {
  return !!u.is_admin || !!get("SELECT 1 FROM effective_roles WHERE user_id = ? AND role = 'ISSM'", u.id);
}
export const canAssign = (u: User, systemId: number) => hasRole(u, systemId, [...ASSIGN]);
export const canRespond = (u: User, systemId: number) => hasRole(u, systemId, [...RESPOND]);

export type ResponseRow = DirResponse & { system: string; acronym: string | null; artifact_title: string | null; updated_by_name: string | null; updated_at: string };

const FIELDS = ["number", "kind", "title", "issuer", "issued_on", "ack_due", "comply_due", "report_due", "actions", "reference", "controls", "pkg_query", "pkg_versions"] as const;
const RFIELDS = ["status", "acknowledged_on", "completed_on", "extension_to", "notes", "artifact_id"] as const;
const today = () => new Date().toISOString().slice(0, 10);
const label = (r: { system: string; acronym: string | null }) => (r.acronym ? `${r.system} (${r.acronym})` : r.system);

export const getDirective = (id: number) => get<Directive & { created_at: string; closed_at: string | null; passed_on_at: string | null; received_from: string | null; received_at: string | null; closed_above_at: string | null; closed_above_note: string }>("SELECT * FROM directives WHERE id = ?", id);

/** The responses to a directive from the active systems the user can see, and how many others there are. */
export function responsesFor(u: User, directiveId: number): { rows: ResponseRow[]; hidden: number } {
  const every = all<ResponseRow>(
    `SELECT r.*, s.name AS system, s.acronym, a.title AS artifact_title, uu.display_name AS updated_by_name
     FROM directive_systems r JOIN systems s ON s.id = r.system_id LEFT JOIN artifacts a ON a.id = r.artifact_id LEFT JOIN users uu ON uu.id = r.updated_by
     WHERE r.directive_id = ? AND s.disposed_at IS NULL ORDER BY s.name`, directiveId).map((r) => ({ ...r, system: label(r) }));
  const ids = visibleSystemIds(u);
  const rows = ids === "all" ? every : every.filter((r) => ids.includes(r.system_id));
  return { rows, hidden: every.length - rows.length };
}

/** Every directive, open ones first by compliance date, with a summary of the responses the user can see. */
export function directiveList(u: User, day = today()) {
  return all<Directive & { created_at: string }>("SELECT * FROM directives ORDER BY status = 'Closed', COALESCE(comply_due, '9999'), id DESC")
    .map((d) => { const { rows, hidden } = responsesFor(u, d.id); return { ...d, rows, hidden, sum: directiveSummary(d, rows, day) }; });
}

/** A system's directives and where its response to each stands (system overview, SI-5, reminders). */
export function systemDirectives(systemId: number, day = today()) {
  type Row = Directive & DirResponse & { directive_status: string; response_status: string };
  const sql = (where: string, by: string) => `SELECT d.*, d.status AS directive_status, r.status AS response_status, r.system_id, r.acknowledged_on, r.completed_on, r.extension_to, r.notes, r.artifact_id, r.poam_id
     FROM directive_systems r JOIN directives d ON d.id = r.directive_id ${where} ORDER BY ${by}d.status = 'Closed', COALESCE(d.comply_due, '9999')`;
  return perSystem("systemDirectives", systemId, () => all<Row>(sql("WHERE r.system_id = ?", ""), systemId), () => bySystemId(all<Row>(sql("", "r.system_id, "))), [])
    .map((x) => {
      const d = { ...x, status: x.directive_status };
      const r = { ...x, directive_id: x.id, status: x.response_status };
      return { d, r, k: responseState(d, r, day) };
    });
}

/** Responses waiting on the user: open directives, for systems where the user is the owner, ISSM or ISSO. */
export function myDirectiveWork(u: User, day = today()) {
  return all<{ id: number; system_id: number; system: string; acronym: string | null }>(
    `SELECT DISTINCT r.directive_id AS id, r.system_id, s.name AS system, s.acronym FROM directive_systems r JOIN directives d ON d.id = r.directive_id
     JOIN systems s ON s.id = r.system_id JOIN effective_roles e ON e.system_id = r.system_id AND e.user_id = ? AND e.role IN ('SO','ISSM','ISSO')
     WHERE d.status = 'Open' AND s.disposed_at IS NULL`, u.id)
    .flatMap((x) => {
      const d = getDirective(x.id)!;
      const r = get<DirResponse>("SELECT * FROM directive_systems WHERE directive_id = ? AND system_id = ?", x.id, x.system_id)!;
      const k = responseState(d, r, day);
      return k.state === "Done" || k.state === "Not met" ? [] : [{ d, r, k, system: label(x) }];
    })
    .sort((a, b) => (a.k.due ?? "9999").localeCompare(b.k.due ?? "9999"));
}

export function saveDirective(u: User, id: number | null, d: DirectiveInput) {
  if (!canManageDirectives(u)) throw new Error("Only administrators and ISSMs record directives.");
  const p = directiveProblem(d);
  if (p) throw new Error(p);
  if (id) {
    if (!getDirective(id)) throw new Error("Directive not found.");
    run(`UPDATE directives SET ${FIELDS.map((k) => `${k} = ?`).join(", ")}, updated_at = datetime('now') WHERE id = ?`, ...FIELDS.map((k) => d[k]), id);
    audit(u, "Updated security directive", { entity: "directive", id, details: { number: d.number } });
    return id;
  }
  const nid = Number(run(`INSERT INTO directives(${FIELDS.join(", ")}, created_by) VALUES (${FIELDS.map(() => "?").join(",")}, ?)`, ...FIELDS.map((k) => d[k]), u.id).lastInsertRowid);
  audit(u, "Recorded security directive", { entity: "directive", id: nid, details: { number: d.number, kind: d.kind, issuer: d.issuer } });
  return nid;
}

export function closeDirective(u: User, id: number, close: boolean, note: string) {
  if (!canManageDirectives(u)) throw new Error("Only administrators and ISSMs close directives.");
  const d = getDirective(id);
  if (!d) throw new Error("Directive not found.");
  // Closing again would overwrite when and why it was closed; reopening an open one would audit a reopen that didn't happen.
  if (close && d.status === "Closed") throw new Error("That directive is already closed.");
  if (!close && d.status !== "Closed") throw new Error("That directive is already open.");
  if (close && !note.trim()) throw new Error("Say why it is closed: finished, rescinded, or superseded by another order.");
  run("UPDATE directives SET status = ?, closed_note = ?, closed_at = ?, updated_at = datetime('now') WHERE id = ?", close ? "Closed" : "Open", close ? note.trim().slice(0, 2000) : "", close ? new Date().toISOString() : null, id);
  audit(u, close ? "Closed security directive" : "Reopened security directive", { entity: "directive", id, details: { number: d.number, note: close ? note.trim().slice(0, 300) : undefined } });
  return d.number;
}

/** Record (or clear, with no date) when the compliance report went to the issuer (SI-5 d). */
export function recordDirectiveReport(u: User, id: number, on: string, ref: string, day = today()) {
  if (!canManageDirectives(u)) throw new Error("Only administrators and ISSMs record the report to the issuer.");
  const d = getDirective(id);
  if (!d) throw new Error("Directive not found.");
  if (on && (!isDate(on) || on > day)) throw new Error("Give the date the report was sent, not in the future.");
  run("UPDATE directives SET reported_on = ?, reported_by = ?, report_ref = ?, updated_at = datetime('now') WHERE id = ?", on || null, on ? u.id : null, on ? ref.trim().slice(0, 300) : "", id);
  audit(u, on ? "Recorded directive compliance report" : "Cleared directive compliance report", { entity: "directive", id, details: { number: d.number, on: on || undefined, ref: on ? ref.trim().slice(0, 300) : undefined } });
  return d.number;
}

/**
 * Import directives from a spreadsheet. A number already recorded is skipped, or, with `update`, takes the file's
 * dates and text where they differ (blank cells keep what is recorded): how an amended order from the organization above,
 * passed on again, reaches the directive. Closed directives are never changed.
 */
export function importDirectives(u: User, file: { name: string; data: Buffer }, update = false) {
  if (!canManageDirectives(u)) throw new Error("Only administrators and ISSMs record directives.");
  const { items, errors } = directivesFromRows(readTable(file.name, file.data, hasColumns(/number|taskord|^id$/i, /title|subject/i)).rows, isoDate);
  if (!items.length) throw new Error(errors[0] ?? "No directives found.");
  const r = applyDirectives(u, items, errors, file.name, update);
  audit(u, "Imported security directives", { entity: "directive", details: { file: file.name, added: r.added, updated: r.updated, skipped: r.skipped, errors: errors.slice(0, 20) } });
  return r;
}

/**
 * Directives passed on from the organization above's RAMP (connected mode), as rows in the pass-on file's columns: new
 * ones are recorded and open ones brought up to date, closed ones left alone, each change audited. `actor` is the
 * administrator who asked, or null for the daily pull.
 */
export function applyPassedOnDirectives(actor: User | null, rows: string[][], source: string, from: string, closedAbove: { number: string; closed_at?: string | null; note?: string }[] = []) {
  const { items, errors } = directivesFromRows(rows, isoDate);
  const org = from.trim().slice(0, 200) || "the organization above";
  const r = items.length ? applyDirectives(actor, items, errors, source, true, org) : { added: 0, updated: 0, skipped: 0, errors, changes: [], addedNumbers: [] as string[] };
  // Open here and in the list again: the organization above reopened it. Closed there: flag it, once, for a person to close.
  const closed: { number: string; note: string }[] = [];
  let reopened = 0;
  tx(() => {
    const openKeys = new Set(items.map((d) => d.number.trim().toLowerCase()));
    for (const d of all<{ id: number; number: string }>("SELECT id, number FROM directives WHERE closed_above_at IS NOT NULL")) {
      if (openKeys.has(d.number.trim().toLowerCase())) { run("UPDATE directives SET closed_above_at = NULL, closed_above_note = '' WHERE id = ?", d.id); reopened++; }
    }
    const byKey = new Map(all<{ id: number; number: string; status: string; closed_above_at: string | null }>("SELECT id, number, status, closed_above_at FROM directives").map((d) => [d.number.trim().toLowerCase(), d]));
    for (const c of closedAbove.slice(0, 2000)) {
      const d = byKey.get(c.number.trim().toLowerCase());
      if (!d || d.closed_above_at || d.status === "Closed" || openKeys.has(c.number.trim().toLowerCase())) continue;
      const note = (c.note ?? "").trim().slice(0, 500), at = (typeof c.closed_at === "string" && isoDate(c.closed_at.slice(0, 10))) || new Date().toISOString().slice(0, 10);
      run("UPDATE directives SET closed_above_at = ?, closed_above_note = ? WHERE id = ?", at, note, d.id);
      audit(actor, "Security directive closed by the organization above", { entity: "directive", id: d.id, details: { number: d.number, from: org, on: at, note } });
      closed.push({ number: d.number, note });
    }
  });
  if (r.added || r.updated || errors.length || closed.length || reopened) audit(actor, "Received security directives from the organization above", { entity: "directive", details: { source, from: org, added: r.added, updated: r.updated, closed: closed.length, reopened, errors: errors.slice(0, 20) } });
  // The caller e-mails directive managers (receivedNotice): notify.ts reads reminder settings, which read directives.
  return { ...r, org, closed: closed.length, closedList: closed, reopened };
}

/** Everyone who records directives: active administrators and ISSMs. */
export const directiveManagerIds = () => all<{ id: number }>("SELECT id FROM users WHERE active = 1 AND (is_admin = 1 OR id IN (SELECT user_id FROM effective_roles WHERE role = 'ISSM'))").map((r) => r.id);

function applyDirectives(u: User | null, items: ReturnType<typeof directivesFromRows>["items"], errors: string[], source: string, update: boolean, from: string | null = null) {
  let added = 0, skipped = 0, updated = 0;
  const changes: { number: string; fields: string[] }[] = [], addedNumbers: string[] = [];
  tx(() => {
    const recorded = new Map(all<Directive>("SELECT * FROM directives").map((r) => [r.number.trim().toLowerCase(), r]));
    const have = new Set(recorded.keys()), seen = new Set<string>();
    for (const d of items) {
      const key = d.number.trim().toLowerCase();
      if (have.has(key)) {
        const old = recorded.get(key);
        if (!update || !old || old.status === "Closed" || seen.has(key)) { skipped++; continue; }
        seen.add(key);
        const ch = directiveUpdate(old, d), ks = Object.keys(ch) as (keyof DirectiveUpdate)[];
        if (!ks.length) { skipped++; continue; }
        const next = { ...old, ...ch };
        const p = directiveProblem(next);
        if (p) { errors.push(`${d.number}: not updated: ${p}`); continue; }
        run(`UPDATE directives SET ${ks.map((k) => `${k} = ?`).join(", ")}, updated_at = datetime('now')${from ? ", received_from = ?, received_at = datetime('now')" : ""} WHERE id = ?`, ...ks.map((k) => ch[k] ?? null), ...(from ? [from] : []), old.id);
        audit(u, "Updated security directive from import", { entity: "directive", id: old.id, details: { number: old.number, file: source,
          changed: Object.fromEntries(ks.map((k) => [k, k === "actions" ? "changed" : { from: old[k], to: ch[k] }])) } });
        changes.push({ number: old.number, fields: ks.map((k) => UPDATABLE[k]) });
        updated++;
        continue;
      }
      have.add(key);
      run(`INSERT INTO directives(${FIELDS.join(", ")}, created_by, received_from, received_at) VALUES (${FIELDS.map(() => "?").join(",")}, ?, ?, ${from ? "datetime('now')" : "NULL"})`, ...FIELDS.map((k) => d[k]), u?.id ?? null, from);
      addedNumbers.push(d.title ? `${d.number}: ${d.title}` : d.number);
      added++;
    }
  });
  return { added, updated, skipped, errors, changes, addedNumbers };
}

export function deleteDirective(u: User, id: number) {
  if (!u.is_admin) throw new Error("Only administrators delete directives; close it instead to keep the record.");
  const d = getDirective(id);
  if (!d) throw new Error("Directive not found.");
  const n = get<{ n: number }>("SELECT COUNT(*) AS n FROM directive_systems WHERE directive_id = ?", id)!.n;
  run("DELETE FROM directives WHERE id = ?", id);
  audit(u, "Deleted security directive", { entity: "directive", id, details: { number: d.number, responses: n } });
  return d.number;
}

/** Add systems to a directive: any system for administrators, otherwise those where the user is the owner or ISSM. */
export function assignSystems(u: User, id: number, systemIds: number[]) {
  const d = getDirective(id);
  if (!d) throw new Error("Directive not found.");
  if (d.status === "Closed") throw new Error("Reopen the directive to add systems.");
  const ids = [...new Set(systemIds)].filter((s) => Number.isInteger(s) && s > 0);
  if (!ids.length) throw new Error("Choose at least one system.");
  for (const s of ids) {
    const sys = getSystem(s);
    if (!sys || sys.disposed_at) throw new Error("System not found.");
    if (!canAssign(u, s)) throw new Error(`You need to be the system owner or ISSM of ${sys.name} to add it.`);
  }
  let added = 0;
  tx(() => { for (const s of ids) added += Number(run("INSERT INTO directive_systems(directive_id, system_id, updated_by) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", id, s, u.id).changes); });
  for (const s of ids) audit(u, "Applied security directive to system", { system: s, entity: "directive", id, details: { number: d.number } });
  return added;
}

/**
 * Open directives whose package search finds this system (in the affected range, or with a version to check) though
 * the system isn't on them yet: said when an SBOM is imported, so the system is added before the deadline passes it by.
 */
export function directivesNowMatching(u: User, systemId: number) {
  const out: { id: number; number: string; affected: boolean }[] = [];
  for (const d of all<Directive>("SELECT * FROM directives WHERE status = 'Open' AND pkg_query <> ''")) {
    if (get("SELECT 1 FROM directive_systems WHERE directive_id = ? AND system_id = ?", d.id, systemId)) continue;
    const c = packageCandidates(u, d);
    if (!c) continue;
    if (c.affected.includes(systemId)) out.push({ id: d.id, number: d.number, affected: c.ranged });
    else if (c.unknown.includes(systemId)) out.push({ id: d.id, number: d.number, affected: false });
  }
  return out;
}

/** The active systems not yet on a directive that the user may add: any for administrators, else those they own or are ISSM of. */
export function assignableSystems(u: User, id: number) {
  const on = new Set(all<{ system_id: number }>("SELECT system_id FROM directive_systems WHERE directive_id = ?", id).map((r) => r.system_id));
  return all<{ id: number }>("SELECT id FROM systems WHERE disposed_at IS NULL").map((s) => s.id).filter((s) => !on.has(s) && canAssign(u, s));
}

export function unassignSystem(u: User, id: number, systemId: number) {
  const d = getDirective(id);
  const r = get<DirResponse>("SELECT * FROM directive_systems WHERE directive_id = ? AND system_id = ?", id, systemId);
  if (!d || !r) throw new Error("That system isn't on this directive.");
  // A closed directive is the record of how each system responded; removing one would erase its response.
  if (d.status === "Closed") throw new Error("Reopen the directive to remove systems.");
  if (!canAssign(u, systemId)) throw new Error("You need to be the system owner or ISSM to remove it.");
  run("DELETE FROM directive_systems WHERE directive_id = ? AND system_id = ?", id, systemId);
  audit(u, "Removed system from security directive", { system: systemId, entity: "directive", id, details: { number: d.number, response: r.status, notes: r.notes.slice(0, 300) } });
}

export function saveResponse(u: User, id: number, systemId: number, input: ResponseInput, day = today()) {
  const d = getDirective(id);
  if (!d || !get("SELECT 1 FROM directive_systems WHERE directive_id = ? AND system_id = ?", id, systemId)) throw new Error("That system isn't on this directive.");
  if (!canRespond(u, systemId)) throw new Error("You need to be the system owner, ISSM or ISSO to respond.");
  const prev = get<DirResponse>("SELECT * FROM directive_systems WHERE directive_id = ? AND system_id = ?", id, systemId)!;
  const r = mergeResponse(prev, input, day);
  if (r.artifact_id && !get("SELECT 1 FROM artifacts WHERE id = ? AND system_id = ?", r.artifact_id, systemId)) throw new Error("Choose an artifact of this system.");
  const p = responseProblem(d, r, day);
  if (p) throw new Error(p);
  run(`UPDATE directive_systems SET ${RFIELDS.map((k) => `${k} = ?`).join(", ")}, updated_by = ?, updated_at = datetime('now') WHERE directive_id = ? AND system_id = ?`, ...RFIELDS.map((k) => r[k]), u.id, id, systemId);
  audit(u, "Recorded response to security directive", { system: systemId, entity: "directive", id, details: { number: d.number, status: r.status } });
}

/**
 * The same response for several systems at once, such as an ISSM recording that every enclave has applied a patch.
 * Blank fields keep each system's own value and each keeps its own evidence. All or nothing: if one system's response
 * would be refused, none is saved and the error names it.
 */
export function saveResponses(u: User, id: number, systemIds: number[], input: Omit<ResponseInput, "artifact_id">, day = today()) {
  const d = getDirective(id);
  if (!d) throw new Error("Directive not found.");
  const ids = [...new Set(systemIds)].filter((s) => Number.isInteger(s) && s > 0);
  if (!ids.length) throw new Error("Tick at least one system.");
  const planned = ids.map((sid) => {
    const prev = get<DirResponse & { name: string }>("SELECT r.*, s.name FROM directive_systems r JOIN systems s ON s.id = r.system_id WHERE r.directive_id = ? AND r.system_id = ?", id, sid);
    if (!prev) throw new Error("A ticked system isn't on this directive.");
    if (!canRespond(u, sid)) throw new Error(`You need to be the system owner, ISSM or ISSO of ${prev.name} to respond for it.`);
    const r = mergeResponse(prev, { ...input, artifact_id: null }, day, true);
    const p = responseProblem(d, r, day);
    if (p) throw new Error(`${prev.name}: ${p}`);
    return { sid, r };
  });
  tx(() => { for (const { sid, r } of planned) run(`UPDATE directive_systems SET ${RFIELDS.map((k) => `${k} = ?`).join(", ")}, updated_by = ?, updated_at = datetime('now') WHERE directive_id = ? AND system_id = ?`, ...RFIELDS.map((k) => r[k]), u.id, id, sid); });
  for (const { sid, r } of planned) audit(u, "Recorded response to security directive", { system: sid, entity: "directive", id, details: { number: d.number, status: r.status, bulk: planned.length } });
  return planned.length;
}

/** Open a POA&M item for the part of a directive a system hasn't met, and link it to the response. */
export function responsePoam(u: User, id: number, systemId: number, day = today()) {
  const d = getDirective(id);
  const r = get<DirResponse>("SELECT * FROM directive_systems WHERE directive_id = ? AND system_id = ?", id, systemId);
  if (!d || !r) throw new Error("That system isn't on this directive.");
  if (!canRespond(u, systemId)) throw new Error("You need to be the system owner, ISSM or ISSO to open a POA&M item.");
  if (r.poam_id && get("SELECT 1 FROM poam_items WHERE id = ?", r.poam_id)) throw new Error(`POA&M item #${r.poam_id} already tracks it.`);
  if (DONE.has(r.status)) throw new Error(`The response is ${r.status}: nothing is left to track.`);
  const rev = getSystem(systemId)!.control_rev;
  const control = parseControlId(firstControl(d.controls), rev);
  const k = responseState(d, r, day);
  const due = r.extension_to && r.extension_to > day ? r.extension_to : d.comply_due && d.comply_due > day ? d.comply_due : addDays(day, 30);
  const pid = tx(() => {
    const pid = Number(run("INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, status, scheduled_completion) VALUES (?,?,?,?,?,?,?,?)",
      systemId, control, `Not yet compliant with ${d.number}: ${d.title}`.slice(0, 300),
      [`Issued by ${d.issuer || "the issuing organization"}${d.issued_on ? ` on ${d.issued_on}` : ""}; compliance ${d.comply_due ? `due ${d.comply_due}` : "date not given"}${r.extension_to ? `, extended to ${r.extension_to}` : ""}.`,
        d.actions && `Required actions: ${d.actions}`, r.notes && `Response (${r.status}): ${r.notes}`].filter(Boolean).join("\n"),
      "Security directive", k.state === "Overdue" ? "High" : "Moderate", "Open", due).lastInsertRowid);
    run("UPDATE directive_systems SET poam_id = ?, updated_by = ?, updated_at = datetime('now') WHERE directive_id = ? AND system_id = ?", pid, u.id, id, systemId);
    return pid;
  });
  audit(u, "Created POA&M item from security directive", { system: systemId, entity: "poam", id: pid, details: { directive: d.number } });
  return pid;
}

/**
 * The systems a directive's package search finds, among those the user can see: in the affected range, with a version
 * that can't be placed (to check), or, with no range, every system that has the package.
 */
export function packageCandidates(u: User, d: Directive) {
  if (!d.pkg_query.trim()) return null;
  const r = findPackages(u, d.pkg_query, d.pkg_versions);
  if (!r.query || r.error) return null;
  const pick = (f: (a: boolean | null) => boolean) => [...new Set(r.hits.filter((h) => f(h.affected)).map((h) => h.system_id))];
  return r.range.length ? { affected: pick((a) => a === true), unknown: pick((a) => a === null), ranged: true, search: r } : { affected: pick(() => true), unknown: [] as number[], ranged: false, search: r };
}
