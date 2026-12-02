import { moduleGate } from "@/lib/modules";
import { authenticate, json } from "@/lib/api";
import { profiles } from "@/lib/profiles";
import { assessmentsFor, scoreOf, packageStanding, reviewRule } from "@/lib/profile-assess";

export const dynamic = "force-dynamic";

/** Profile assessments the token owner can see (organization ones, and those of systems they have a role on). Filter: profile. */
export async function GET(req: Request) {
  const off = moduleGate("profiles");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const only = Number(new URL(req.url).searchParams.get("profile")) || null;
  const list = profiles().filter((p) => !only || p.id === only).flatMap((p) => assessmentsFor(c.user, p.id));
  return json({
    assessments: list.map((a) => {
      const sc = scoreOf(a);
      return {
        id: a.id, name: a.name, profile_id: a.profile_id, profile: a.profile, edition: a.edition, system_id: a.system_id, system: a.system ?? "Organization", type: a.type, status: a.status,
        as_of: a.as_of, period_start: a.period_start, period_end: a.period_end, assessor: a.assessor || null, formal_ref: a.formal_ref || null, completed_at: a.completed_at,
        readiness: { satisfied: sc.satisfied, partially: sc.partial, not_satisfied: sc.notSatisfied, not_assessed: sc.notAssessed, not_applicable: sc.na, in_scope: sc.inScope, percent: sc.pct, explanation: sc.explain },
        standing: packageStanding(a),
        review: { rule_in_force: reviewRule(a.system_id), completed_under: a.review_rule ?? null, submitted_by: a.submitter ?? null, submitted_at: a.submitted_at ?? null, completed_by: a.completer, completed_at: a.completed_at, note: a.review_note || null },
      };
    }),
  });
}
