import "server-only";
import crypto from "node:crypto";
import { all, get, getSetting, run, tx } from "./db";
import { systemRows, perSystem, bySystemId } from "./org-batch";
import { audit, hasRole, visibleSystemIds, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { withRev } from "./rev";
import { addMonths } from "./reviews-core";
import { parseSbom, sbomQuality, isOpenVuln, prohibitedMatch, parseProhibited, scrmSummary, scrmOrder, REASSESS_MONTHS, CRITICALITY, ASSESSMENT_RESULTS, type Prohibited, type ScrmFacts } from "./scrm-core";
export * from "./scrm-core";

export const SCRM_ROLES = [...EDITOR_ROLES, "SCA"] as const;
const assertCan = (u: User, systemId: number) => { if (!hasRole(u, systemId, [...SCRM_ROLES])) throw new Error("You need a system role (SO, ISSM, ISSO, CCP, PO or SCA) to change supply chain records."); };
export const prohibitedList = (): Prohibited[] => parseProhibited(getSetting("scrm_prohibited"));
export const SBOM_MAX = 50 * 1024 * 1024;

export type SbomDoc = { id: number; component_id: number | null; component: string | null; filename: string; sha256: string; format: string; spec_version: string; serial: string; created: string; authors: string; subject: string; packages: number; quality: string; imported_at: string; importer: string | null };
export type SbomPkg = { id: number; sbom_id: number; ref: string; name: string; version: string; supplier: string; purl: string; cpe: string; licenses: string; hash: string };
export type SbomVuln = { id: number; sbom_id: number; vuln_id: string; source: string; severity: string; state: string; affects: string; detail: string; poam_id: number | null; subject: string };
export type Supplier = { id: number; name: string; products: string; country: string; criticality: string; last_assessed: string | null; result: string; attestation_artifact_id: number | null; attestation: string | null; notes: string };

const sbomSql = (where: string, by: string) => `SELECT d.*, c.name AS component, u.username AS importer FROM sbom_documents d LEFT JOIN components c ON c.id = d.component_id LEFT JOIN users u ON u.id = d.imported_by ${where} ORDER BY ${by}d.imported_at DESC`;
export const sboms = (systemId: number) => perSystem("sboms", systemId, () => all<SbomDoc>(sbomSql("WHERE d.system_id = ?", ""), systemId),
  () => bySystemId(all<SbomDoc & { system_id: number }>(sbomSql("", "d.system_id, "))), []);
export const sbomPackages = (sbomId: number) => all<SbomPkg>("SELECT * FROM sbom_packages WHERE sbom_id = ? ORDER BY name", sbomId);
export const sbomVulns = (systemId: number) => systemRows<SbomVuln>("sbomVulns", systemId, "d.system_id", (where, by) => `SELECT v.*, d.subject${by ? ", d.system_id" : ""} FROM sbom_vulns v JOIN sbom_documents d ON d.id = v.sbom_id WHERE ${where} ORDER BY ${by}CASE v.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END, v.vuln_id`, true);
const supplierSql = (where: string, by: string) => `SELECT s.*, a.title AS attestation FROM suppliers s LEFT JOIN artifacts a ON a.id = s.attestation_artifact_id ${where} ORDER BY ${by}CASE s.criticality WHEN 'High' THEN 0 WHEN 'Moderate' THEN 1 ELSE 2 END, s.name`;
export const suppliers = (systemId: number) => perSystem("suppliers", systemId, () => all<Supplier>(supplierSql("WHERE s.system_id = ?", ""), systemId),
  () => bySystemId(all<Supplier & { system_id: number }>(supplierSql("", "s.system_id, "))), []);

export function supplierDue(s: Pick<Supplier, "criticality" | "last_assessed">) {
  return s.last_assessed ? addMonths(s.last_assessed, REASSESS_MONTHS[s.criticality] ?? 24) : null;
}

/** Import an SBOM. Re-importing the same document (same serial or namespace) replaces the earlier version. */
export function importSbom(u: User, systemId: number, filename: string, data: Buffer, componentId: number | null) {
  assertCan(u, systemId);
  if (data.length > SBOM_MAX) throw new Error("The SBOM is larger than 50 MB.");
  if (componentId && !get("SELECT 1 AS x FROM components WHERE id = ? AND system_id = ?", componentId, systemId)) componentId = null;
  const sha = crypto.createHash("sha256").update(data).digest("hex");
  if (get("SELECT 1 AS x FROM sbom_documents WHERE system_id = ? AND sha256 = ?", systemId, sha)) throw new Error("This exact SBOM file is already imported.");
  const s = parseSbom(data.toString("utf8"));
  const q = sbomQuality(s);
  const res = tx(() => {
    const replaced = s.serial ? all<{ id: number }>("SELECT id FROM sbom_documents WHERE system_id = ? AND serial = ?", systemId, s.serial).map((r) => r.id) : [];
    // A new version of the same SBOM keeps the POA&M items opened for its vulnerabilities: otherwise the link is lost
    // and the same vulnerability offers a second item. A vulnerability is the same one by its ID.
    const tracked = new Map(replaced.length ? all<{ vuln_id: string; poam_id: number }>(`SELECT vuln_id, poam_id FROM sbom_vulns WHERE poam_id IS NOT NULL AND sbom_id IN (${replaced.map(() => "?").join(",")}) ORDER BY id`, ...replaced).map((r) => [r.vuln_id, r.poam_id]) : []);
    for (const id of replaced) run("DELETE FROM sbom_documents WHERE id = ?", id);
    const id = Number(run("INSERT INTO sbom_documents(system_id, component_id, filename, sha256, format, spec_version, serial, created, authors, subject, packages, quality, imported_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
      systemId, componentId, filename.slice(0, 200), sha, s.format, s.specVersion, s.serial, s.created, s.authors.slice(0, 500), s.subject.slice(0, 300), s.packages.length, JSON.stringify(q), u.id).lastInsertRowid);
    for (const p of s.packages) run("INSERT INTO sbom_packages(sbom_id, ref, name, version, supplier, purl, cpe, licenses, hash) VALUES (?,?,?,?,?,?,?,?,?)", id, p.ref.slice(0, 500), p.name.slice(0, 300), p.version.slice(0, 100), p.supplier.slice(0, 300), p.purl.slice(0, 500), p.cpe.slice(0, 300), p.licenses.slice(0, 300), p.hash.slice(0, 200));
    let kept = 0;
    for (const v of s.vulns) {
      const vid = v.id.slice(0, 100), poam = tracked.get(vid) ?? null;
      if (poam) { tracked.delete(vid); kept++; }
      run("INSERT INTO sbom_vulns(sbom_id, vuln_id, source, severity, state, affects, detail, poam_id) VALUES (?,?,?,?,?,?,?,?)", id, vid, v.source.slice(0, 100), v.severity, v.state, JSON.stringify(v.affects.slice(0, 200)), v.detail.slice(0, 2000), poam);
    }
    return { id, replaced: replaced.length, keptPoams: kept };
  });
  audit(u, "Imported SBOM", { system: systemId, entity: "sbom", id: res.id, details: { file: filename, sha256: sha, format: `${s.format} ${s.specVersion}`, packages: s.packages.length, vulns: s.vulns.length, replaced: res.replaced, poams_kept: res.keptPoams || undefined, meets_minimum: q.meetsMinimum } });
  return { ...res, sbom: s, quality: q };
}

export function deleteSbom(u: User, systemId: number, id: number) {
  assertCan(u, systemId);
  const d = get<{ filename: string }>("SELECT filename FROM sbom_documents WHERE id = ? AND system_id = ?", id, systemId);
  if (!d) throw new Error("SBOM not found.");
  run("DELETE FROM sbom_documents WHERE id = ?", id);
  audit(u, "Deleted SBOM", { system: systemId, entity: "sbom", id, details: { file: d.filename } });
}

/** Open a POA&M item for an SBOM vulnerability that is exploitable or still in triage (SR-11 / RA-5 / SI-2). */
export function vulnPoam(u: User, systemId: number, rev: string, vulnRowId: number) {
  assertCan(u, systemId);
  const v = get<SbomVuln>("SELECT v.*, d.subject FROM sbom_vulns v JOIN sbom_documents d ON d.id = v.sbom_id WHERE v.id = ? AND d.system_id = ?", vulnRowId, systemId);
  if (!v) throw new Error("Vulnerability not found.");
  if (v.poam_id) throw new Error(`POA&M item #${v.poam_id} already tracks it.`);
  if (!isOpenVuln(v)) throw new Error("The SBOM says this vulnerability needs no action.");
  const pkgs = all<{ name: string; version: string }>("SELECT name, version FROM sbom_packages WHERE sbom_id = ? AND ref IN (SELECT value FROM json_each(?))", v.sbom_id, v.affects).map((p) => `${p.name} ${p.version}`.trim());
  const severity = v.severity === "critical" ? "Very High" : v.severity === "high" ? "High" : v.severity === "medium" ? "Moderate" : "Low";
  const pid = tx(() => {
    const pid = Number(run("INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, status, scheduled_completion) VALUES (?,?,?,?,?,?,?,?)",
      systemId, withRev(rev, "si-2"), `${v.vuln_id} in ${v.subject || "a software component"}${pkgs.length ? ` (${pkgs.join(", ")})` : ""}`.slice(0, 300),
      `From the SBOM (${v.source || "source not stated"}). VEX state: ${v.state}.${v.detail ? `\n${v.detail}` : ""}`, "Supply Chain / SBOM", severity, "Open",
      addMonths(new Date().toISOString().slice(0, 10), severity === "Very High" || severity === "High" ? 1 : 3)).lastInsertRowid);
    run("UPDATE sbom_vulns SET poam_id = ? WHERE id = ?", pid, v.id);
    return pid;
  });
  audit(u, "Created POA&M item from SBOM vulnerability", { system: systemId, entity: "poam", id: pid, details: { vuln: v.vuln_id } });
  return pid;
}

export function saveSupplier(u: User, systemId: number, id: number, s: Omit<Supplier, "id" | "attestation">) {
  assertCan(u, systemId);
  if (!s.name.trim()) throw new Error("Name the supplier.");
  if (!(CRITICALITY as readonly string[]).includes(s.criticality)) throw new Error("Choose a criticality.");
  if (!(ASSESSMENT_RESULTS as readonly string[]).includes(s.result)) throw new Error("Choose an assessment result.");
  if (s.result !== "Not assessed" && !s.last_assessed) throw new Error("Enter the assessment date.");
  if (s.attestation_artifact_id && !get("SELECT 1 AS x FROM artifacts WHERE id = ? AND system_id = ?", s.attestation_artifact_id, systemId)) s.attestation_artifact_id = null;
  const vals = [s.name.trim(), s.products, s.country, s.criticality, s.last_assessed, s.result, s.attestation_artifact_id, s.notes] as const;
  if (id) {
    if (!get("SELECT 1 AS x FROM suppliers WHERE id = ? AND system_id = ?", id, systemId)) throw new Error("Supplier not found.");
    run("UPDATE suppliers SET name = ?, products = ?, country = ?, criticality = ?, last_assessed = ?, result = ?, attestation_artifact_id = ?, notes = ?, updated_at = datetime('now') WHERE id = ?", ...vals, id);
  } else id = Number(run("INSERT INTO suppliers(name, products, country, criticality, last_assessed, result, attestation_artifact_id, notes, system_id) VALUES (?,?,?,?,?,?,?,?,?)", ...vals, systemId).lastInsertRowid);
  audit(u, "Saved supplier", { system: systemId, entity: "supplier", id, details: { name: s.name, criticality: s.criticality, result: s.result } });
}

export function deleteSupplier(u: User, systemId: number, id: number) {
  assertCan(u, systemId);
  const s = get<{ name: string }>("SELECT name FROM suppliers WHERE id = ? AND system_id = ?", id, systemId);
  if (!s) throw new Error("Supplier not found.");
  run("DELETE FROM suppliers WHERE id = ?", id);
  audit(u, "Deleted supplier", { system: systemId, entity: "supplier", id, details: { name: s.name } });
}

/** Everything that matches the prohibited-source list: inventory vendors and names, SBOM suppliers, and the supplier register. */
export function prohibitedFindings(systemId: number) {
  const list = prohibitedList();
  const out: { where: string; what: string; match: Prohibited }[] = [];
  for (const c of all<{ name: string; vendor: string; kind: string }>("SELECT name, vendor, kind FROM components WHERE system_id = ?", systemId)) {
    const m = prohibitedMatch(`${c.vendor} ${c.name}`, list);
    if (m) out.push({ where: "Inventory", what: `${c.name}${c.vendor ? ` (${c.vendor})` : ""}`, match: m });
  }
  for (const p of all<{ name: string; version: string; supplier: string; subject: string }>("SELECT p.name, p.version, p.supplier, d.subject FROM sbom_packages p JOIN sbom_documents d ON d.id = p.sbom_id WHERE d.system_id = ?", systemId)) {
    const m = prohibitedMatch(p.supplier, list);
    if (m) out.push({ where: `SBOM ${p.subject}`, what: `${p.name} ${p.version} from ${p.supplier}`.trim(), match: m });
  }
  for (const s of suppliers(systemId)) { const m = prohibitedMatch(s.name, list); if (m) out.push({ where: "Supplier register", what: s.name, match: m }); }
  return out;
}

/**
 * Every live system the user can see, with the supply chain counts its tab shows (prohibited sources matched as
 * prohibitedFindings matches them), in six queries rather than several per system.
 */
export function scrmAcross(u: User, today = new Date().toISOString().slice(0, 10)) {
  const ids = visibleSystemIds(u);
  const systems = all<{ id: number; name: string; acronym: string | null }>("SELECT id, name, acronym FROM systems WHERE disposed_at IS NULL ORDER BY name").filter((s) => ids === "all" || ids.includes(s.id));
  const list = prohibitedList();
  const facts = new Map<number, ScrmFacts>();
  const of = (id: number) => { let f = facts.get(id); if (!f) facts.set(id, f = { software: [], sbomComponentIds: [], sboms: 0, vulns: [], suppliers: [], vendors: [], prohibited: 0 }); return f; };
  for (const c of all<{ system_id: number; id: number; name: string; vendor: string; kind: string }>("SELECT system_id, id, name, vendor, kind FROM components")) {
    const f = of(c.system_id);
    if (c.kind === "Software") f.software.push(c);
    if (c.vendor !== "") f.vendors.push(c.vendor);
    if (prohibitedMatch(`${c.vendor} ${c.name}`, list)) f.prohibited++;
  }
  for (const d of all<{ system_id: number; component_id: number | null }>("SELECT system_id, component_id FROM sbom_documents")) { const f = of(d.system_id); f.sboms++; f.sbomComponentIds.push(d.component_id); }
  for (const p of all<{ system_id: number; supplier: string }>("SELECT d.system_id, p.supplier FROM sbom_packages p JOIN sbom_documents d ON d.id = p.sbom_id"))
    if (prohibitedMatch(p.supplier, list)) of(p.system_id).prohibited++;
  for (const v of all<{ system_id: number; severity: string; state: string; poam_id: number | null }>("SELECT d.system_id, v.severity, v.state, v.poam_id FROM sbom_vulns v JOIN sbom_documents d ON d.id = v.sbom_id")) of(v.system_id).vulns.push(v);
  for (const s of all<{ system_id: number; name: string; criticality: string; last_assessed: string | null }>("SELECT system_id, name, criticality, last_assessed FROM suppliers")) {
    const f = of(s.system_id); f.suppliers.push(s);
    if (prohibitedMatch(s.name, list)) f.prohibited++;
  }
  return systems.map((s) => ({ s, sum: scrmSummary(of(s.id), today) }))
    .sort((a, b) => scrmOrder(a.sum, b.sum) || a.s.name.localeCompare(b.s.name));
}

export function scrmPicture(systemId: number, today = new Date().toISOString().slice(0, 10)) {
  const docs = sboms(systemId);
  const vulns = sbomVulns(systemId);
  const sup = suppliers(systemId);
  const software = all<{ id: number; name: string; vendor: string; version: string }>("SELECT id, name, vendor, version FROM components WHERE system_id = ? AND kind = 'Software' ORDER BY name", systemId);
  const covered = new Set(docs.map((d) => d.component_id).filter(Boolean));
  const openVulns = vulns.filter(isOpenVuln);
  const vendors = new Set(sup.map((s) => s.name.toLowerCase()));
  const vendorNames = [...new Set(all<{ vendor: string }>("SELECT DISTINCT vendor FROM components WHERE system_id = ? AND vendor <> ''", systemId).map((r) => r.vendor.trim()))];
  return {
    docs, vulns, suppliers: sup, prohibited: prohibitedFindings(systemId),
    openVulns: openVulns.length, openSevere: openVulns.filter((v) => v.severity === "critical" || v.severity === "high").length,
    openSevereUntracked: openVulns.filter((v) => (v.severity === "critical" || v.severity === "high") && !v.poam_id).length,
    softwareWithoutSbom: software.filter((c) => !covered.has(c.id)),
    suppliersOverdue: sup.filter((s) => s.criticality !== "Low" && (!s.last_assessed || (supplierDue(s) ?? "") < today)).length,
    vendorsNotInRegister: vendorNames.filter((v) => !vendors.has(v.toLowerCase())),
    packages: docs.reduce((a, d) => a + d.packages, 0),
  };
}
