import { moduleGate } from "@/lib/modules";
import { audit } from "@/lib/auth";
import { authenticate, json, systemFor, notFound } from "@/lib/api";
import { sanitizationPicture, checkSanitization } from "@/lib/sanitize";

export const dynamic = "force-dynamic";

/** A system's media sanitization log, newest first, with each record's checks and the summary. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const off = moduleGate("inventory");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  const p = sanitizationPicture(s.id);
  const body = {
    system: { id: s.id, name: s.name, acronym: s.acronym },
    summary: p.summary,
    records: p.list.map((r) => ({
      id: r.id, performed_on: r.performed_on, media_type: r.media_type, description: r.description, serial: r.serial || null, classification: r.classification || null,
      component: r.component_name, method: r.method, technique: r.technique || null, tool: r.tool || null, performed_by: r.performed_by || null,
      verified_on: r.verified_on, verified_by: r.verified_by || null, verification: r.verification || null, destination: r.destination || null,
      certificate: r.artifact_id ? { id: r.artifact_id, title: r.artifact_title } : null, attention: checkSanitization(r), notes: r.notes,
    })),
  };
  audit(c.user, "API: read media sanitization log", { system: s.id, details: { via: c.via } });
  return json(body);
}
