import { moduleGate } from "@/lib/modules";
import { authenticate, json } from "@/lib/api";
import { identities } from "@/lib/integ";

export const dynamic = "force-dynamic";

/** The identity inventory. A non-administrator's token sees an account only through findings on systems they can see. Filters: q, env. */
export async function GET(req: Request) {
  const off = moduleGate("integrations");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const q = new URL(req.url).searchParams;
  const rows = identities(c.user, { q: (q.get("q") ?? "").slice(0, 100) || undefined, env: (q.get("env") ?? "").slice(0, 60) || undefined });
  return json({ identities: rows.map((r) => ({ id: r.id, account: r.account, domain: r.domain || null, upn: r.upn, environment: r.environment, findings: r.findings, open: r.open,
    systems: r.systems ? r.systems.split(",") : [], sources: r.sources ? r.sources.split(",") : [], first_seen: r.first_seen, last_seen: r.last_seen })) });
}
