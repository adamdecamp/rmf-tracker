import { moduleGate } from "@/lib/modules";
import { audit } from "@/lib/auth";
import { authenticate, json } from "@/lib/api";
import { systemIdsUnder } from "@/lib/orgs";
import { facilitiesAcross, facilityFilterOf, facilityMatches, facilityState } from "@/lib/facility";

export const dynamic = "force-dynamic";

/** Facilities in use on every active system the token's user can see; ?show= attention (default), review or all; ?unit= narrows to an organization unit. */
export async function GET(req: Request) {
  const off = moduleGate("facilities");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const q = new URL(req.url).searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const show = facilityFilterOf(q.get("show")), unit = Number(q.get("unit")) || null, under = unit ? systemIdsUnder(unit) : null;
  const rows = facilitiesAcross(c.user).filter((x) => (!under || under.has(x.s.id)) && facilityMatches(x.f, x.k, show, today));
  audit(c.user, "API: read facilities across systems", { details: { via: c.via, show, unit, rows: rows.length } });
  return json({
    show, unit,
    facilities: rows.map(({ s, f, k }) => ({
      system: { id: s.id, name: s.name, acronym: s.acronym, classification: s.classification || null }, id: f.id, name: f.name, kind: f.kind || null,
      approved_level: f.approved_level || null, approval_ref: f.approval_ref || null, review_due: f.review_due, owner: f.owner_name ?? null,
      state: facilityState(f, k), problems: k.problems, warnings: k.warnings,
    })),
  });
}
