import { moduleGate } from "@/lib/modules";
import { audit } from "@/lib/auth";
import { authenticate, json, systemFor, notFound } from "@/lib/api";
import { fwAssessments, fwView, systemStandings } from "@/lib/frameworks";
import { sspPicture, latestSsp } from "@/lib/ssp171";
import { scopePicture } from "@/lib/cmmc-scope";

export const dynamic = "force-dynamic";

/** A system's required frameworks, its 800-171 / CMMC assessments, its published system security plans and its CMMC scope. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const off = moduleGate("frameworks");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  const today = new Date().toISOString().slice(0, 10);
  const sc = scopePicture(s.id);
  const plan = (rev: "r2" | "r3") => { const v = latestSsp(s.id, rev), c2 = sspPicture(s.id, rev).c; return { documented: c2.documented, total: c2.total, latest: v ? { id: v.id, version: v.version, title: v.title, published_on: v.published_on, sha256: v.sha256 } : null }; };
  const body = {
    system: { id: s.id, name: s.name, acronym: s.acronym },
    required: systemStandings(s.id, today).map((r) => ({ framework: r.target, label: r.t.label, basis: r.basis, standing: r.standing.state, detail: r.standing.detail, assessment_id: r.standing.via?.id ?? null })),
    assessments: fwAssessments(s.id).map((a) => {
      const v = fwView(a, today);
      return { id: a.id, name: a.name, framework: a.target, status: a.status, outcome: a.outcome, score: v.score.score, max: v.score.max, assessed_on: a.assessed_on, status_date: a.status_date,
        closeout_on: a.closeout_on, state: v.life.state, valid_until: v.life.validUntil, closeout_due: v.life.closeoutDue, affirmation_due: v.life.affirmDue,
        counts: { met: v.score.met, not_met: v.score.notMet, na: v.score.na, not_assessed: v.score.unassessed }, scope: a.scope, cage_codes: a.cage_codes, assessor: a.assessor, ssp: a.ssp_ref };
    }),
    ssp: { r2: plan("r2"), r3: plan("r3") },
    cmmc_scope: { level: sc.level, in_scope: sc.summary.inScope, total: sc.summary.total, by_category: Object.fromEntries(sc.summary.by.map((x) => [x.category, x.count])), uncategorized: sc.summary.uncategorized, gaps: sc.gaps.length, service_provider_issues: sc.espProblems },
  };
  audit(c.user, "API: read frameworks", { system: s.id, details: { via: c.via } });
  return json(body);
}
