import { moduleGate } from "@/lib/modules";
import { audit } from "@/lib/auth";
import { authenticate, json, systemFor, notFound } from "@/lib/api";
import { certPicture } from "@/lib/certs";

export const dynamic = "force-dynamic";

/** A system's PKI certificates with where each stands (expiry, key strength, issuer) and the summary. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const off = moduleGate("pki");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const s = systemFor(c, (await params).id);
  if (!s) return notFound();
  const p = certPicture(s.id);
  const body = {
    system: { id: s.id, name: s.name, acronym: s.acronym },
    dod: p.dod,
    summary: { in_use: p.summary.inUse, expired: p.summary.expired, expiring: p.summary.expiring, attention: p.summary.attention },
    certificates: p.rows.map(({ c: x, k }) => ({
      id: x.id, name: x.name, use: x.use, status: x.status, component: x.component_name, subject: x.subject, issuer: x.issuer, issued_by: x.issuer_type || null,
      serial: x.serial || null, not_before: x.not_before, not_after: x.not_after, days_left: k.daysLeft,
      key: { algorithm: x.key_alg || null, size: x.key_size, curve: x.curve || null }, subject_alt_names: x.sans || null, sha256: x.sha256 || null, source: x.source,
      owner: x.owner_name ?? null, state: k.state, problems: k.problems, warnings: k.warnings, notes: x.notes,
    })),
  };
  audit(c.user, "API: read certificates", { system: s.id, details: { via: c.via } });
  return json(body);
}
