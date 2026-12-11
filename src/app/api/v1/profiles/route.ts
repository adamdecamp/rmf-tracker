import { moduleGate } from "@/lib/modules";
import { authenticate, json } from "@/lib/api";
import { profiles, profileCoverage } from "@/lib/profiles";

export const dynamic = "force-dynamic";

/** Framework profile editions loaded in the app, with mapping coverage (accepted mappings only; not assessment results). */
export async function GET(req: Request) {
  const off = moduleGate("profiles");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const q = new URL(req.url).searchParams, family = q.get("family"), issuer = q.get("issuer");
  return json({
    profiles: profiles().filter((p) => (!family || p.family === family) && (!issuer || p.issuer === issuer)).map((p) => {
      const cov = profileCoverage(p.id);
      return {
        id: p.id, family: p.family, title: p.title, publisher: p.publisher || null, issuer: p.issuer, edition: p.edition, kind: p.kind, content: p.content, status: p.status,
        effective_from: p.effective_from, effective_to: p.effective_to, last_reviewed: p.last_reviewed, source: p.source || null, license_note: p.license_note || null, file_sha256: p.file_sha256 || null,
        benchmark: p.bench_product ? { product: p.bench_product, version: p.bench_version, profile: p.bench_profile } : undefined,
        requirements: cov.total, mapping_coverage: { full: cov.full, partial: cov.partial, supporting: cov.supporting, awaiting_review: cov.awaiting, not_mapped: cov.unmapped, note: "Accepted mappings to library controls; not an assessment result." },
      };
    }),
  });
}
