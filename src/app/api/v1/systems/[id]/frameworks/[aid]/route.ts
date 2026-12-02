import { moduleGate } from "@/lib/modules";
import { audit } from "@/lib/auth";
import { authenticate, json, systemFor, notFound } from "@/lib/api";
import { fwAssessment, fwView } from "@/lib/frameworks";

export const dynamic = "force-dynamic";

/** One 800-171 / CMMC assessment: its result and every requirement's result, objectives, notes and POA&M item. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; aid: string }> }) {
  const off = moduleGate("frameworks");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const p = await params;
  const s = systemFor(c, p.id);
  const a = s ? fwAssessment(Number(p.aid)) : undefined;
  if (!s || !a || a.system_id !== s.id) return notFound();
  const v = fwView(a);
  const ded = new Map(v.score.deductions.map((d) => [d.id, d.points]));
  audit(c.user, "API: read framework assessment", { system: s.id, entity: "fw_assessment", id: a.id, details: { via: c.via } });
  return json({
    system: { id: s.id, name: s.name, acronym: s.acronym },
    assessment: { id: a.id, name: a.name, framework: a.target, label: v.t.label, status: a.status, outcome: a.outcome, result: v.outcome.label, score: v.score.score, max: v.score.max,
      assessed_on: a.assessed_on, status_date: a.status_date, closeout_on: a.closeout_on, scope: a.scope, cage_codes: a.cage_codes, assessor: a.assessor, assessment_uid: a.assessment_uid, ssp: a.ssp_ref },
    requirements: v.reqs.map((r) => {
      const res = v.res.get(r.id);
      return { id: r.id, family: r.familyTitle, result: res?.result ?? null, partially_effective: !!res?.partial, points_deducted: res?.result === "NOT MET" ? ded.get(r.id) ?? 0 : null,
        objectives: JSON.parse(res?.objectives ?? "{}"), note: res?.note ?? "", poam_id: res?.poam_id ?? null, carried_forward: !!res?.carried, updated_at: res?.updated_at ?? null };
    }),
  });
}
