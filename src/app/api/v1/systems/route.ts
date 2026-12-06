import { all } from "@/lib/db";
import { audit, visibleSystemIds } from "@/lib/auth";
import { authenticate, json } from "@/lib/api";
import { baselineName } from "@/lib/systems";

export const dynamic = "force-dynamic";

/** Systems the token's owner can see. */
export async function GET(req: Request) {
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const ids = visibleSystemIds(c.user);
  const rows = all<Record<string, unknown>>("SELECT id, name, acronym, system_type, control_rev, baseline, conf, integ, avail, ato_status, ato_date, ato_expiration, registered_at, disposed_at, emass_system_id FROM systems ORDER BY name")
    .filter((s) => ids === "all" || ids.includes(Number(s.id)));
  for (const s of rows) s.baseline_name = s.baseline ? baselineName(String(s.baseline)) : null;
  audit(c.user, "API: listed systems", { details: { via: c.via, count: rows.length } });
  return json({ systems: rows });
}
