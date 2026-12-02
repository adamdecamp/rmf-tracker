import { moduleGate } from "@/lib/modules";
import { authenticate, json } from "@/lib/api";
import { postureMatrix } from "@/lib/posture";

export const dynamic = "force-dynamic";

/** Framework posture: for the organization and each system the token owner can see, per profile family, the decision in force, the latest assessment and the readiness trend. Filter: family. */
export async function GET(req: Request) {
  const off = moduleGate("profiles");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const family = (new URL(req.url).searchParams.get("family") ?? "").slice(0, 100);
  const m = postureMatrix(c.user, { family: family || undefined });
  return json({
    note: "Readiness counts satisfied requirements against those in scope, from recorded results; it is not an audit opinion.",
    profiles: m.families.map((f) => ({ family: f.family, title: f.title, loaded: f.loaded })),
    scopes: m.rows.map((r) => ({ system_id: r.scope.id, scope: r.scope.name, profiles: m.families.map((f) => { const x = r.cells.get(f.family)!; return {
      family: f.family, state: x.state, decision: x.decision, decided_for: x.from, latest: x.latest, trend: x.history, reassessment: x.reassess }; }) })),
  });
}
