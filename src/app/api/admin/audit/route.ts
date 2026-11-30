import { currentUser, audit } from "@/lib/auth";
import { csv } from "@/lib/oscal";
import { chainRows, chainStart, chainAnchor, verifyChain } from "@/lib/audit-chain";

import { bannerCsv } from "@/lib/table-core";
import { getSetting } from "@/lib/db";
export const dynamic = "force-dynamic";

/** Export the whole audit log with its hash chain (administrators only). ?format=json (default) or csv. */
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u || !u.is_admin) return new Response("Not found", { status: 404 });
  const format = new URL(req.url).searchParams.get("format") === "csv" ? "csv" : "json";
  const rows = chainRows();
  const anchor = chainAnchor();
  const result = verifyChain(rows, anchor);
  const stamp = new Date().toISOString().slice(0, 10);
  // The export itself is audited; that entry follows the exported head, so the next export links back to it.
  audit(u, "Exported audit log", { details: { format, entries: rows.length, head: result.head, verified: result.ok } });
  const headers = { "Cache-Control": "private, no-store", "X-Audit-Chain-Head": result.head ?? "" };
  if (format === "csv") {
    const head = ["ID", "When (UTC)", "User ID", "Username", "System ID", "Action", "Entity", "Entity ID", "Details", "Previous Hash", "Hash"];
    const body = rows.map((r) => [r.id, r.at, r.user_id, r.username, r.system_id, r.action, r.entity, r.entity_id, r.details, r.prev_hash, r.hash].map((v) => (v == null ? "" : String(v))));
    return new Response(bannerCsv(getSetting("classification_banner") || "", csv([head, ...body])), { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="audit_log_${stamp}.csv"` } });
  }
  const doc = {
    format: "rmf-tracker-audit-log", version: 1, ...(getSetting("classification_banner") ? { marking: getSetting("classification_banner") } : {}), kind: "export", exported_at: new Date().toISOString(), exported_by: u.username,
    hash: { algorithm: "SHA-256", input: 'previous hash + "\\n" + JSON array [id, at, user_id, username, system_id, action, entity, entity_id, details]', genesis: "0".repeat(64) },
    chain_start: chainStart(), anchor, verification: result, entries: rows,
  };
  return new Response(JSON.stringify(doc, null, 2), { headers: { ...headers, "Content-Type": "application/json", "Content-Disposition": `attachment; filename="audit_log_${stamp}.json"` } });
}
