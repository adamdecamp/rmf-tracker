import { authenticate, json } from "@/lib/api";
import { findings, FINDING_STATUSES, RECORD_TYPES, SEVERITIES } from "@/lib/integ";
import { apiFinding, page } from "@/lib/integ-api";

export const dynamic = "force-dynamic";

/**
 * Correlated findings on systems the token owner can see. Filters: type, severity, status (one status, "active" for open
 * or pending verification, which is the default, or "all"), system, source (product key), since (YYYY-MM-DD: last seen on
 * or after) and q (title, CVE or STIG rule). Paging: limit (1 to 1000, default 200) and offset.
 */
export async function GET(req: Request) {
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const q = new URL(req.url).searchParams;
  const pick = (v: string | null, ok: readonly string[]) => (v && ok.includes(v) ? v : undefined);
  const st = q.get("status") ?? "active";
  const { limit, offset } = page(q);
  const rows = findings(c.user, {
    type: pick(q.get("type"), RECORD_TYPES), severity: pick(q.get("severity"), SEVERITIES),
    status: st === "all" ? undefined : pick(st, FINDING_STATUSES) ?? "active",
    system: Number(q.get("system")) || undefined, source: (q.get("source") ?? "").slice(0, 60) || undefined, q: (q.get("q") ?? "").slice(0, 100) || undefined,
    since: /^\d{4}-\d{2}-\d{2}$/.test(q.get("since") ?? "") ? q.get("since")! : undefined, limit: offset + limit + 1,
  });
  return json({ findings: rows.slice(offset, offset + limit).map((r) => apiFinding(r)), offset, limit, more: rows.length > offset + limit });
}
