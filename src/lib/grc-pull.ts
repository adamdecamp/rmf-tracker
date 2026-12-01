import "server-only";
import crypto from "node:crypto";
import { all, get, run } from "./db";
import { audit, type User } from "./auth";
import { guardedFetch, request, type Fetcher } from "./integ-connectors";
import { assertImporter } from "./oscal-results-import";
import type { GrcKind } from "./grc-mapped-core";

// Read-only pulls of a GRC tool's records through ServiceNow's Table API (docs/GRC-SYNC-DESIGN.md, step 4). Built from
// ServiceNow's Table API reference: GET /api/now/table/{tableName} with sysparm_query, sysparm_fields, sysparm_limit,
// sysparm_offset, sysparm_display_value and sysparm_exclude_reference_link; the response is { "result": [...] } with an
// X-Total-Count header; basic authentication as in its examples; "the calling user must have sufficient roles to access
// the data in the table". The table and fields are the administrator's choice: IRM and CAM table names aren't publicly
// documented and customers change them. The pulled rows go through the same column mapping, plan and apply as an
// uploaded export. Nothing is written to ServiceNow.

export type PullConfig = { instance: string; username: string; passwordEnv: string; table: string; query: string; fields: string };
const SECRET_ENV = /^RMF_INTEG_[A-Z0-9_]{1,60}$/;
const PAGE = 1000, MAX = 50_000;

export function pullProblems(c: PullConfig): string[] {
  const out: string[] = [];
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(c.instance)) out.push("The instance URL is https://<instance>.service-now.com (or your host), without a path.");
  if (!c.username.trim()) out.push("Enter the user name.");
  if (!SECRET_ENV.test(c.passwordEnv)) out.push("The password is read from an environment variable whose name starts with RMF_INTEG_ (secrets are never stored in the database).");
  if (!/^[a-z0-9_]{1,80}$/i.test(c.table)) out.push("The table name is letters, digits and underscores (for example the table your IRM or CAM application uses).");
  if (c.fields && !/^[a-z0-9_.]+(\s*,\s*[a-z0-9_.]+)*$/i.test(c.fields)) out.push("Fields are field names separated by commas.");
  if (c.query.length > 2000) out.push("The encoded query is longer than 2,000 characters.");
  return out;
}

export const pullConfig = (systemId: number, source: string, kind: GrcKind) => {
  const r = get<{ config: string; last_pulled_at: string | null; last_count: number | null }>("SELECT config, last_pulled_at, last_count FROM grc_pulls WHERE system_id = ? AND source = ? AND kind = ?", systemId, source, kind);
  return r ? { config: JSON.parse(r.config) as PullConfig, lastPulledAt: r.last_pulled_at, lastCount: r.last_count } : null;
};
export const pulls = (systemId: number, kind: GrcKind) => all<{ source: string; config: string; last_pulled_at: string | null; last_count: number | null }>("SELECT source, config, last_pulled_at, last_count FROM grc_pulls WHERE system_id = ? AND kind = ? ORDER BY source", systemId, kind)
  .map((r) => ({ source: r.source, config: JSON.parse(r.config) as PullConfig, lastPulledAt: r.last_pulled_at, lastCount: r.last_count }));

export function savePull(u: User, systemId: number, kind: GrcKind, source: string, input: Partial<PullConfig>) {
  assertImporter(u, systemId);
  const label = source.trim().slice(0, 80) || "ServiceNow";
  const c: PullConfig = { instance: (input.instance ?? "").trim().replace(/\/+$/, ""), username: (input.username ?? "").trim().slice(0, 200), passwordEnv: (input.passwordEnv ?? "").trim(),
    table: (input.table ?? "").trim(), query: (input.query ?? "").trim(), fields: (input.fields ?? "").replace(/\s+/g, "") };
  const p = pullProblems(c);
  if (p.length) throw new Error(p.join(" "));
  run(`INSERT INTO grc_pulls(system_id, source, kind, config, updated_by) VALUES (?,?,?,?,?)
       ON CONFLICT(system_id, source, kind) DO UPDATE SET config = excluded.config, updated_by = excluded.updated_by, updated_at = datetime('now')`, systemId, label, kind, JSON.stringify(c), u.id);
  audit(u, "Saved GRC pull settings", { system: systemId, details: { source: label, kind, instance: c.instance, table: c.table, query: c.query || undefined } });
  return label;
}

export function deletePull(u: User, systemId: number, kind: GrcKind, source: string) {
  assertImporter(u, systemId);
  run("DELETE FROM grc_pulls WHERE system_id = ? AND source = ? AND kind = ?", systemId, source, kind);
  audit(u, "Removed GRC pull settings", { system: systemId, details: { source, kind } });
}

/** Display values as text: reference fields come back as strings with sysparm_exclude_reference_link, anything else is JSON. */
const text = (v: unknown) => (v == null ? "" : typeof v === "object" ? (typeof (v as { display_value?: unknown }).display_value === "string" ? String((v as { display_value: string }).display_value) : JSON.stringify(v)) : String(v));

/** Read the table (GET only, paged), and keep the rows as an upload the column mapping turns into a plan. */
export async function pullNow(u: User, systemId: number, kind: GrcKind, source: string, f: Fetcher = guardedFetch) {
  assertImporter(u, systemId);
  const saved = pullConfig(systemId, source, kind);
  if (!saved) throw new Error("No pull is set up for that source.");
  const c = saved.config, p = pullProblems(c);
  if (p.length) throw new Error(p.join(" "));
  const pw = process.env[c.passwordEnv];
  if (!pw) throw new Error(`The environment variable ${c.passwordEnv} is not set on the server.`);
  const auth = `Basic ${Buffer.from(`${c.username}:${pw}`).toString("base64")}`;
  const rows: Record<string, string>[] = [];
  let total: number | null = null;
  for (let offset = 0; offset < MAX; offset += PAGE) {
    const qs = new URLSearchParams({ sysparm_limit: String(PAGE), sysparm_offset: String(offset), sysparm_display_value: "true", sysparm_exclude_reference_link: "true", ...(c.query ? { sysparm_query: c.query } : {}), ...(c.fields ? { sysparm_fields: c.fields } : {}) });
    const r = await request(f, `${c.instance}/api/now/table/${c.table}?${qs}`, { headers: { Authorization: auth, Accept: "application/json" } }, `ServiceNow table ${c.table}`, offset === 0 ? 1 : 4);
    if (offset === 0) { const t = Number(r.headers.get("x-total-count")); total = r.headers.get("x-total-count") != null && Number.isFinite(t) ? t : null; }
    const body = await r.json() as { result?: unknown };
    if (!Array.isArray(body.result)) throw new Error(`ServiceNow didn't return a record list for ${c.table} (expecting { "result": [...] }).`);
    for (const rec of body.result) if (rec && typeof rec === "object") rows.push(Object.fromEntries(Object.entries(rec as Record<string, unknown>).map(([k, v]) => [k, text(v)])));
    if (body.result.length < PAGE || (total != null && rows.length >= total)) break;
  }
  if (!rows.length) throw new Error(`ServiceNow returned no records from ${c.table}${c.query ? " for that query" : ""}. Check the query and that the user's roles can read the table.`);
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const note = total != null && rows.length < total ? `${rows.length} of the ${total} records ServiceNow reported (RAMP reads at most ${MAX})` : `pulled from ${c.table} through the Table API`;
  const data = JSON.stringify({ source, headers, rows, note });
  const sha = crypto.createHash("sha256").update(data).digest("hex");
  const name = `${c.table} (${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC)`;
  run("DELETE FROM emass_file_imports WHERE created_at < datetime('now', '-1 day')");
  const id = Number(run("INSERT INTO emass_file_imports(system_id, user_id, kind, filename, sha256, data) VALUES (?,?,?,?,?,?)", systemId, u.id, `mapped-${kind}`, name, sha, data).lastInsertRowid);
  run("UPDATE grc_pulls SET last_pulled_at = datetime('now'), last_count = ? WHERE system_id = ? AND source = ? AND kind = ?", rows.length, systemId, source, kind);
  audit(u, "Pulled GRC records", { system: systemId, details: { source, kind, instance: c.instance, table: c.table, records: rows.length, total, sha256: sha } });
  return id;
}
