import { moduleGate } from "@/lib/modules";
import { authenticate, json } from "@/lib/api";
import { libControls, controlMappings } from "@/lib/profiles";
import { controlEvidence, stateOf } from "@/lib/lib-evidence";
import { linksForControl } from "@/lib/lib-findings";

export const dynamic = "force-dynamic";

/**
 * The shared control library: each control with its mappings (and review state), its evidence (current, stale or
 * awaiting review; only from systems the token owner can see) and its linked tool findings, counted from visible systems.
 */
export async function GET(req: Request) {
  const off = moduleGate("profiles");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const all = new URL(req.url).searchParams.get("status") === "all";
  return json({
    controls: libControls().filter((x) => all || x.status === "Active").map((x) => {
      const links = linksForControl(c.user, x.id);
      return {
        id: x.id, ref: x.ref, title: x.title, statement: x.statement || null, owner: x.owner, status: x.status,
        mappings: controlMappings(x.id).map((m) => ({ profile: m.profile, edition: m.edition, requirement: m.req_ref, relation: m.relation, review: m.review, origin: m.origin })),
        evidence: controlEvidence(c.user, x.id).map((e) => ({ kind: e.kind, title: e.title, reference: e.reference || null, scope: e.system ?? "Organization", collected_on: e.collected_on, valid_until: e.valid_until, state: stateOf(e) })),
        tool_findings: { open: links.summary.open, linked: links.summary.total, note: links.partial ? "Counted from systems the token owner can see." : undefined },
      };
    }),
  });
}
