import { audit } from "@/lib/auth";
import { authenticate, json } from "@/lib/api";
import { buildTargetsFile, canViewPosture } from "@/lib/posture-report";

export const dynamic = "force-dynamic";

/** The targets this organization sets for those it oversees, as the targets file (token owner: an administrator or posture viewer). */
export async function GET(req: Request) {
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  if (!canViewPosture(c.user)) return json({ error: "The token's owner doesn't see reported posture." }, 403);
  let t;
  try { t = buildTargetsFile(c.user, new Date(), true); } catch (e) { return json({ error: e instanceof Error ? e.message : String(e) }, 409); }
  audit(c.user, "API: read posture targets", { details: { via: c.via, targets: Object.keys(t.targets).length, sha256: t.sha256 } });
  return json(t);
}
