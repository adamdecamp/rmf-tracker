import { moduleGate } from "@/lib/modules";
import { authenticate, json } from "@/lib/api";
import { findings, findingFilter } from "@/lib/integ";
import { apiFinding, page } from "@/lib/integ-api";

export const dynamic = "force-dynamic";

/**
 * Correlated findings on systems the token owner can see, with the same filters as the Findings page and its CSV
 * (one shared parser): type, severity, status (one status, "active" for open or pending verification, the default, or
 * "all"), system, unit, env, asset, owner, source, profile, control, identity, since and until (YYYY-MM-DD), and q.
 * Paging: limit (1 to 1000, default 200) and offset.
 */
export async function GET(req: Request) {
  const off = moduleGate("integrations");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const q = new URL(req.url).searchParams;
  const { limit, offset } = page(q);
  const rows = findings(c.user, { ...findingFilter(c.user, (k) => q.get(k)), limit: offset + limit + 1 });
  return json({ findings: rows.slice(offset, offset + limit).map((r) => apiFinding(r)), offset, limit, more: rows.length > offset + limit });
}
