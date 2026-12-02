import { audit } from "@/lib/auth";
import { authenticate, json, systemFor, notFound } from "@/lib/api";
import { allPrograms, programSummaryJson } from "@/lib/accred";

export const dynamic = "force-dynamic";

/** Every accreditation program for a system: whether it applies, the current stage, progress and steps due. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  const programs = allPrograms(s.id).map((st) => programSummaryJson(st));
  audit(c.user, "API: read accreditation programs", { system: s.id, details: { via: c.via } });
  return json({ system: { id: s.id, name: s.name, acronym: s.acronym }, note: "Where the system stands in each program's published process. The program's authority grants the accreditation; RAMP records it.", programs });
}
