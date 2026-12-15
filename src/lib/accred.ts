import "server-only";
import { all, get, run } from "./db";
import { perSystem, systemRows, bySystemId } from "./org-batch";
import { audit, hasRole, type User } from "./auth";
import { EDITOR_ROLES, WORKFLOWS } from "./rmf";
import { getSystem, lastWorkflow, overallImpact } from "./systems";
import { registration } from "./registration";
import { fr26, frResponses } from "./fedramp26";
import { frRules, frKsis, frStanding, frResponseMap, frResponseFor, frProfile } from "./fedramp26-core";
import { frRule } from "./fedramp-ver-core";
import { cpoFor } from "./fedramp-cpo";
import { mktProduct, mktStatus } from "./fedramp-mkt";
import { bareId } from "./rev";
import type { Reminder } from "./reminder-core";
import { programOn } from "./modules";
import { evaluate, deadlines, valuesProblem, withEntered, type Program, type Facts, type ItemState, type Values } from "./accred-core";
import { FEDRAMP_PROGRAM, bslId } from "./accred-fedramp";
import { ICD503_PROGRAM } from "./accred-icd503";
import { GOVRAMP_PROGRAM } from "./accred-govramp";
import { TXRAMP_PROGRAM } from "./accred-txramp";
import { JSIG_PROGRAM } from "./accred-jsig";
export * from "./accred-core";

/** Every program RAMP has a workflow for. */
export const PROGRAMS: Program[] = [FEDRAMP_PROGRAM, GOVRAMP_PROGRAM, TXRAMP_PROGRAM, ICD503_PROGRAM, JSIG_PROGRAM];
/** The programs whose modules are turned on. */
export const activePrograms = () => PROGRAMS.filter((p) => programOn(p.id));
export const programById = (id: string) => activePrograms().find((p) => p.id === id) ?? null;

/** What the programs' automatic checks read about a system. */
export function facts(systemId: number): Facts {
  const s = getSystem(systemId)!, r = registration(systemId);
  const f: Facts = { systemId, systemName: s.name, baseline: s.baseline, rev: s.control_rev, fedrampBaseline: !!s.baseline?.startsWith("fedramp-"),
    frType: r.fr_type, frPath: r.fr_path, frClass: r.fr_class, frId: r.fr_id, nss: r.nss, classification: r.classification, cloudModel: r.cloud_model,
    networks: r.networks, impact: overallImpact(s), conmonStrategy: !!s.conmon_strategy?.trim() };
  // The offering in the loaded FedRAMP Marketplace data, for programs that accept a FedRAMP status.
  const mp = r.fr_id ? mktProduct(r.fr_id) : undefined;
  f.mkt = mp ? { id: mp.id, status: mp.status, impact: mp.impact, authType: mp.authType, asOf: mktStatus().lastChange } : null;
  // Internal sign-offs of the programs (approval workflows tagged with a program), latest status of each.
  f.signoffs = Object.fromEntries(Object.keys(WORKFLOWS).filter((k) => WORKFLOWS[k].program).map((k) => [k, lastWorkflow(systemId, k)?.status ?? null]));
  // Roles, privacy, interconnections, findings and continuous monitoring, which several programs check.
  // Each role's holders and current written appointments, read once for all systems inside orgBatch (the reminders).
  // A disabled account can't sign or assess, so only active role holders count.
  type Held = { role: string; id: number; name: string };
  // Roles granted on the system's organization unit count, as they do for every permission (effective_roles).
  const heldSql = (where: string, by: string) => `SELECT DISTINCT ${by ? "sr.system_id, " : ""}sr.role, sr.user_id AS id, u.display_name AS name FROM effective_roles sr JOIN users u ON u.id = sr.user_id
    WHERE ${where} AND sr.role IN ('AO', 'SCA', 'SO') AND u.active = 1 ORDER BY ${by}u.display_name`;
  const held = systemRows<Held>("accredHolders", systemId, "sr.system_id", heldSql, true);
  const apptSql = (where: string, by: string) => `SELECT ${by ? "ra.system_id, " : ""}ra.role, u.display_name AS name FROM role_appointments ra JOIN users u ON u.id = ra.user_id
    WHERE EXISTS (SELECT 1 FROM effective_roles sr WHERE sr.system_id = ra.system_id AND sr.user_id = ra.user_id AND sr.role = ra.role) AND ${where} AND ra.role IN ('AO', 'SCA') AND u.active = 1 AND (ra.expires_on IS NULL OR ra.expires_on >= date('now')) ORDER BY ${by}u.display_name`;
  const appts = systemRows<{ role: string; name: string }>("accredAppointed", systemId, "ra.system_id", apptSql, true);
  const holders = (role: string) => held.filter((x) => x.role === role).map((x) => x.name);
  f.aoUsers = holders("AO");
  f.scaUsers = holders("SCA");
  f.soUsers = holders("SO");
  // Written appointments that count: held by someone who still has the role, and not past their end date.
  const appointed = (role: string) => appts.filter((x) => x.role === role).map((x) => x.name);
  const holderIds = (role: string) => held.filter((x) => x.role === role).map((x) => x.id);
  f.aoIds = holderIds("AO");
  f.scaIds = holderIds("SCA");
  f.aoAppointed = appointed("AO");
  f.scaAppointed = appointed("SCA");
  f.conf = s.conf;
  const onSystem = new Set(systemRows<{ control_id: string }>("accredNonTailorable", systemId, "system_id", (where, by) =>
    `SELECT control_id${by ? ", system_id" : ""} FROM system_controls WHERE ${where} AND included = 1 AND control_id IN ('ac-6.1', 'sa-22', 'sc-28', 'r4_ac-6.1', 'r4_sa-22', 'r4_sc-28')`, true).map((x) => bareId(x.control_id)));
  f.nonTailorableMissing = [["ac-6.1", "AC-6(1)"], ["sa-22", "SA-22"], ["sc-28", "SC-28"]].filter(([id]) => !onSystem.has(id)).map(([, label]) => label);
  const counts = perSystem("accredCounts", systemId, () => get<{ impl: number; ots: number }>(`SELECT SUM(inherited_from IS NULL AND TRIM(impl_statement) = '') AS impl,
      SUM(assess_status = 'Other Than Satisfied') AS ots FROM system_controls WHERE system_id = ? AND included = 1`, systemId)!,
    () => new Map(all<{ system_id: number; impl: number; ots: number }>(`SELECT system_id, SUM(inherited_from IS NULL AND TRIM(impl_statement) = '') AS impl,
      SUM(assess_status = 'Other Than Satisfied') AS ots FROM system_controls WHERE included = 1 GROUP BY system_id`).map((x) => [x.system_id, { impl: x.impl, ots: x.ots }])), { impl: 0, ots: 0 });
  f.implMissing = counts.impl ?? 0;
  f.privacy = systemRows<{ status: string; collects_pii: string }>("accredPrivacy", systemId, "system_id", (where, by) => `SELECT status, collects_pii${by ? ", system_id" : ""} FROM privacy_assessments WHERE ${where}`, true)[0] ?? null;
  f.interconnections = systemRows("accredInterconnections", systemId, "system_id", (where, by) =>
    `SELECT name, agreement_type, expiration_date, last_review, signed_date${by ? ", system_id" : ""} FROM interconnections WHERE ${where} AND status = 'Active'${by ? ` ORDER BY ${by}rowid` : ""}`, true);
  f.findings = counts.ots ?? 0;
  f.poamItems = perSystem("accredPoamItems", systemId, () => get<{ n: number }>("SELECT COUNT(*) AS n FROM poam_items WHERE system_id = ?", systemId)!.n,
    () => new Map(all<{ system_id: number; n: number }>("SELECT system_id, COUNT(*) AS n FROM poam_items GROUP BY system_id").map((x) => [x.system_id, x.n])), 0);
  f.lastAuthorization = systemRows<{ decision: string; decision_date: string; termination_date: string | null }>("accredLastAuthorization", systemId, "system_id", (where, by) =>
    `SELECT decision, decision_date, termination_date${by ? ", system_id" : ""} FROM authorizations WHERE ${where} ORDER BY ${by}decision_date DESC, id DESC${by ? "" : " LIMIT 1"}`, true)[0] ?? null;
  f.lastConmon = perSystem("accredLastConmon", systemId, () => get<{ m: string | null }>("SELECT MAX(month) AS m FROM conmon_reports WHERE system_id = ?", systemId)!.m,
    () => new Map(all<{ system_id: number; m: string }>("SELECT system_id, MAX(month) AS m FROM conmon_reports GROUP BY system_id").map((x) => [x.system_id, x.m])), null);
  // FedRAMP: the package's parts, the class's control list, blank parameters, the sign-off and the Marketplace listing.
  if (f.frType || f.fedrampBaseline) {
    const d = fr26(), prof = frProfile(r.fr_type, r.fr_path, r.fr_class), resp = frResponseMap(frResponses(systemId));
    f.cpoGaps = cpoFor(systemId).gaps;
    f.mustUnanswered = prof ? frStanding(frRules(d, prof), null, resp).mustUnrecorded.length : 0;
    f.ksisUnanswered = prof?.type === "20x" ? frKsis(d, prof.cls).filter((k) => k.statement && !frResponseFor(resp, "KSI", k.id)?.stance).length : 0;
    const included = new Set(all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ? AND included = 1", systemId).map((x) => bareId(x.control_id)));
    const bsl = r.fr_class ? frRule(d, "FRC-CSF-BSL")?.varies_by_class?.[r.fr_class.toLowerCase()]?.rev5_controls_list as Record<string, string[]> | undefined : undefined;
    const ids = bsl ? Object.values(bsl).flat().map(bslId).filter((x): x is string => !!x) : null;
    f.bslTotal = ids?.length ?? 0;
    f.bslMissing = ids ? ids.filter((id) => !included.has(id)).map((id) => id.toUpperCase().replace(/\.(\d+)$/, "($1)")) : null;
    f.blankParams = all<{ param_values: string; params: string }>("SELECT sc.param_values, c.params FROM system_controls sc JOIN controls c ON c.id = sc.control_id WHERE sc.system_id = ? AND sc.included = 1 AND c.params <> '[]'", systemId)
      .reduce((n, x) => { const pv = JSON.parse(x.param_values || "{}") as Record<string, string>; return n + (JSON.parse(x.params) as { id: string }[]).filter((p) => !(pv[p.id] ?? "").trim()).length; }, 0);
    f.ocrCount = get<{ n: number }>("SELECT COUNT(*) AS n FROM fr_ocr_reports WHERE system_id = ?", systemId)!.n;
    f.marketplaceStatus = r.fr_id ? mktProduct(r.fr_id)?.status ?? null : null;
  }
  return f;
}

type Row = { item_id: string; vals: string; attested: number; by: string | null; updated_at: string | null };
export function itemStates(systemId: number, program: string): Record<string, ItemState> {
  return Object.fromEntries(perSystem(`itemStates:${program}`, systemId,
    () => all<Row>("SELECT a.item_id, a.vals, a.attested, u.display_name AS by, a.updated_at FROM accred_items a LEFT JOIN users u ON u.id = a.updated_by WHERE a.system_id = ? AND a.program = ?", systemId, program),
    () => bySystemId(all<Row & { system_id: number }>("SELECT a.system_id, a.item_id, a.vals, a.attested, u.display_name AS by, a.updated_at FROM accred_items a LEFT JOIN users u ON u.id = a.updated_by WHERE a.program = ?", program), true), [])
    .map((x) => [x.item_id, { values: JSON.parse(x.vals || "{}") as Values, attested: !!x.attested, by: x.by, at: x.updated_at }]));
}

/** Where a system stands in a program. */
export function programStatus(systemId: number, programId: string, today = new Date().toISOString().slice(0, 10), f: Facts = facts(systemId)) {
  const p = programById(programId);
  return p ? statusIn(systemId, p, today, f) : null;
}
function statusIn(systemId: number, p: Program, today: string, f: Facts) {
  const states = itemStates(systemId, p.id);
  return { program: p, facts: f, applies: p.appliesTo(withEntered(f, states)), ...evaluate(p, f, states, today) };
}

/**
 * Where a system stands in each active program (facts gathered once, and not at all with no program on). Loops over
 * systems pass `programs` (activePrograms(), read once) rather than reading the module settings for every system.
 */
export const allPrograms = (systemId: number, today = new Date().toISOString().slice(0, 10), programs: Program[] = activePrograms()) => {
  if (!programs.length) return [];
  const f = facts(systemId);
  return programs.map((p) => statusIn(systemId, p, today, f));
};
/** The programs that apply to a system, with where it stands in each (facts gathered once). */
export const systemPrograms = (systemId: number, today = new Date().toISOString().slice(0, 10), programs: Program[] = activePrograms()) => allPrograms(systemId, today, programs).filter((x) => x.applies);

/** Record an item's values or attestation (editors of the system). Artifacts must be the system's own. */
export function saveItem(u: User, systemId: number, programId: string, itemId: string, x: { values?: Values; attested?: boolean }) {
  if (!hasRole(u, systemId, EDITOR_ROLES)) throw new Error("You need the SO, ISSM, ISSO, CCP or PO role on this system to record accreditation steps.");
  const p = programById(programId);
  const item = p?.stages.flatMap((s) => s.items).find((i) => i.id === itemId);
  if (!p || !item) throw new Error("Unknown step.");
  if (item.kind === "auto" || item.kind === "signoff") throw new Error("This step is checked from RAMP's records; there is nothing to enter.");
  const values: Values = Object.fromEntries((item.fields ?? []).map((f) => [f.key, (x.values?.[f.key] ?? "").trim().slice(0, 2000)]));
  const prob = valuesProblem(item, values);
  if (prob) throw new Error(prob);
  for (const f of item.fields ?? []) if (f.kind === "artifact" && values[f.key] && !get("SELECT 1 AS x FROM artifacts WHERE id = ? AND system_id = ?", Number(values[f.key]), systemId)) throw new Error(`${f.label}: choose one of this system's artifacts.`);
  const attested = item.kind === "attest" ? !!x.attested : false;
  run(`INSERT INTO accred_items(system_id, program, item_id, vals, attested, updated_by, updated_at) VALUES (?,?,?,?,?,?,datetime('now'))
    ON CONFLICT(system_id, program, item_id) DO UPDATE SET vals = excluded.vals, attested = excluded.attested, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    systemId, p.id, item.id, JSON.stringify(values), attested ? 1 : 0, u.id);
  audit(u, `${p.name}: recorded "${item.title}"`, { system: systemId, entity: "accred_item", id: `${p.id}/${item.id}`, details: { program: p.id, item: item.id, attested: item.kind === "attest" ? attested : undefined, values } });
}

/** Days ahead that accreditation due dates start reminding. */
export const ACCRED_LEAD_DAYS = 60;

/** Reminders for the programs that apply to a system: steps whose due date has passed or is within the lead time. */
export function accredReminders(systemId: number, system: string, today: string, programs: Program[] = activePrograms()): Reminder[] {
  return systemPrograms(systemId, today, programs).flatMap((st) => deadlines(st, today, ACCRED_LEAD_DAYS).map((d): Reminder => ({
    system_id: systemId, system, kind: "Accreditation", urgency: d.overdue ? "Overdue" : "Due soon", due: d.due, roles: ["SO", "ISSM", "ISSO"],
    path: `/systems/${systemId}/accreditation/${st.program.id}#${d.stage.id}`,
    title: `${st.program.name}: ${d.item.title} ${d.overdue ? "was due" : "is due"} ${d.due}.`,
  })));
}

/** The given systems' applicable programs, for the organization-wide view and My work. */
export function portfolioAccreditation(systems: { id: number; name: string; acronym: string | null }[], today = new Date().toISOString().slice(0, 10)) {
  const programs = activePrograms();
  return systems.flatMap((s) => systemPrograms(s.id, today, programs).map((st) => ({ system: s, st, deadlines: deadlines(st, today, ACCRED_LEAD_DAYS) })));
}

export type StepChange = { at: string; by: string; item: string; title: string; values: Values; attested?: boolean | undefined };
/** Who recorded what in a program's steps, newest first, from the audit log (which keeps every save). */
export function stepHistory(systemId: number, programId: string, limit = 500): StepChange[] {
  const p = programById(programId);
  if (!p) return [];
  const items = new Map(p.stages.flatMap((s) => s.items).map((i) => [i.id, i]));
  return all<{ at: string; by: string | null; username: string | null; details: string | null }>(
    `SELECT a.at, u.display_name AS by, a.username, a.details FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.system_id = ? AND ((a.entity = 'accred_item' AND a.entity_id LIKE ?) OR (a.entity IS NULL AND a.action LIKE ?)) ORDER BY a.id DESC LIMIT ?`,
    systemId, `${p.id}/%`, `${p.name}: recorded %`, limit).flatMap((r) => {
    const d = JSON.parse(r.details || "{}") as { program?: string; item?: string; values?: Values; attested?: boolean };
    const it = d.program === p.id && d.item ? items.get(d.item) : undefined;
    return it ? [{ at: r.at, by: r.by ?? r.username ?? "unknown", item: it.id, title: it.title, values: d.values ?? {}, attested: d.attested }] : [];
  });
}

/** Titles of a system's artifacts, for showing recorded artifact values. */
export const artifactTitles = (systemId: number) => new Map(all<{ id: number; title: string }>("SELECT id, title FROM artifacts WHERE system_id = ?", systemId).map((a) => [String(a.id), a.title]));

type Status = ReturnType<typeof allPrograms>[number];
/** A program's standing for the API: where it is, how far along, and what is due. */
export function programSummaryJson(st: Status, today = new Date().toISOString().slice(0, 10)) {
  return {
    program: st.program.id, name: st.program.name, authority: st.program.authority, applies: st.applies, complete: st.complete, outcome: st.outcome, granted: st.granted,
    current_stage: st.current ? { id: st.current.stage.id, title: st.current.stage.title, open_steps: st.current.open } : null,
    steps_done: st.doneItems, steps_total: st.totalItems,
    due: deadlines(st, today, ACCRED_LEAD_DAYS).map((d) => ({ stage: d.stage.id, step: d.item.id, title: d.item.title, due: d.due, overdue: d.overdue })),
  };
}

/** Every step of a program for the API: citations, status, the check's finding, recorded values (artifacts named) and due date. */
export function programStepsJson(systemId: number, st: Status) {
  const arts = artifactTitles(systemId);
  return {
    source: st.program.source,
    stages: st.stages.map((s) => ({
      id: s.stage.id, title: s.stage.title, done: s.done, open_steps: s.open,
      steps: s.items.map((i) => ({
        id: i.item.id, title: i.item.title, kind: i.item.kind, citations: i.item.cite.map((c) => c.id), status: i.status, detail: i.check?.detail ?? null, due: i.due,
        values: Object.fromEntries((i.item.fields ?? []).filter((f) => (i.state.values[f.key] ?? "").trim()).map((f) => [f.key,
          f.kind === "artifact" ? { artifact_id: Number(i.state.values[f.key]), title: arts.get(i.state.values[f.key]) ?? null } : i.state.values[f.key]])),
        attested: i.item.kind === "attest" ? i.state.attested : undefined, recorded_by: i.state.by, recorded_at: i.state.at, workflow: i.item.workflow,
      })),
    })),
  };
}
