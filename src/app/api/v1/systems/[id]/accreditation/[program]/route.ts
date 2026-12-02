import { audit } from "@/lib/auth";
import { authenticate, json, systemFor, notFound } from "@/lib/api";
import { programById, programStatus, programSummaryJson, programStepsJson } from "@/lib/accred";

export const dynamic = "force-dynamic";

/** One accreditation program for a system, every step with its citations, status, finding, recorded values and due date. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; program: string }> }) {
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const p = await params;
  const s = systemFor(c, p.id);
  if (!s) return notFound();
  if (!programById(p.program)) return json({ error: "No such program. Use fedramp, govramp, txramp, icd503 or jsig." }, 404);
  const st = programStatus(s.id, p.program)!;
  audit(c.user, "API: read accreditation workflow", { system: s.id, details: { via: c.via, program: p.program } });
  return json({ system: { id: s.id, name: s.name, acronym: s.acronym }, ...programSummaryJson(st), ...programStepsJson(s.id, st) });
}
