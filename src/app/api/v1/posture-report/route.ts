import { audit } from "@/lib/auth";
import { authenticate, json } from "@/lib/api";
import { buildPostureReport, recordSent } from "@/lib/posture-report";

export const dynamic = "force-dynamic";

/** This organization's posture report, as the file the metrics page downloads (?unit=, ?fisma=1, ?systems=1, ?directives=1, ?include=1), over the token owner's systems. */
export async function GET(req: Request) {
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const q = new URL(req.url).searchParams;
  const unitId = Number(q.get("unit")) || null;
  const r = buildPostureReport(c.user, { unit: unitId, fismaOnly: q.get("fisma") === "1", systems: q.get("systems") === "1", directives: q.get("directives") === "1", includeReceived: q.get("include") === "1" });
  audit(c.user, "API: read posture report", { details: { via: c.via, unit: r.unit, systems: !!r.systems, directives: r.directives?.length, sha256: r.sha256 } });
  recordSent(c.user, r, unitId, "api");
  return json(r);
}
