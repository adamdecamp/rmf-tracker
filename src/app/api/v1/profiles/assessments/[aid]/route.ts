import { moduleGate } from "@/lib/modules";
import { authenticate, json } from "@/lib/api";
import { audit } from "@/lib/auth";
import { profileReqs } from "@/lib/profiles";
import { assessmentById, resultsOf, scoreOf, linkedPoams, packageStanding, reviewRule, reviewLog } from "@/lib/profile-assess";
import { coverageAndGaps } from "@/lib/profile-package";

export const dynamic = "force-dynamic";

/** One profile assessment: every requirement's result and statuses, owner, POA&M item, the three coverages and the gaps. */
export async function GET(req: Request, { params }: { params: Promise<{ aid: string }> }) {
  const off = moduleGate("profiles");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const a = assessmentById(c.user, Number((await params).aid));
  if (!a) return json({ error: "No such assessment, or you can't see it." }, 404);
  const titles = new Map(profileReqs(a.profile_id).map((r) => [r.ref, r.title])), poams = linkedPoams(a.id), sc = scoreOf(a), cg = coverageAndGaps(c.user, a);
  audit(c.user, "Read profile assessment through the API", { system: a.system_id ?? undefined, entity: "profile_assessment", id: a.id, details: { via: c.via } });
  return json({
    id: a.id, name: a.name, profile: a.profile, edition: a.edition, system_id: a.system_id, system: a.system ?? "Organization", type: a.type, status: a.status, standing: packageStanding(a),
    review: { rule_in_force: reviewRule(a.system_id), completed_under: a.review_rule ?? null, submitted_by: a.submitter ?? null, submitted_at: a.submitted_at ?? null, completed_by: a.completer, completed_at: a.completed_at, note: a.review_note || null, history: reviewLog(a.id).map((x) => ({ at: x.at, step: x.action, by: x.who, rule: x.rule, note: x.note || null })) },
    readiness: { satisfied: sc.satisfied, in_scope: sc.inScope, percent: sc.pct, explanation: sc.explain },
    coverage: { assessed: cg.coverage.assessed, mapped: cg.coverage.mapped, technical: cg.coverage.technical, total: cg.coverage.total, explanation: cg.coverage.explain },
    results: resultsOf(a.id).map((r) => ({
      requirement: r.req_ref, title: titles.get(r.req_ref) || null, result: r.result, implementation: r.implementation, evidence: r.evidence, evidence_ref: r.evidence_ref || null, evidence_on: r.evidence_on,
      remediation: r.remediation, not_applicable_because: r.justification || null, note: r.note || null, previously: r.previously || null, assessed_by: r.assessor_name, assessed_at: r.assessed_at,
      owner: r.owner_name, due_date: r.due_date, poam: poams.get(r.req_ref) ? { id: poams.get(r.req_ref)!.poam_id, status: poams.get(r.req_ref)!.status } : null,
    })),
    gaps: cg.gaps.map((g) => ({ requirement: g.ref, result: g.result, reasons: g.reasons, remediation: g.remediation })),
  });
}
