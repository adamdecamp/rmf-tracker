import { moduleGate } from "@/lib/modules";
import { authenticate, json } from "@/lib/api";
import { assets } from "@/lib/integ";
import { page } from "@/lib/integ-api";

export const dynamic = "force-dynamic";

/** Correlated assets on systems the token owner can see. Filters: system, q (name or address), review=1. Paging: limit and offset. */
export async function GET(req: Request) {
  const off = moduleGate("integrations");
  if (off) return off;
  const c = authenticate(req, "read");
  if (c instanceof Response) return c;
  const q = new URL(req.url).searchParams;
  const { limit, offset } = page(q);
  const rows = assets(c.user, { system: Number(q.get("system")) || undefined, q: (q.get("q") ?? "").slice(0, 100) || undefined, review: q.get("review") === "1" });
  const parse = (s: string | null) => { try { return JSON.parse(s ?? "null"); } catch { return null; } };
  return json({
    assets: rows.slice(offset, offset + limit).map((a) => ({
      id: a.id, kind: a.kind, name: a.name, hostname: a.hostname, fqdn: a.fqdn, ip: a.ip, mac: a.mac, os: a.os, app_id: a.app_id, environment: a.environment,
      system_id: a.system_id, system: a.system, open_findings: a.open, sources: a.sources ? a.sources.split(",") : [], needs_review: !!a.review, match_note: a.match_note,
      ports: parse(a.ports), first_seen: a.first_seen, last_seen: a.last_seen,
    })),
    offset, limit, more: rows.length > offset + limit,
  });
}
