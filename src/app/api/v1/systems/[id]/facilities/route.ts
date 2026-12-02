import { moduleGate } from "@/lib/modules";
import { audit } from "@/lib/auth";
import { authenticate, json, systemFor, notFound } from "@/lib/api";
import { facilityPicture, facilityState } from "@/lib/facility";

export const dynamic = "force-dynamic";

/** The facilities a system runs in, each with its approval for classified processing and where it stands (PE-3). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const off = moduleGate("facilities");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  const p = facilityPicture(s.id);
  const body = {
    system: { id: s.id, name: s.name, acronym: s.acronym },
    classification: p.classification || null,
    problems: p.problems,
    facilities: p.rows.map(({ f, k }) => ({
      id: f.id, name: f.name, location: f.location || null, kind: f.kind || null, status: f.status, approved_level: f.approved_level || null,
      approval_ref: f.approval_ref || null, approved_by: f.approved_by || null, approved_on: f.approved_on, review_due: f.review_due,
      owner: f.owner_name ?? null, approval_document: f.artifact_id ? { id: f.artifact_id, title: f.artifact_title ?? null } : null, state: facilityState(f, k), problems: k.problems, warnings: k.warnings, notes: f.notes,
    })),
  };
  audit(c.user, "API: read facilities", { system: s.id, details: { via: c.via } });
  return json(body);
}
