import "server-only";
import { all, get } from "./db";
import { checkPerson, separationProblems, type PersonCheck, type PersonRecord } from "./personnel-core";
export * from "./personnel-core";

const today = () => new Date().toISOString().slice(0, 10);

export const personRecord = (userId: number) => get<PersonRecord>("SELECT * FROM personnel_security WHERE user_id = ?", userId);
export const personRecords = () => new Map(all<PersonRecord>("SELECT * FROM personnel_security").map((r) => [r.user_id, r]));

export type SystemPerson = { user_id: number; display_name: string; username: string; roles: string; rec?: PersonRecord; check: PersonCheck };

/** Active accounts holding a role on the system (directly or through its organization unit), checked against its classification. */
export function systemPersonnel(systemId: number) {
  const classification = get<{ classification: string }>("SELECT classification FROM registrations WHERE system_id = ?", systemId)?.classification ?? "";
  const recs = personRecords(), day = today();
  const rows: SystemPerson[] = all<{ user_id: number; display_name: string; username: string; roles: string }>(
    `SELECT e.user_id, u.display_name, u.username, group_concat(DISTINCT e.role) AS roles FROM effective_roles e JOIN users u ON u.id = e.user_id
     WHERE e.system_id = ? AND u.active = 1 GROUP BY e.user_id ORDER BY u.display_name COLLATE NOCASE`, systemId,
  ).map((x) => ({ ...x, roles: x.roles.split(",").join(", "), rec: recs.get(x.user_id), check: checkPerson(recs.get(x.user_id), classification, day) }));
  return { classification, rows, bad: rows.filter((r) => r.check.tone === "bad").length, warn: rows.filter((r) => r.check.tone === "warn").length };
}

/** Every active account with its record, for the administrators' list. Checked as for the highest classification the person holds a role on. */
export function allPersonnel() {
  const recs = personRecords(), day = today();
  const RANK: Record<string, number> = { Confidential: 1, Secret: 2, "Top Secret": 3 };
  return all<{ id: number; display_name: string; username: string; classes: string | null; systems: number }>(
    `SELECT u.id, u.display_name, u.username,
       (SELECT group_concat(DISTINCT g.classification) FROM effective_roles e JOIN registrations g ON g.system_id = e.system_id WHERE e.user_id = u.id) AS classes,
       (SELECT COUNT(DISTINCT e.system_id) FROM effective_roles e WHERE e.user_id = u.id) AS systems
     FROM users u WHERE u.active = 1 ORDER BY u.display_name COLLATE NOCASE`,
  ).map((u) => {
    const highest = (u.classes ?? "").split(",").filter((c) => RANK[c]).sort((a, b) => RANK[b] - RANK[a])[0] ?? "";
    return { ...u, highest, rec: recs.get(u.id), check: checkPerson(recs.get(u.id), highest, day) };
  });
}

/** Disabled accounts with what is left to do for them (PS-4): roles still held and a debriefing owed. Only those with something left. */
export function disabledPersonnel() {
  const recs = personRecords();
  return all<{ id: number; display_name: string; username: string; disabled_reason: string | null; systems: number }>(
    `SELECT u.id, u.display_name, u.username, u.disabled_reason, (SELECT COUNT(DISTINCT r.system_id) FROM system_roles r WHERE r.user_id = u.id) AS systems
     FROM users u WHERE u.active = 0 ORDER BY u.display_name COLLATE NOCASE`,
  ).map((u) => {
    const rec = recs.get(u.id);
    return { ...u, rec, problems: separationProblems({ systems: u.systems, nda_signed_on: rec?.nda_signed_on ?? null, debriefed_on: rec?.debriefed_on ?? null }) };
  }).filter((u) => u.problems.length);
}

/** Roles on the system held by disabled accounts (PS-4, AC-2): not PII, so shown to anyone who can view the system. */
export const disabledRoleHolders = (systemId: number) => all<{ user_id: number; role: string; display_name: string }>(
  "SELECT r.user_id, r.role, u.display_name FROM system_roles r JOIN users u ON u.id = r.user_id WHERE r.system_id = ? AND u.active = 0 ORDER BY r.role", systemId);
