import { moduleGate } from "@/lib/modules";
import { authenticate, json } from "@/lib/api";
import { profile, profileReqs, profileMappings } from "@/lib/profiles";
import { profileReferences } from "@/lib/map-suggest";

export const dynamic = "force-dynamic";

/** One profile edition: its requirements and the mappings to library controls (each with its review state). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const off = moduleGate("profiles");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const p = profile(Number((await params).id));
  if (!p) return json({ error: "No such profile edition." }, 404);
  const x = profileReferences(p);
  return json({
    id: p.id, family: p.family, title: p.title, edition: p.edition, kind: p.kind, content: p.content, status: p.status,
    requirements: profileReqs(p.id).map((r) => ({ ref: r.ref, parent: r.parent_ref || null, kind: r.kind, title: r.title || null, text: r.text || null,
      ...(x?.by.get(r.ref) ? { [x.kind === "listed" ? "informative_references" : "listed_by_csf_2_0"]: x.by.get(r.ref) } : {}) })),
    ...(x ? { references_note: `${x.label} (bundled; identifiers only). ${x.caveat}` } : {}),
    mappings: profileMappings(p.id).map((m) => ({ requirement: m.req_ref, control: m.control_ref, control_title: m.control_title, relation: m.relation, confidence: m.confidence, origin: m.origin,
      review: m.review, reviewed_by: m.reviewer, reviewed_at: m.reviewed_at, rationale: m.rationale, limitations: m.limitations || null })),
  });
}
