import { moduleGate } from "@/lib/modules";
import { audit } from "@/lib/auth";
import { authenticate, json } from "@/lib/api";
import { systemIdsUnder } from "@/lib/orgs";
import { certsAcross, certFilterOf, certMatches } from "@/lib/certs";

export const dynamic = "force-dynamic";

/** Certificates in use on every active system the token's user can see; ?show= attention (default), expired, expiring or all; ?unit= narrows to an organization unit. */
export async function GET(req: Request) {
  const off = moduleGate("pki");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const q = new URL(req.url).searchParams;
  const show = certFilterOf(q.get("show")), unit = Number(q.get("unit")) || null, under = unit ? systemIdsUnder(unit) : null;
  const rows = certsAcross(c.user).filter((x) => (!under || under.has(x.s.id)) && certMatches(x.k, show, x.c));
  audit(c.user, "API: read certificates across systems", { details: { via: c.via, show, unit, rows: rows.length } });
  return json({
    show, unit,
    certificates: rows.map(({ s, c: x, k }) => ({
      system: { id: s.id, name: s.name, acronym: s.acronym }, id: x.id, name: x.name, use: x.use, subject: x.subject, issued_by: x.issuer_type || null,
      not_after: x.not_after, days_left: k.daysLeft, owner: x.owner_name ?? null, state: k.state, problems: k.problems, warnings: k.warnings,
    })),
  });
}
