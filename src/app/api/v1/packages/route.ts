import { moduleGate } from "@/lib/modules";
import { audit } from "@/lib/auth";
import { authenticate, json } from "@/lib/api";
import { findPackages } from "@/lib/packages";

export const dynamic = "force-dynamic";

/**
 * Which of the token user's active systems include a package (SBOM packages and software inventory items), and whether
 * each version is in an affected range. Query: q (a name, a package URL or a CPE), versions (optional, such as
 * ">=2.0-beta9 <2.15.0"), contains=1 to match names that contain q.
 */
export async function GET(req: Request) {
  const off = moduleGate("packages");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const p = new URL(req.url).searchParams;
  const r = findPackages(c.user, (p.get("q") ?? "").slice(0, 500), (p.get("versions") ?? "").slice(0, 500), p.get("contains") === "1");
  if (!r.query) return json({ error: "Give q: a package name, a package URL (pkg:…) or a CPE (cpe:2.3:…)." }, 400);
  if (r.error) return json({ error: `versions: ${r.error}` }, 400);
  const ranged = r.range.length > 0;
  audit(c.user, "API: software package search", { details: { via: c.via, query: r.queryText, versions: r.rangeText, hits: r.hits.length } });
  return json({
    query: r.queryText, kind: r.query.kind, versions: ranged ? r.rangeText : null,
    searched_systems: r.searched, systems: r.systems, affected_systems: ranged ? r.affectedSystems : null, unknown_versions: ranged ? r.unknownVersions : null, stale_sbom_results: r.staleSbomHits,
    hits: r.hits.map((h) => ({ system_id: h.system_id, system: h.system, source: h.source, where: h.where, package: h.name, version: h.version, supplier: h.supplier, identifier: h.identifier, in_affected_range: ranged ? h.affected : null })),
    software_without_sbom: r.gaps.map((g) => ({ system_id: g.system_id, system: g.system, components: g.uncovered, sboms: g.sboms })),
  });
}
