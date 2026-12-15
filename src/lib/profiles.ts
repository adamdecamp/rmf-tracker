import { isOneOf } from "./guards-core";
import "server-only";
import { isDate } from "./accred-core";
import { parseCsv } from "./table-core";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { all, get, run, tx, APP_ROOT } from "./db";
import { audit, type User } from "./auth";
import { readTable } from "./table-core";
import { benchmarkProblem, parseProfileRows, parseOscalCatalog, coverage, reviewProblem, parseControlSheet, parseMappingSheet, PROFILE_KINDS, CONTENT_ORIGINS, ISSUING_ORGS, KNOWN_FAMILIES, RELATIONS, CONFIDENCE, REVIEW, type ParsedReq } from "./profiles-core";
export * from "./profiles-core";

export type Profile = { id: number; family: string; title: string; publisher: string; issuer: string | null; edition: string; kind: string; content: string; source: string; license_note: string;
  effective_from: string | null; effective_to: string | null; status: string; last_reviewed: string | null; bench_product: string; bench_version: string; bench_profile: string; file_name: string; file_sha256: string; imported_at: string; importer: string | null; reqs: number };
export type ProfileReq = { id: number; ref: string; parent_ref: string; title: string; text: string; kind: string; sort: number };
export type LibControl = { id: number; ref: string; title: string; statement: string; owner_id: number | null; owner: string | null; status: string; created_by: number | null; updated_at: string; mappings: number };
export type Mapping = { id: number; control_id: number; control_ref: string; control_title: string; profile_id: number; profile: string; edition: string; req_ref: string; relation: string; rationale: string;
  limitations: string; confidence: string; origin: string; review: string; review_note: string; reviewed_by: number | null; reviewer: string | null; reviewed_at: string | null; created_by: number | null; creator: string | null; created_at: string };

const MANAGE = (u: User) => { if (!u.is_admin) throw new Error("Only an administrator manages framework profiles and the control library."); };

export const profiles = () => all<Profile>(`SELECT p.*, u.display_name importer, (SELECT COUNT(*) FROM profile_reqs r WHERE r.profile_id = p.id) reqs
  FROM profiles p LEFT JOIN users u ON u.id = p.imported_by ORDER BY p.family, p.edition DESC`);
export const profile = (id: number) => profiles().find((p) => p.id === id) ?? null;
export const profileReqs = (id: number) => all<ProfileReq>("SELECT id, ref, parent_ref, title, text, kind, sort FROM profile_reqs WHERE profile_id = ? ORDER BY sort", id);

const MAP_SELECT = `SELECT m.*, c.ref control_ref, c.title control_title, p.title profile, p.edition, r.display_name reviewer, cr.display_name creator
  FROM lib_mappings m JOIN lib_controls c ON c.id = m.control_id JOIN profiles p ON p.id = m.profile_id
  LEFT JOIN users r ON r.id = m.reviewed_by LEFT JOIN users cr ON cr.id = m.created_by`;
export const profileMappings = (pid: number) => all<Mapping>(`${MAP_SELECT} WHERE m.profile_id = ? ORDER BY m.req_ref, c.ref`, pid);
export const controlMappings = (cid: number) => all<Mapping>(`${MAP_SELECT} WHERE m.control_id = ? ORDER BY p.family, p.edition, m.req_ref`, cid);
export const awaitingReview = () => all<Mapping>(`${MAP_SELECT} WHERE m.review = 'Awaiting review' ORDER BY m.created_at`);

export function profileCoverage(pid: number) {
  return coverage(profileReqs(pid), profileMappings(pid).map((m) => ({ req_ref: m.req_ref, relation: m.relation as never, review: m.review as never })));
}

export const libControls = () => all<LibControl>(`SELECT c.*, u.display_name owner, (SELECT COUNT(*) FROM lib_mappings m WHERE m.control_id = c.id) mappings
  FROM lib_controls c LEFT JOIN users u ON u.id = c.owner_id ORDER BY c.status = 'Retired', c.ref COLLATE NOCASE`);
export const libControl = (id: number) => libControls().find((c) => c.id === id) ?? null;

/** Read a profile file: CSV or Excel (one row per requirement) or an OSCAL catalog (JSON). */
export function readProfileFile(name: string, data: Buffer): { reqs: ParsedReq[]; errors: string[]; title?: string; version?: string } {
  if (/\.json$/i.test(name)) {
    let doc: unknown;
    try { doc = JSON.parse(data.toString("utf8").replace(/^\uFEFF/, "")); } catch { return { reqs: [], errors: ["The JSON file could not be read."] }; }
    return parseOscalCatalog(doc);
  }
  const { rows } = readTable(name, data, (r) => r.some((c) => /^(id|ref|reference|identifier|requirement id|control id)$/i.test(String(c ?? "").trim())));
  return parseProfileRows(rows);
}

const pick = <T extends readonly string[]>(list: T, v: string, label: string): T[number] => { const x = list.find((k) => k === v); if (!x) throw new Error(`${label}: choose one of the listed values.`); return x; };
const date = (v: string, label: string) => { if (!v) return null; if (!isDate(v)) throw new Error(`${label}: enter a date.`); return v; };

/**
 * Import one edition of a profile. A new edition is a new profile, so earlier editions and every mapping and
 * assessment made against them stay as they were. Re-importing the same edition is refused, never merged.
 */
export function importProfile(u: User, meta: { family: string; title: string; publisher: string; issuer?: string; edition: string; kind: string; content: string; source: string; license_note: string; effective_from: string; effective_to: string; bench_product?: string; bench_version?: string; bench_profile?: string },
  file: { name: string; data: Buffer }) {
  MANAGE(u);
  const family = meta.family.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!family) throw new Error("Give the profile a family key, such as iso-27001.");
  if (!meta.title.trim()) throw new Error("Give the profile a title.");
  if (!meta.edition.trim()) throw new Error("Give the edition or version, such as 2022 or 4.0.1.");
  const kind = pick(PROFILE_KINDS, meta.kind, "Kind"), content = pick(CONTENT_ORIGINS, meta.content, "Content");
  const issuer = issuerFor(family, meta.issuer ?? "");
  const from = date(meta.effective_from, "Effective from"), to = date(meta.effective_to, "Effective to");
  if (from && to && to < from) throw new Error("The effective-to date is before the effective-from date.");
  const bench = { product: (meta.bench_product ?? "").trim().slice(0, 200), version: (meta.bench_version ?? "").trim().slice(0, 60), profile: (meta.bench_profile ?? "").trim().slice(0, 120) };
  const bp = benchmarkProblem(kind, bench); if (bp) throw new Error(bp);
  const benchVals = kind === "Configuration benchmark" ? [bench.product, bench.version, bench.profile] : ["", "", ""];
  if (get("SELECT 1 AS x FROM profiles WHERE family = ? AND edition = ?", family, meta.edition.trim())) throw new Error(`${family} edition ${meta.edition.trim()} is already in the library. Import a different edition, or delete this one first.`);
  const parsed = readProfileFile(file.name, file.data);
  if (parsed.errors.length) throw new Error(`Nothing was imported. ${parsed.errors.length} problem(s): ${parsed.errors.slice(0, 6).join(" ")}${parsed.errors.length > 6 ? " …" : ""}`);
  const sha = crypto.createHash("sha256").update(file.data).digest("hex");
  const id = tx(() => {
    const pid = Number(run(`INSERT INTO profiles(family, title, publisher, issuer, edition, kind, content, source, license_note, effective_from, effective_to, file_name, file_sha256, imported_by, bench_product, bench_version, bench_profile)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, family, meta.title.trim().slice(0, 200), meta.publisher.trim().slice(0, 200), issuer, meta.edition.trim().slice(0, 120), kind, content,
      meta.source.trim().slice(0, 500), meta.license_note.trim().slice(0, 1000), from, to, file.name.slice(0, 200), sha, u.id, ...benchVals).lastInsertRowid);
    for (const r of parsed.reqs) run("INSERT INTO profile_reqs(profile_id, ref, parent_ref, title, text, kind, sort) VALUES (?,?,?,?,?,?,?)", pid, r.ref, r.parent_ref, r.title, r.text, r.kind, r.sort);
    return pid;
  });
  audit(u, "Imported framework profile", { entity: "profile", id, details: { family, edition: meta.edition.trim(), requirements: parsed.reqs.length, content, benchmark: kind === "Configuration benchmark" ? bench : undefined, file: file.name.slice(0, 200), sha256: sha } });
  return { id, count: parsed.reqs.length };
}

/** The issuer recorded for an imported edition: the one chosen (from ISSUING_ORGS), else the known family's, else none. */
export function issuerFor(family: string, chosen: string): string | null {
  const c = chosen.trim();
  if (c) { if (!isOneOf(ISSUING_ORGS, c)) throw new Error("Choose the issuer from the list, or leave it blank."); return c; }
  return KNOWN_FAMILIES.find((k) => k.family === family)?.issuer ?? null;
}

/** Record (or clear) when an edition was last checked against its source: still current, same revision. Not a future date. */
export function setProfileReviewed(u: User, id: number, on: string) {
  MANAGE(u);
  const d = date(on.trim(), "Last reviewed");
  if (d && d > new Date().toISOString().slice(0, 10)) throw new Error("Last reviewed can't be a future date.");
  if (!run("UPDATE profiles SET last_reviewed = ? WHERE id = ?", d, id).changes) throw new Error("Profile not found.");
  audit(u, "Recorded framework profile review", { entity: "profile", id, details: { last_reviewed: d } });
}

/** Mark an edition superseded or withdrawn (it stays, with its mappings, for history), or active again. */
export function setProfileStatus(u: User, id: number, status: string) {
  MANAGE(u);
  const s = pick(["Active", "Superseded", "Withdrawn"] as const, status, "Status");
  if (!run("UPDATE profiles SET status = ? WHERE id = ?", s, id).changes) throw new Error("Profile not found.");
  audit(u, "Changed framework profile status", { entity: "profile", id, details: { status: s } });
}

/** Delete an edition: only while nothing is mapped to it, so history is never lost by accident. */
export function deleteProfile(u: User, id: number) {
  MANAGE(u);
  const p = get<{ family: string; edition: string }>("SELECT family, edition FROM profiles WHERE id = ?", id);
  if (!p) throw new Error("Profile not found.");
  const n = get<{ n: number }>("SELECT COUNT(*) n FROM lib_mappings WHERE profile_id = ?", id)!.n;
  if (n) throw new Error(`${n} mapping(s) point at this edition. Mark it superseded or withdrawn instead, so the history stays.`);
  const as = get<{ n: number }>("SELECT COUNT(*) n FROM profile_assessments WHERE profile_id = ?", id)!.n;
  if (as) throw new Error(`${as} assessment(s) were made against this edition. Mark it superseded or withdrawn instead, so they stay.`);
  run("DELETE FROM profiles WHERE id = ?", id);
  audit(u, "Deleted framework profile", { entity: "profile", id, details: p });
}

export function saveLibControl(u: User, id: number | null, x: { ref: string; title: string; statement: string; owner_id: number | null; status: string }) {
  MANAGE(u);
  const ref = x.ref.trim().slice(0, 40), title = x.title.trim().slice(0, 300);
  if (!ref || !title) throw new Error("Give the control an ID and a title.");
  const status = pick(["Active", "Retired"] as const, x.status || "Active", "Status");
  if (x.owner_id && !get("SELECT 1 AS x FROM users WHERE id = ? AND active = 1", x.owner_id)) throw new Error("The owner needs an active account.");
  const clash = get<{ id: number }>("SELECT id FROM lib_controls WHERE ref = ? COLLATE NOCASE", ref);
  if (clash && clash.id !== id) throw new Error(`Control ${ref} already exists.`);
  if (id) {
    if (!run("UPDATE lib_controls SET ref = ?, title = ?, statement = ?, owner_id = ?, status = ?, updated_at = datetime('now') WHERE id = ?", ref, title, x.statement.slice(0, 8000), x.owner_id, status, id).changes) throw new Error("Control not found.");
    audit(u, "Updated library control", { entity: "lib_control", id, details: { ref, status } });
    return id;
  }
  const nid = Number(run("INSERT INTO lib_controls(ref, title, statement, owner_id, status, created_by) VALUES (?,?,?,?,?,?)", ref, title, x.statement.slice(0, 8000), x.owner_id, status, u.id).lastInsertRowid);
  audit(u, "Created library control", { entity: "lib_control", id: nid, details: { ref } });
  return nid;
}

/** Propose a mapping. It counts toward coverage only after someone else accepts it. */
export function addMapping(u: User, x: { control_id: number; profile_id: number; req_ref: string; relation: string; rationale: string; limitations: string; confidence: string }) {
  MANAGE(u);
  if (!get("SELECT 1 AS x FROM lib_controls WHERE id = ?", x.control_id)) throw new Error("Control not found.");
  const ref = x.req_ref.trim();
  if (!get("SELECT 1 AS x FROM profile_reqs WHERE profile_id = ? AND ref = ?", x.profile_id, ref)) throw new Error(`${ref || "That requirement"} is not in this profile edition.`);
  const relation = pick(RELATIONS, x.relation, "Relationship"), confidence = pick(CONFIDENCE, x.confidence || "Medium", "Confidence");
  if (!x.rationale.trim()) throw new Error("Say why the control addresses the requirement (the rationale).");
  if (relation !== "Full" && !x.limitations.trim()) throw new Error("A partial or supporting mapping needs its limitations: what the control does not cover.");
  if (get("SELECT 1 AS x FROM lib_mappings WHERE control_id = ? AND profile_id = ? AND req_ref = ?", x.control_id, x.profile_id, ref)) throw new Error("That control is already mapped to this requirement.");
  const id = Number(run(`INSERT INTO lib_mappings(control_id, profile_id, req_ref, relation, rationale, limitations, confidence, origin, created_by) VALUES (?,?,?,?,?,?,?, 'Manual', ?)`,
    x.control_id, x.profile_id, ref, relation, x.rationale.trim().slice(0, 4000), x.limitations.trim().slice(0, 4000), confidence, u.id).lastInsertRowid);
  audit(u, "Proposed control mapping", { entity: "lib_mapping", id, details: { control_id: x.control_id, profile_id: x.profile_id, requirement: ref, relation } });
  return id;
}

/** Accept or reject a mapping (two-person review). Any change to an accepted mapping needs review again. */
export function reviewMapping(u: User, id: number, review: string, note: string) {
  MANAGE(u);
  const m = get<{ created_by: number | null }>("SELECT created_by FROM lib_mappings WHERE id = ?", id);
  if (!m) throw new Error("Mapping not found.");
  const p = reviewProblem({ review, createdBy: m.created_by, reviewer: u.id });
  if (p) throw new Error(p);
  if (review === "Rejected" && !note.trim()) throw new Error("Say why the mapping is rejected.");
  run("UPDATE lib_mappings SET review = ?, review_note = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?", pick(REVIEW, review, "Review"), note.trim().slice(0, 2000), u.id, id);
  audit(u, "Reviewed control mapping", { entity: "lib_mapping", id, details: { review } });
}

export function deleteMapping(u: User, id: number) {
  MANAGE(u);
  const m = get<{ control_id: number; profile_id: number; req_ref: string; review: string }>("SELECT control_id, profile_id, req_ref, review FROM lib_mappings WHERE id = ?", id);
  if (!m) throw new Error("Mapping not found.");
  run("DELETE FROM lib_mappings WHERE id = ?", id);
  audit(u, "Deleted control mapping", { entity: "lib_mapping", id, details: m });
}

/* ---------- bulk work ---------- */

/** Library controls from a sheet: new IDs are added, existing ones updated. All rows or none; check-only changes nothing. */
export function importControls(u: User, file: { name: string; data: Buffer }, checkOnly: boolean): string {
  MANAGE(u);
  const { rows } = readTable(file.name, file.data, (r) => r.some((c) => /^control id$/i.test(String(c ?? "").trim())));
  const parsed = parseControlSheet(rows);
  const owners = new Map(all<{ id: number; username: string }>("SELECT id, username FROM users WHERE active = 1").map((x) => [x.username.toLowerCase(), x.id]));
  for (const r of parsed.rows) if (r.owner && !owners.has(r.owner.toLowerCase())) parsed.errors.push(`Row ${r.line}: owner ${r.owner} is not an active username.`);
  if (parsed.errors.length) throw new Error(`Nothing was imported. ${parsed.errors.length} problem(s): ${parsed.errors.slice(0, 6).join(" ")}${parsed.errors.length > 6 ? " …" : ""}`);
  const existing = new Map(all<{ id: number; ref: string }>("SELECT id, ref FROM lib_controls").map((c) => [c.ref.toLowerCase(), c.id]));
  const added = parsed.rows.filter((r) => !existing.has(r.ref.toLowerCase())).length, updated = parsed.rows.length - added;
  if (checkOnly) return `Check only, nothing changed: ${added} control(s) to add, ${updated} to update.`;
  tx(() => { for (const r of parsed.rows) {
    const owner = r.owner ? owners.get(r.owner.toLowerCase())! : null, id = existing.get(r.ref.toLowerCase());
    if (id) run("UPDATE lib_controls SET title = ?, statement = ?, owner_id = COALESCE(?, owner_id), updated_at = datetime('now') WHERE id = ?", r.title, r.statement, owner, id);
    else run("INSERT INTO lib_controls(ref, title, statement, owner_id, created_by) VALUES (?,?,?,?,?)", r.ref, r.title, r.statement, owner, u.id);
  } });
  audit(u, "Imported library controls", { details: { added, updated, file: file.name.slice(0, 200) } });
  return `Imported: ${added} control(s) added, ${updated} updated.`;
}

/**
 * Mappings from a sheet, such as a licensed crosswalk. Every one starts awaiting review with origin Imported, so it
 * never counts as coverage until someone other than the importer accepts it. Existing mappings are left as they are.
 */
export function importMappings(u: User, file: { name: string; data: Buffer }, checkOnly: boolean): string {
  MANAGE(u);
  const { rows } = readTable(file.name, file.data, (r) => r.some((c) => /^control id$/i.test(String(c ?? "").trim())));
  const parsed = parseMappingSheet(rows);
  const controls = new Map(all<{ id: number; ref: string }>("SELECT id, ref FROM lib_controls").map((c) => [c.ref.toLowerCase(), c.id]));
  const eds = new Map(all<{ id: number; family: string; edition: string }>("SELECT id, family, edition FROM profiles").map((p) => [`${p.family}|${p.edition}`, p.id]));
  const reqOk = (pid: number, ref: string) => !!get("SELECT 1 AS x FROM profile_reqs WHERE profile_id = ? AND ref = ?", pid, ref);
  const plan: { cid: number; pid: number; r: (typeof parsed.rows)[number] }[] = [];
  let already = 0;
  for (const r of parsed.rows) {
    const cid = controls.get(r.control.toLowerCase()), pid = eds.get(`${r.family}|${r.edition}`);
    if (!cid) { parsed.errors.push(`Row ${r.line}: control ${r.control} is not in the library.`); continue; }
    if (!pid) { parsed.errors.push(`Row ${r.line}: profile ${r.family} edition ${r.edition} is not loaded.`); continue; }
    if (!reqOk(pid, r.req)) { parsed.errors.push(`Row ${r.line}: ${r.req} is not in ${r.family} ${r.edition}.`); continue; }
    if (get("SELECT 1 AS x FROM lib_mappings WHERE control_id = ? AND profile_id = ? AND req_ref = ?", cid, pid, r.req)) { already++; continue; }
    plan.push({ cid, pid, r });
  }
  if (parsed.errors.length) throw new Error(`Nothing was imported. ${parsed.errors.length} problem(s): ${parsed.errors.slice(0, 6).join(" ")}${parsed.errors.length > 6 ? " …" : ""}`);
  const tail = already ? ` ${already} already mapped, left as they are.` : "";
  if (checkOnly) return `Check only, nothing changed: ${plan.length} mapping(s) to add, all awaiting review.${tail}`;
  tx(() => { for (const { cid, pid, r } of plan) run(`INSERT INTO lib_mappings(control_id, profile_id, req_ref, relation, rationale, limitations, confidence, origin, created_by) VALUES (?,?,?,?,?,?,?, 'Imported', ?)`,
    cid, pid, r.req, r.relation, r.rationale, r.limitations, r.confidence, u.id); });
  audit(u, "Imported control mappings", { details: { added: plan.length, already, file: file.name.slice(0, 200) } });
  return `Imported ${plan.length} mapping(s), all awaiting review: none counts until someone else accepts it.${tail}`;
}

/** Accept or reject many mappings at once. The reviewer's own mappings are skipped, never accepted. */
export function bulkReview(u: User, ids: number[], review: string, note: string): string {
  MANAGE(u);
  if (review === "Rejected" && !note.trim()) throw new Error("Say why the mappings are rejected.");
  let done = 0, own = 0, gone = 0;
  tx(() => { for (const id of ids) {
    const m = get<{ created_by: number | null; review: string }>("SELECT created_by, review FROM lib_mappings WHERE id = ?", id);
    if (!m || m.review !== "Awaiting review") { gone++; continue; }
    if (reviewProblem({ review, createdBy: m.created_by, reviewer: u.id })) { own++; continue; }
    run("UPDATE lib_mappings SET review = ?, review_note = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?", review, note.trim().slice(0, 2000), u.id, id); done++;
  } });
  if (!done && !own && !gone) throw new Error("Choose at least one mapping.");
  audit(u, "Reviewed control mappings in bulk", { details: { review, done, skipped_own: own, skipped_not_waiting: gone } });
  return `${review} ${done} mapping(s).${own ? ` ${own} of your own skipped: someone else reviews those.` : ""}${gone ? ` ${gone} no longer awaiting review.` : ""}`;
}

export function mappingsCsvRows() {
  return all<{ ref: string; title: string; family: string; edition: string; req_ref: string; relation: string; rationale: string; limitations: string; confidence: string; origin: string; review: string; reviewer: string | null; reviewed_at: string | null }>(
    `SELECT c.ref, c.title, p.family, p.edition, m.req_ref, m.relation, m.rationale, m.limitations, m.confidence, m.origin, m.review, r.display_name reviewer, m.reviewed_at
     FROM lib_mappings m JOIN lib_controls c ON c.id = m.control_id JOIN profiles p ON p.id = m.profile_id LEFT JOIN users r ON r.id = m.reviewed_by ORDER BY c.ref, p.family, p.edition, m.req_ref`)
    .map((m) => [m.ref, m.title, m.family, m.edition, m.req_ref, m.relation, m.rationale, m.limitations, m.confidence, m.origin, m.review, m.reviewer ?? "", m.reviewed_at ?? ""]);
}

/* ---------- bundled profiles ---------- */

const BUNDLE_DIR = path.join(APP_ROOT, "data", "profiles");
export type BundledProfile = { file: string; sha256: string; family: string; title: string; publisher: string; edition: string; kind: string; content: string; effective_from: string; requirements: number; source: string; license_note: string; caveat?: string; intact: boolean };

/** The profiles shipped with the app (their licenses allow it), each checked against the hash recorded for it. */
export function bundledProfiles(): BundledProfile[] {
  let m: { profiles?: Omit<BundledProfile, "intact">[] };
  try { m = JSON.parse(fs.readFileSync(path.join(BUNDLE_DIR, "manifest.json"), "utf8")); } catch { return []; }
  return (m.profiles ?? []).map((p) => {
    let intact = false;
    try { intact = crypto.createHash("sha256").update(fs.readFileSync(path.join(BUNDLE_DIR, path.basename(p.file)))).digest("hex") === p.sha256; } catch { /* missing */ }
    return { ...p, intact };
  });
}

export type BundledReference = { file: string; sha256: string; family: string; edition: string; label: string; source: string; license_note: string; caveat: string; references: number; sources: number; sp80053?: string;
  /** Every reference as listed: requirement, source document, identifier there. */
  rows: { sub: string; source: string; ref: string }[];
  /** The SP 800-53 ones (the source the manifest names in sp80053, else Rev 5.2.0 as for CSF 2.0), for matching controls that cite 800-53. */
  pairs: { req_ref: string; ref: string }[]; intact: boolean };

/**
 * Reference mappings shipped with the app (a profile's requirements to identifiers in other documents, as the publisher
 * lists them), each checked against its recorded hash. Read from the file, never stored: they feed mapping suggestions
 * and are shown beside requirements.
 */
let refCache: { key: string; value: BundledReference[] } | null = null;
export function bundledReferences(): BundledReference[] {
  // Read, hashed and parsed once per change of the files (several pages call this more than once per request).
  const stamp = (f: string) => { try { const st = fs.statSync(path.join(BUNDLE_DIR, f)); return `${f}:${st.size}:${st.mtimeMs}`; } catch { return `${f}:none`; } };
  let m: { references?: Omit<BundledReference, "intact" | "pairs" | "rows">[] };
  try { m = JSON.parse(fs.readFileSync(path.join(BUNDLE_DIR, "manifest.json"), "utf8")); } catch { return []; }
  const key = [stamp("manifest.json"), ...(m.references ?? []).map((r) => stamp(path.basename(r.file)))].join("|");
  if (refCache?.key === key) return refCache.value;
  const value = (m.references ?? []).map((r) => {
    try {
      const data = fs.readFileSync(path.join(BUNDLE_DIR, path.basename(r.file)));
      if (crypto.createHash("sha256").update(data).digest("hex") !== r.sha256) return { ...r, rows: [], pairs: [], intact: false };
      const rows = parseCsv(data.toString("utf8")).slice(1).filter((c) => c[0] && c[2]).map(([sub, source, ref]) => ({ sub: sub.trim(), source: (source ?? "").trim(), ref: (ref ?? "").trim() }));
      return { ...r, rows, pairs: rows.filter((x) => x.source === (r.sp80053 ?? "SP 800-53 Rev 5.2.0")).map((x) => ({ req_ref: x.sub, ref: x.ref })), intact: true };
    } catch { return { ...r, rows: [], pairs: [], intact: false }; }
  });
  refCache = { key, value };
  return value;
}

/** Load a bundled profile: an ordinary import (same checks, same audit entry), refused if the file isn't the one shipped. */
export function loadBundled(u: User, family: string, edition: string) {
  const b = bundledProfiles().find((x) => x.family === family && x.edition === edition);
  if (!b) throw new Error("That profile isn't bundled with this version of RAMP.");
  if (!b.intact) throw new Error(`The bundled file ${b.file} doesn't match the hash recorded for it, so it wasn't loaded. Reinstall RAMP, or import the publisher's file yourself.`);
  return importProfile(u, { family: b.family, title: b.title, publisher: b.publisher, edition: b.edition, kind: b.kind, content: b.content, source: `Bundled with RAMP. ${b.source}${b.caveat ? ` ${b.caveat}` : ""}`, license_note: b.license_note, effective_from: b.effective_from, effective_to: "" },
    { name: b.file, data: fs.readFileSync(path.join(BUNDLE_DIR, path.basename(b.file))) });
}
