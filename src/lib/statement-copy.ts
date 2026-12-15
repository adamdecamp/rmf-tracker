import "server-only";
import { all, get, q, run, tx } from "./db";
import { audit, assertRole, canView, visibleSystemIds, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { getSystem, systemControls } from "./systems";
import { bareId, revOf, withRev, type Rev } from "./rev";
import {
  planCopy, chooseCopies, classificationProblem, groupOffers, orgStatementProblem, parseSource, sourceTag, fileSourceName, ORG_SOURCE_NAME, RAMP_SOURCE_NAME,
  type CopyFrom, type CopyOptions, type CopyPlan, type CopyRow, type CopySource, type CopyTarget,
} from "./statement-copy-core";
import { parseTemplateTag } from "./system-template-core";
import { deployment, rampStatements } from "./ramp-package";

export * from "./statement-copy-core";

/* ---------- the organization's standard statements ---------- */

export type OrgStatement = { control_id: string; statement: string; note: string; updated_by: string | null; updated_at: string | null };

/** The organization's standard statement for one control, if it has one. */
export const orgStatement = (controlId: string) => get<OrgStatement>(
  "SELECT o.control_id, o.statement, o.note, u.display_name AS updated_by, o.updated_at FROM org_statements o LEFT JOIN users u ON u.id = o.updated_by WHERE o.control_id = ?", controlId);

/** Every standard statement of one catalog revision, in catalog order. */
export const orgStatements = (rev: Rev) => all<OrgStatement & { label: string; title: string; family_id: string }>(
  `SELECT o.control_id, o.statement, o.note, u.display_name AS updated_by, o.updated_at, c.label, c.title, c.family_id
   FROM org_statements o JOIN controls c ON c.id = o.control_id LEFT JOIN users u ON u.id = o.updated_by WHERE c.rev = ? ORDER BY c.family_id, c.sort_id`, rev);

/** How many standard statements each revision has. */
export const orgStatementCounts = () => new Map(all<{ rev: Rev; n: number }>("SELECT c.rev, COUNT(*) AS n FROM org_statements o JOIN controls c ON c.id = o.control_id GROUP BY c.rev").map((r) => [r.rev, r.n]));

/**
 * Set, change or (with a blank statement) remove the organization's standard statement for a control. Administrators
 * only: every user can read these, and every system can start from them.
 */
export function saveOrgStatement(u: User, controlId: string, statement: string, note: string): "saved" | "removed" | "unchanged" {
  if (!u.is_admin) throw new Error("Only an administrator can set the organization's standard statements.");
  const c = get<{ label: string }>("SELECT label FROM controls WHERE id = ?", controlId);
  if (!c) throw new Error("That control is not in the catalog.");
  const text = statement.trim(), about = note.trim();
  const problem = orgStatementProblem(text, about);
  if (problem) throw new Error(problem);
  const prior = get<{ statement: string; note: string }>("SELECT statement, note FROM org_statements WHERE control_id = ?", controlId);
  if (!text) {
    if (!prior) return "unchanged";
    run("DELETE FROM org_statements WHERE control_id = ?", controlId);
    audit(u, "Removed the organization's standard statement for a control", { entity: "org_statement", id: controlId, details: { control: c.label } });
    return "removed";
  }
  if (prior && prior.statement === text && prior.note === about) return "unchanged";
  run(`INSERT INTO org_statements(control_id, statement, note, updated_by, updated_at) VALUES (?,?,?,?,datetime('now'))
    ON CONFLICT(control_id) DO UPDATE SET statement = excluded.statement, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at`, controlId, text, about, u.id);
  audit(u, "Set the organization's standard statement for a control", { entity: "org_statement", id: controlId, details: { control: c.label, characters: text.length } });
  return "saved";
}

/* ---------- copying into a system ---------- */

const classificationOf = (systemId: number) => get<{ classification: string }>("SELECT classification FROM registrations WHERE system_id = ?", systemId)?.classification ?? "";
const shortName = (s: { name: string; acronym: string | null }) => s.acronym || s.name;
/** SQL for a control id without its revision prefix (the rule of bareId). */
const BARE = (col: string) => `CASE WHEN ${col} LIKE 'r4!_%' ESCAPE '!' THEN substr(${col}, 4) ELSE ${col} END`;

export type SourceSystem = { id: number; name: string; acronym: string | null; rev: Rev; disposed: boolean; n: number; problem: string | null };

/**
 * Where a system's statements could be copied from: how many of its selected controls the organization has a standard
 * statement for, and the other systems this user can open that have a statement for at least one of them (live systems
 * first, then by name). A system whose classification is higher is listed with the reason it cannot be used;
 * `classification` is the receiving system's own, empty when not recorded.
 */
export function copySources(u: User, systemId: number): { org: number; systems: SourceSystem[]; classification: string } {
  const mine = new Set(all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ? AND included = 1", systemId).map((r) => bareId(r.control_id)));
  const org = new Set(all<{ control_id: string }>("SELECT control_id FROM org_statements").map((r) => bareId(r.control_id)).filter((id) => mine.has(id))).size;
  const vis = visibleSystemIds(u);
  const to = { classification: classificationOf(systemId) };
  if (!mine.size || (vis !== "all" && !vis.filter((id) => id !== systemId).length)) return { org, systems: [], ...to };
  const only = vis === "all" ? "" : `AND sc.system_id IN (${vis.map(() => "?").join(",")})`;
  const counts = all<{ id: number; n: number }>(
    `WITH mine(bare) AS (SELECT DISTINCT ${BARE("control_id")} FROM system_controls WHERE system_id = ? AND included = 1)
     SELECT sc.system_id AS id, COUNT(*) AS n FROM system_controls sc
     WHERE sc.system_id <> ? ${only} AND sc.included = 1 AND TRIM(sc.impl_statement) <> '' AND ${BARE("sc.control_id")} IN (SELECT bare FROM mine)
     GROUP BY sc.system_id`, systemId, systemId, ...(vis === "all" ? [] : vis));
  if (!counts.length) return { org, systems: [], ...to };
  const n = new Map(counts.map((c) => [c.id, c.n]));
  const systems = all<{ id: number; name: string; acronym: string | null; control_rev: Rev; disposed_at: string | null; classification: string }>(
    "SELECT s.id, s.name, s.acronym, s.control_rev, s.disposed_at, COALESCE(r.classification, '') AS classification FROM systems s LEFT JOIN registrations r ON r.system_id = s.id")
    .filter((s) => n.has(s.id))
    .map((s) => ({ id: s.id, name: s.name, acronym: s.acronym, rev: s.control_rev, disposed: !!s.disposed_at, n: n.get(s.id)!, problem: classificationProblem({ name: shortName(s), classification: s.classification }, to) }))
    .sort((a, b) => Number(a.disposed) - Number(b.disposed) || a.name.localeCompare(b.name) || a.id - b.id);
  return { org, systems, ...to };
}

/** The system's controls as the copy sees them, optionally one family's. */
function targetRows(systemId: number, family?: string): CopyTarget[] {
  const params = new Map(all<{ control_id: string; params: string }>(
    "SELECT sc.control_id, c.params FROM system_controls sc JOIN controls c ON c.id = sc.control_id WHERE sc.system_id = ? AND c.params <> '[]'", systemId)
    .map((r) => [r.control_id, (JSON.parse(r.params) as { id: string }[]).map((p) => p.id)]));
  return systemControls(systemId, family ? "AND c.family_id = ?" : "", ...(family ? [family] : [])).map((r) => ({
    control_id: r.control_id, label: r.label, title: r.title, included: r.included, control_type: r.control_type, provider: r.provider_name ?? "", inherited_from: r.inherited_from,
    impl_statement: r.impl_statement, responsible_role: r.responsible_role, param_values: r.param_values, params: params.get(r.control_id) ?? [],
  }));
}

type Offered = { problem: string } | { problem: null; name: string; rev: Rev | null; id?: number; from: CopyFrom[] };

/**
 * The statements a source offers and what to call it, or why this user may not copy from it into this system: a system
 * they cannot open, the system itself, or one whose classification is higher than the receiving system's.
 */
function offered(u: User, systemId: number, source: CopySource): Offered {
  if (source.kind === "org") return { problem: null, name: ORG_SOURCE_NAME, rev: null, from: all<{ control_id: string; statement: string }>("SELECT control_id, statement FROM org_statements") };
  if (source.kind === "ramp") return { problem: null, name: RAMP_SOURCE_NAME, rev: "rev5", from: rampStatements(deployment()) };
  if (source.kind === "file") {
    // A Word SSP uploaded to this system (ssp-import.ts); one uploaded to another system is not offered here.
    const f = get<{ file_name: string; rev: Rev; statements: string }>("SELECT file_name, rev, statements FROM ssp_imports WHERE id = ? AND system_id = ?", source.id, systemId);
    if (!f) return { problem: "That Word file is no longer here. Upload it again." };
    return { problem: null, name: fileSourceName(f.file_name), rev: f.rev, from: JSON.parse(f.statements) as CopyFrom[] };
  }
  const s = source.id === systemId ? undefined : getSystem(source.id);
  // One answer for a system that does not exist and one this user cannot open, so the form does not reveal which.
  if (!s || !canView(u, s.id)) return { problem: "Choose a system you can open, other than this one, to copy from." };
  const problem = classificationProblem({ name: shortName(s), classification: classificationOf(s.id) }, { classification: classificationOf(systemId) });
  if (problem) return { problem };
  const from = systemControls(s.id, "AND sc.included = 1 AND sc.impl_statement <> ''").map((r) => ({
    control_id: r.control_id, statement: r.impl_statement, responsible_role: r.responsible_role, param_values: r.param_values, control_type: r.control_type, provider: r.provider_name ?? "", copied: !!r.copied_from,
  }));
  return { problem: null, name: shortName(s), rev: s.control_rev, id: s.id, from };
}

export type CopyPreview = { problem: string } | { problem: null; name: string; rev: Rev | null; rows: CopyRow[] };

/**
 * What copying from a source would do to each of a system's controls (optionally one family's), or why that source
 * cannot be used; nothing is changed. The caller has checked that the user can open the receiving system.
 */
export function copyPreview(u: User, systemId: number, source: CopySource, family?: string): CopyPreview {
  const o = offered(u, systemId, source);
  if (o.problem !== null) return { problem: o.problem };
  return { problem: null, name: o.name, rev: o.rev, rows: planCopy(targetRows(systemId, family), o.from, o.name, o.id) };
}

/**
 * Copy the ticked statements into a system. The user needs an editor role on the receiving system and must be able to
 * open the source. `fill` and `replace` are the ticked controls as the preview offered them (the control's id with the
 * fingerprint of both statements); the plan is worked out again from what is stored now, so a control whose statement
 * changed since the preview is left alone, and a statement is replaced only where that was ticked. Each copied statement
 * is marked with its source until someone reviews it for this system.
 */
export function copyStatements(u: User, systemId: number, source: CopySource, fill: string[], replace: string[], opts: CopyOptions): { plan: CopyPlan; name: string } {
  assertRole(u, systemId, EDITOR_ROLES, "document control implementation");
  if (!fill.length && !replace.length) throw new Error("Tick the controls to copy first.");
  const tag = sourceTag(source);
  return tx(() => {
    const o = offered(u, systemId, source);
    if (o.problem !== null) throw new Error(o.problem);
    const plan = chooseCopies(planCopy(targetRows(systemId), o.from, o.name, o.id), fill, replace, opts);
    for (const a of plan.apply) {
      const sets = ["impl_statement = ?"], args: (string | number)[] = [a.statement];
      if (a.role) { sets.push("responsible_role = ?"); args.push(a.role); }
      if (Object.keys(a.params).length) {
        const cur = get<{ param_values: string }>("SELECT param_values FROM system_controls WHERE system_id = ? AND control_id = ?", systemId, a.control_id);
        let have: Record<string, string> = {};
        try { have = JSON.parse(cur?.param_values || "{}"); } catch { /* unreadable values are replaced by the copied ones */ }
        sets.push("param_values = ?"); args.push(JSON.stringify({ ...have, ...a.params }));
      }
      run(`UPDATE system_controls SET ${sets.join(", ")}, updated_at = datetime('now') WHERE system_id = ? AND control_id = ?`, ...args, systemId, a.control_id);
      // The mark goes on after the text: changing a marked statement clears its mark (the trigger in db.ts), and this is the new copy.
      run("UPDATE system_controls SET copied_from = ?, copied_at = datetime('now') WHERE system_id = ? AND control_id = ?", tag, systemId, a.control_id);
    }
    if (plan.apply.length) audit(u, "Copied implementation statements", { system: systemId, details: {
      from: tag, source: o.name, controls: plan.apply.map((a) => a.label), replaced: plan.apply.filter((a) => a.replaced).map((a) => a.label), skipped: plan.skipped.length,
      with_role: plan.apply.filter((a) => a.role).length, with_parameters: plan.apply.filter((a) => Object.keys(a.params).length).length,
    } });
    return { plan, name: o.name };
  });
}

/* ---------- on a control's page ---------- */

/** `groups[n].statement` is the statement of `groups[n].systems[0]` as stored, which is the system a copy names as its source. */
export type Offers = { org: OrgStatement | null; groups: { statement: string; systems: { id: number; name: string }[] }[]; more: number };

/**
 * Statements a control with none could start from: the organization's standard statement, and what other live systems
 * this user can open wrote for the same control (grouped where they read the same). Systems at a higher classification
 * are left out, and so is a statement that is itself a copy nobody has reviewed yet.
 */
export function statementOffers(u: User, systemId: number, controlId: string): Offers {
  const ids = [withRev("rev5", controlId), withRev("rev4", controlId)];
  const orgs = all<{ control_id: string }>("SELECT control_id FROM org_statements WHERE control_id IN (?, ?)", ...ids).map((r) => r.control_id);
  const orgId = orgs.find((id) => revOf(id) === revOf(controlId)) ?? orgs[0];
  const org = orgId ? orgStatement(orgId) ?? null : null;
  const vis = visibleSystemIds(u);
  // From the systems to their control (two primary-key lookups each), not across every system's controls.
  const rows = vis !== "all" && !vis.length ? [] : all<{ id: number; name: string; acronym: string | null; statement: string; classification: string }>(
    `SELECT s.id, s.name, s.acronym, sc.impl_statement AS statement, COALESCE(r.classification, '') AS classification
     FROM systems s JOIN system_controls sc ON sc.system_id = s.id AND sc.control_id IN (?, ?) LEFT JOIN registrations r ON r.system_id = s.id
     WHERE s.id <> ? AND s.disposed_at IS NULL AND sc.included = 1 AND sc.impl_statement <> '' AND sc.copied_from IS NULL ${vis === "all" ? "" : `AND s.id IN (${vis.map(() => "?").join(",")})`}`,
    ...ids, systemId, ...(vis === "all" ? [] : vis));
  const to = { classification: classificationOf(systemId) };
  const g = groupOffers(rows.filter((r) => !classificationProblem({ name: r.name, classification: r.classification }, to)).map((r) => ({ id: r.id, name: shortName(r), statement: r.statement })));
  return { org, ...g };
}

/** The system's selected controls whose statement is a copy nobody has reviewed yet, as labels in catalog order. */
export const copiedWaiting = (systemId: number) => all<{ label: string }>(
  "SELECT c.label FROM system_controls sc JOIN controls c ON c.id = sc.control_id WHERE sc.system_id = ? AND sc.included = 1 AND sc.copied_from IS NOT NULL ORDER BY c.family_id, c.sort_id", systemId).map((r) => r.label);

/**
 * Where a control's copied statement came from, for this user: the source's name and, where they can open it and it
 * still has the control, the page to compare with. A system they cannot open is "another system".
 */
export async function copiedSource(u: User, tag: string | null | undefined, controlId: string): Promise<{ name: string; href: string | null } | null> {
  const tid = parseTemplateTag(tag);
  if (tid) {
    const t = await q.get<{ name: string }>("SELECT name FROM system_templates WHERE id = ?", tid);
    return t ? { name: `the template ${t.name}`, href: `/organization/templates#t-${tid}` } : { name: "a deleted template", href: null };
  }
  const s = parseSource(tag);
  if (!s) return null;
  if (s.kind === "ramp") return { name: RAMP_SOURCE_NAME, href: u.is_admin ? "/admin/ramp-package" : null };
  if (s.kind === "file") {
    const f = await q.get<{ file_name: string; system_id: number }>("SELECT file_name, system_id FROM ssp_imports WHERE id = ?", s.id);
    return f ? { name: fileSourceName(f.file_name), href: `/systems/${f.system_id}/controls/copy?source=file:${s.id}` } : { name: "a Word file since removed", href: null };
  }
  if (s.kind === "org") {
    const ids = (await q.all<{ control_id: string }>("SELECT control_id FROM org_statements WHERE control_id IN (?, ?)", withRev("rev5", controlId), withRev("rev4", controlId))).map((r) => r.control_id);
    const id = ids.find((x) => revOf(x) === revOf(controlId)) ?? ids[0];
    return { name: ORG_SOURCE_NAME, href: id ? `/catalog/${id}` : null };
  }
  const sys = canView(u, s.id) ? getSystem(s.id) : undefined;
  if (!sys) return { name: "another system", href: null };
  const there = withRev(sys.control_rev, controlId);
  return { name: shortName(sys), href: (await q.get("SELECT 1 AS x FROM system_controls WHERE system_id = ? AND control_id = ?", sys.id, there)) ? `/systems/${sys.id}/controls/${there}` : null };
}

/** Names the source a statement was copied from, for this user: a system they cannot open is "another system". */
export async function sourceNamer(u: User): Promise<(tag: string | null | undefined) => string> {
  const vis = visibleSystemIds(u);
  const templates = new Map((await q.all<{ id: number; name: string }>("SELECT id, name FROM system_templates")).map((r) => [r.id, r.name]));
  const files = new Map((await q.all<{ id: number; file_name: string }>("SELECT id, file_name FROM ssp_imports")).map((r) => [r.id, r.file_name]));
  return (tag) => {
    const tid = parseTemplateTag(tag);
    if (tid) return templates.has(tid) ? `template ${templates.get(tid)}` : "a deleted template";
    const s = parseSource(tag);
    if (!s) return "";
    if (s.kind === "org") return ORG_SOURCE_NAME;
    if (s.kind === "ramp") return RAMP_SOURCE_NAME;
    if (s.kind === "file") return files.has(s.id) ? fileSourceName(files.get(s.id)!) : "a Word file since removed";
    const sys = vis === "all" || vis.includes(s.id) ? getSystem(s.id) : undefined;
    return sys ? shortName(sys) : "another system";
  };
}
