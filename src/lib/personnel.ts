import "server-only";
import { all, get, run, tx } from "./db";
import { perSystem, bySystemId, onceInBatch } from "./org-batch";
import { audit, type User } from "./auth";
import { csv } from "./oscal";
import { checkPerson, separationProblems, eligibilityNeeded, parsePersonnel, personCsvRow, PERSON_CSV_HEAD, type PersonCheck, type PersonRecord } from "./personnel-core";
export * from "./personnel-core";

const today = () => new Date().toISOString().slice(0, 10);

export const personRecord = (userId: number) => get<PersonRecord>("SELECT * FROM personnel_security WHERE user_id = ?", userId);
export const personRecords = () => onceInBatch("personRecords", () => new Map(all<PersonRecord>("SELECT * FROM personnel_security").map((r) => [r.user_id, r])));

export type SystemPerson = { user_id: number; display_name: string; username: string; roles: string; rec?: PersonRecord | undefined; check: PersonCheck };

/** Active accounts holding a role on the system (directly or through its organization unit), checked against its classification. */
export function systemPersonnel(systemId: number) {
  const classification = perSystem("classification", systemId, () => get<{ classification: string }>("SELECT classification FROM registrations WHERE system_id = ?", systemId)?.classification ?? "",
    () => new Map(all<{ system_id: number; classification: string }>("SELECT system_id, classification FROM registrations").map((r) => [r.system_id, r.classification ?? ""])), "");
  const recs = personRecords(), day = today();
  type Held = { user_id: number; display_name: string; username: string; roles: string };
  const rows: SystemPerson[] = perSystem("systemPersonnel", systemId, () => all<Held>(
    `SELECT e.user_id, u.display_name, u.username, group_concat(DISTINCT e.role) AS roles FROM effective_roles e JOIN users u ON u.id = e.user_id
     WHERE e.system_id = ? AND u.active = 1 GROUP BY e.user_id ORDER BY u.display_name COLLATE NOCASE`, systemId),
  () => bySystemId(all<Held & { system_id: number }>(
    `SELECT e.system_id, e.user_id, u.display_name, u.username, group_concat(DISTINCT e.role) AS roles FROM effective_roles e JOIN users u ON u.id = e.user_id
     WHERE u.active = 1 GROUP BY e.system_id, e.user_id ORDER BY e.system_id, u.display_name COLLATE NOCASE`), true), [],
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
  return all<{ id: number; display_name: string; username: string; disabled_reason: string | null; systems: number; units: number; own_poams: number; own_certs: number; own_facilities: number; own_controls: number; own_conditions: number; own_findings: number; own_evidence: number; own_assessments: number }>(
    `SELECT u.id, u.display_name, u.username, u.disabled_reason, (SELECT COUNT(DISTINCT r.system_id) FROM system_roles r WHERE r.user_id = u.id) AS systems,
       (SELECT COUNT(DISTINCT o.org_unit_id) FROM org_roles o WHERE o.user_id = u.id) AS units,
       (SELECT COUNT(*) FROM poam_items p WHERE p.owner_id = u.id AND p.status IN ('Open','Ongoing')) AS own_poams,
       (SELECT COUNT(*) FROM certificates c WHERE c.owner_id = u.id AND c.status = 'In use') AS own_certs,
       (SELECT COUNT(*) FROM facilities f WHERE f.owner_id = u.id AND f.status <> 'Retired') AS own_facilities,
       (SELECT COUNT(*) FROM system_controls sc WHERE sc.owner_id = u.id) AS own_controls,
       (SELECT COUNT(*) FROM ato_conditions ac WHERE ac.owner_id = u.id AND ac.status = 'Open') AS own_conditions,
       (SELECT COUNT(*) FROM integ_findings x WHERE x.owner_id = u.id AND x.status IN ('Open','Fixed - pending verification')) AS own_findings,
       (SELECT COUNT(*) FROM evidence_requests r WHERE r.assignee_id = u.id AND r.status IN ('Open','Returned')) AS own_evidence,
       (SELECT COUNT(*) FROM assessments x WHERE x.assessor_id = u.id AND x.status IN ('Planned','In Progress')) AS own_assessments
     FROM users u WHERE u.active = 0 ORDER BY u.display_name COLLATE NOCASE`,
  ).map((u) => {
    const rec = recs.get(u.id);
    // Everything Reassign can move, so the page knows whether to offer it.
    const owned = u.own_poams + u.own_controls + u.own_conditions + u.own_certs + u.own_facilities + u.own_findings + u.own_evidence + u.own_assessments;
    return { ...u, rec, owned, problems: separationProblems({ systems: u.systems, units: u.units, owns: { poams: u.own_poams, certs: u.own_certs, facilities: u.own_facilities, controls: u.own_controls, conditions: u.own_conditions, findings: u.own_findings, evidence: u.own_evidence, assessments: u.own_assessments }, nda_signed_on: rec?.nda_signed_on ?? null, debriefed_on: rec?.debriefed_on ?? null }) };
  }).filter((u) => u.problems.length);
}

/**
 * Roles on the system held by disabled accounts (PS-4, AC-2), including those that come from an organization unit
 * (`unit` names it). Not PII, so shown to anyone who can view the system.
 */
export function disabledRoleHolders(systemId: number) {
  type Held = { user_id: number; role: string; display_name: string; unit: string | null };
  const rows = perSystem("disabledRoleHolders", systemId, () => all<Held>(
    `SELECT DISTINCT e.user_id, e.role, u.display_name, o.name AS unit FROM effective_roles e JOIN users u ON u.id = e.user_id LEFT JOIN org_units o ON o.id = e.via_unit
     WHERE e.system_id = ? AND u.active = 0 ORDER BY e.role, u.display_name, o.name IS NOT NULL`, systemId),
  () => bySystemId(all<Held & { system_id: number }>(
    `SELECT DISTINCT e.system_id, e.user_id, e.role, u.display_name, o.name AS unit FROM effective_roles e JOIN users u ON u.id = e.user_id LEFT JOIN org_units o ON o.id = e.via_unit
     WHERE u.active = 0 ORDER BY e.system_id, e.role, u.display_name, o.name IS NOT NULL`), true), []);
  // A role held both on the system and through a unit is one role to remove here; keep the direct one, listed first.
  const seen = new Set<string>();
  return rows.filter((r) => { const k = `${r.user_id}:${r.role}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** Every account with its record, in the columns the import reads. */
export function exportPersonnel(): string {
  const recs = personRecords();
  const users = all<{ id: number; username: string; display_name: string; email: string | null; active: number; edipi: string | null; roles: string | null }>(`SELECT u.id, u.username, u.display_name, u.email, u.active, u.cert_edipi AS edipi,
     (SELECT string_agg(x, '; ') FROM (SELECT DISTINCT e.role || ' on ' || s.name AS x FROM effective_roles e JOIN systems s ON s.id = e.system_id WHERE e.user_id = u.id ORDER BY s.name)) AS roles
     FROM users u ORDER BY u.username COLLATE NOCASE`);
  return csv([PERSON_CSV_HEAD, ...users.map((u) => personCsvRow(u, recs.get(u.id)))]);
}

const COLUMN_NAMES: Record<string, string> = { eligibility: "eligibility", interim: "interim", investigation: "investigation", investigated_on: "investigation date", cv_enrolled: "continuous vetting",
  nda_signed_on: "SF 312", debriefed_on: "debriefing", verified_on: "verified on", verified_in: "verified in", notes: "notes" };

/** Apply a personnel spreadsheet: all rows or none. Returns what changed, or what would with checkOnly. */
export function importPersonnel(a: User, rows: string[][], checkOnly: boolean): string {
  if (!a.is_admin) throw new Error("Only an administrator can import personnel records.");
  const users = all<{ id: number; username: string; email: string | null; edipi: string | null; display_name: string }>("SELECT id, username, email, cert_edipi AS edipi, display_name FROM users");
  const parsed = parsePersonnel(rows, users, today());
  if (parsed.errors.length) throw new Error(`Nothing was imported. ${parsed.errors.length} problem(s): ${parsed.errors.slice(0, 8).join(" ")}${parsed.errors.length > 8 ? " …" : ""}`);
  const recs = personRecords();
  const existing = new Set(recs.keys());
  // A blank row for an account with no record (as the export writes one) adds nothing, so it creates no empty record.
  const blank = (e: (typeof parsed.entries)[number]) => Object.values(e.fields).every((v) => v === "" || v === null || v === 0);
  const entries = parsed.entries.filter((e) => existing.has(e.user_id) || !blank(e)), skipped = parsed.entries.length - entries.length;
  // A row whose values already match the record changes nothing; name the first few that do change.
  // Blank and null read the same; numbers compare as text (cv_enrolled 1 and "1").
  const same = (e: (typeof entries)[number]) => { const r = recs.get(e.user_id) as Record<string, unknown> | undefined; return !!r && Object.entries(e.fields).every(([k, v]) => String(r[k] ?? "") === String(v ?? "")); };
  const unchanged = entries.filter(same).length;
  const preview = entries.filter((e) => !same(e)).slice(0, 5).map((e) => {
    const r = recs.get(e.user_id) as Record<string, unknown> | undefined;
    const diffs = Object.entries(e.fields).filter(([k, v]) => String(r?.[k] ?? "") !== String(v ?? "")).map(([k, v]) => `${COLUMN_NAMES[k] ?? k} ${r ? `${String(r[k] ?? "") || "blank"} → ` : ""}${String(v ?? "") || "blank"}`);
    return `${e.username}: ${diffs.join(", ")}`;
  });
  // Rows that already match are reported on their own, not counted as updates.
  const created = entries.filter((e) => !existing.has(e.user_id)).length, updated = entries.length - created - unchanged;
  const counts = `${created} record(s) ${checkOnly ? "to add" : "added"}, ${updated} ${checkOnly ? "to update" : "updated"}${skipped ? `, ${skipped} blank row(s) for accounts without a record skipped` : ""}`;
  const cols = [...new Set(entries.flatMap((e) => Object.keys(e.fields)))];
  const read = cols.length ? ` Fields set: ${cols.map((c) => COLUMN_NAMES[c] ?? c).join(", ")}.` : "";
  const names = entries.filter((e) => e.nameNote).map((e) => e.nameNote!);
  const nameNote = names.length ? ` Check the names: ${names.slice(0, 3).join("; ")}${names.length > 3 ? "; …" : ""}.` : "";
  const sameNote = unchanged ? ` ${unchanged} row(s) match the records already.` : "";
  if (checkOnly) return `Check only, nothing changed: ${counts}.${sameNote}${nameNote}${read}${preview.length ? ` Changes: ${preview.join("; ")}${entries.length - unchanged > preview.length ? "; …" : ""}.` : ""}`;
  tx(() => {
    for (const e of entries) {
      if (!existing.has(e.user_id)) run("INSERT INTO personnel_security(user_id, updated_by) VALUES (?, ?)", e.user_id, a.id);
      const cols = Object.keys(e.fields) as (keyof typeof e.fields)[];
      run(`UPDATE personnel_security SET ${cols.map((k) => `${k} = ?`).join(", ")}, updated_by = ?, updated_at = datetime('now') WHERE user_id = ?`, ...cols.map((k) => e.fields[k] ?? null), a.id, e.user_id);
    }
  });
  // Counts and column names only: no clearance details in the audit log.
  audit(a, "Imported personnel security records", { details: { added: created, updated, columns: [...new Set(entries.flatMap((e) => Object.keys(e.fields)))] } });
  return `Imported: ${counts}.${sameNote}${nameNote}${read}`;
}

/** The counts a control or requirement page shows (no names). */
export function personnelCounts(systemId: number) {
  const p = systemPersonnel(systemId);
  return { classified: !!eligibilityNeeded(p.classification), holders: p.rows.length, notCleared: p.bad, unscreened: p.rows.filter((r) => !r.rec?.investigation).length,
    noSf312: p.rows.filter((r) => !r.rec?.nda_signed_on).length, disabledRoles: disabledRoleHolders(systemId).length };
}
