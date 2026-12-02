import { moduleGate } from "@/lib/modules";
import { authenticate, json } from "@/lib/api";
import { finding, observations } from "@/lib/integ";
import { apiFinding, apiObservation } from "@/lib/integ-api";

export const dynamic = "force-dynamic";

/** One finding with every source observation. Add ?raw=1 for each source's original record. */
export async function GET(req: Request, { params }: { params: Promise<{ fid: string }> }) {
  const off = moduleGate("integrations");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const f = finding(c.user, Number((await params).fid));
  if (!f) return json({ error: "No such finding, or it is on a system you don't have a role on." }, 404);
  const raw = new URL(req.url).searchParams.get("raw") === "1";
  return json({ finding: apiFinding(f), observations: observations(f.id).map((o) => apiObservation(o, raw)) });
}
