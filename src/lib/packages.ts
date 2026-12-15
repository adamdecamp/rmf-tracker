import "server-only";
import { all } from "./db";
import { visibleSystemIds, type User } from "./auth";
import { parsePackageQuery, sbomPackageMatches, inventoryMatches, queryVersion, queryText, type PkgQuery } from "./packages-core";
import { parseRange, inRange, rangeText, type Range } from "./versions-core";
export * from "./packages-core";

export type PkgHit = {
  system_id: number; system: string; source: "SBOM" | "Inventory";
  /** The SBOM (its subject or file name, and the inventory component it describes) or the inventory item. */
  where: string; href: string;
  name: string; version: string; supplier: string; identifier: string;
  /** In the affected range, outside it, or null when the version can't be placed (or no range was given). */
  affected: boolean | null;
};

/** How old an SBOM can be before a result from it is called out. */
export const STALE_DAYS = 180;

export type PkgSearch = {
  query: PkgQuery | null; queryText: string; range: Range; rangeText: string; error?: string | undefined;
  hits: PkgHit[];
  systems: number; affectedSystems: number; unknownVersions: number;
  /** Results from SBOMs more than STALE_DAYS old, which may not reflect what is installed now. */
  staleSbomHits: number;
  /** Active systems searched, and those whose software the search can't fully see: software components without an SBOM. */
  searched: number;
  gaps: { system_id: number; system: string; sboms: number; uncovered: number }[];
};

const sysLabel = (r: { sys_name: string; acronym: string | null }) => (r.acronym ? `${r.sys_name} (${r.acronym})` : r.sys_name);

/**
 * Every SBOM package and software inventory item, in the active systems the user can see, that is the package asked
 * for, with whether its version is in the affected range. A version range left blank takes the version the query itself
 * names (pkg:npm/lodash@4.17.20), if any.
 */
export function findPackages(u: User, q: string, versions: string, contains = false): PkgSearch {
  const query = parsePackageQuery(q);
  const vtext = versions.trim() || (query ? queryVersion(query) : "");
  const { range, error } = parseRange(vtext);
  const empty: PkgSearch = { query, queryText: query ? queryText(query) : q.trim(), range, rangeText: rangeText(range), error, hits: [], systems: 0, affectedSystems: 0, unknownVersions: 0, staleSbomHits: 0, searched: 0, gaps: [] };
  const ids = visibleSystemIds(u);
  const scope = ids === "all" ? "" : ids.length ? ` AND s.id IN (${ids.join(",")})` : " AND 0";
  const active = `s.disposed_at IS NULL${scope}`;
  empty.searched = all<{ n: number }>(`SELECT COUNT(*) AS n FROM systems s WHERE ${active}`)[0]?.n ?? 0;
  empty.gaps = all<{ system_id: number; sys_name: string; acronym: string | null; sboms: number; uncovered: number }>(
    `SELECT s.id AS system_id, s.name AS sys_name, s.acronym,
       (SELECT COUNT(*) FROM sbom_documents d WHERE d.system_id = s.id) AS sboms,
       (SELECT COUNT(*) FROM components c WHERE c.system_id = s.id AND c.kind = 'Software' AND NOT EXISTS (SELECT 1 FROM sbom_documents d WHERE d.component_id = c.id)) AS uncovered
     FROM systems s WHERE ${active} ORDER BY s.name`,
  ).filter((r) => r.uncovered > 0).map((r) => ({ system_id: r.system_id, system: sysLabel(r), sboms: r.sboms, uncovered: r.uncovered }));
  if (!query || error) return empty;

  // A broad SQL filter first (LIKE treats _ and % as wildcards, so it only ever finds more); the exact test is in JS.
  const like = `%${query.kind === "name" ? query.name : query.kind === "purl" ? query.name : query.product}%`;
  const judge = (version: string) => (range.length ? inRange(version, range) : null);
  const hits: PkgHit[] = [];
  const staleBefore = new Date(Date.now() - STALE_DAYS * 86_400_000).toISOString().slice(0, 10);
  let stale = 0;
  for (const p of all<{ name: string; version: string; supplier: string; purl: string; cpe: string; hash: string; sbom_id: number; subject: string; filename: string; created: string; imported_at: string; system_id: number; component: string | null; sys_name: string; acronym: string | null }>(
    `SELECT p.name, p.version, p.supplier, p.purl, p.cpe, p.hash, d.id AS sbom_id, d.subject, d.filename, d.created, d.imported_at, d.system_id, c.name AS component, s.name AS sys_name, s.acronym
     FROM sbom_packages p JOIN sbom_documents d ON d.id = p.sbom_id JOIN systems s ON s.id = d.system_id LEFT JOIN components c ON c.id = d.component_id
     WHERE ${active} AND (lower(p.name) LIKE ? OR lower(p.purl) LIKE ? OR lower(p.cpe) LIKE ?)`, like, like, like)) {
    if (!sbomPackageMatches(p, query, contains)) continue;
    if ((p.created || p.imported_at).slice(0, 10) < staleBefore) stale++;
    hits.push({
      system_id: p.system_id, system: sysLabel(p), source: "SBOM", where: `${p.subject || p.filename}${p.component ? ` (${p.component})` : ""}, SBOM of ${(p.created || p.imported_at).slice(0, 10)}`,
      href: `/systems/${p.system_id}/supply-chain?sbom=${p.sbom_id}#sbom-${p.sbom_id}`,
      name: p.name, version: p.version, supplier: p.supplier, identifier: p.purl || p.cpe || p.hash, affected: judge(p.version),
    });
  }
  const inv = query.kind === "cpe" ? `%${query.product.replace(/_/g, "%")}%` : like;
  for (const c of all<{ id: number; name: string; vendor: string; version: string; system_id: number; sys_name: string; acronym: string | null }>(
    `SELECT c.id, c.name, c.vendor, c.version, c.system_id, s.name AS sys_name, s.acronym FROM components c JOIN systems s ON s.id = c.system_id
     WHERE ${active} AND c.kind = 'Software' AND lower(c.vendor || ' ' || c.name) LIKE ?`, inv)) {
    if (!inventoryMatches(c, query)) continue;
    hits.push({ system_id: c.system_id, system: sysLabel(c), source: "Inventory", where: "Software inventory", href: `/systems/${c.system_id}/inventory#c-${c.id}`,
      name: c.name, version: c.version, supplier: c.vendor, identifier: "", affected: judge(c.version) });
  }
  // Affected first, then versions that can't be placed, then the rest; by system and name within each.
  const rank = (h: PkgHit) => (h.affected === true ? 0 : h.affected === null ? 1 : 2);
  hits.sort((a, b) => rank(a) - rank(b) || a.system.localeCompare(b.system) || a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  const systems = new Set(hits.map((h) => h.system_id));
  const affected = new Set(hits.filter((h) => h.affected).map((h) => h.system_id));
  return { ...empty, staleSbomHits: stale, hits, systems: systems.size, affectedSystems: affected.size, unknownVersions: range.length ? hits.filter((h) => h.affected === null).length : 0 };
}

export const PKG_CSV_HEAD = ["System", "Source", "Where", "Package", "Version", "Supplier or Vendor", "Identifier", "In Affected Range"];
export const pkgCsvRow = (h: PkgHit, ranged: boolean) => [h.system, h.source, h.where, h.name, h.version, h.supplier, h.identifier, !ranged ? "" : h.affected === null ? "Version unknown" : h.affected ? "Yes" : "No"];
