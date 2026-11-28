import "server-only";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { all, get, run, tx, getSetting } from "./db";
import { audit, type User } from "./auth";
import { getSystem, type System } from "./systems";
import { emassPoams, emassTestResults } from "./emass";
import {
  planPoams, planTests, planControls, responseItems, errorText, chunk, hash, milestoneBody, SLCM_FIELDS,
  type Slcm, type ControlIn, type ControlPlanRow, type LocalPoam, type RemotePoam, type PoamAction, type TestPlanRow, type ApiItemResult,
} from "./emass-api-core";
export * from "./emass-api-core";

/* ---------- connection ---------- */

export function emassConfig() {
  return {
    url: (getSetting("emass_url") ?? "").replace(/\/+$/, ""),
    userUid: getSetting("emass_user_uid") ?? "",
    verifyTls: getSetting("emass_verify") !== "0",
    apiKeySet: !!process.env.RMF_EMASS_API_KEY,
    cert: process.env.RMF_EMASS_PFX ? `PFX ${process.env.RMF_EMASS_PFX}` : process.env.RMF_EMASS_CERT ? `PEM ${process.env.RMF_EMASS_CERT}` : "",
  };
}
export const emassReady = () => { const c = emassConfig(); return !!c.url && c.apiKeySet; };

const loopback = (u: URL) => ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);

function clientCert(): https.RequestOptions {
  const e = process.env;
  try {
    if (e.RMF_EMASS_PFX) return { pfx: fs.readFileSync(e.RMF_EMASS_PFX), passphrase: e.RMF_EMASS_PFX_PASSPHRASE };
    if (e.RMF_EMASS_CERT && e.RMF_EMASS_KEY) return { cert: fs.readFileSync(e.RMF_EMASS_CERT), key: fs.readFileSync(e.RMF_EMASS_KEY), passphrase: e.RMF_EMASS_KEY_PASSPHRASE };
  } catch (err) { throw new Error(`Cannot read the eMASS client certificate: ${err instanceof Error ? err.message : err}`); }
  return {};
}

/** The user-uid eMASS records for changes: the signed-in user's DoD ID when known, else the configured service account. */
export function userUidFor(u: User | null) {
  const edipi = u ? get<{ cert_edipi: string | null }>("SELECT cert_edipi FROM users WHERE id = ?", u.id)?.cert_edipi : null;
  return edipi || emassConfig().userUid;
}

type Res = { status: number; body: unknown };

async function call(method: "GET" | "POST" | "PUT", path: string, o: { body?: unknown; uid?: string } = {}): Promise<Res> {
  const cfg = emassConfig();
  if (!cfg.url) throw new Error("No eMASS API address is configured.");
  if (!process.env.RMF_EMASS_API_KEY) throw new Error("RMF_EMASS_API_KEY is not set on the server.");
  const u = new URL(cfg.url + path);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && loopback(u))) throw new Error("The eMASS API address must use https.");
  if (method !== "GET" && !o.uid) throw new Error("No eMASS user-uid: link your CAC/PIV (DoD ID) to your account, or set a service account user-uid in Settings.");
  const payload = o.body === undefined ? undefined : Buffer.from(JSON.stringify(o.body));
  const headers: Record<string, string> = { Accept: "application/json", "api-key": process.env.RMF_EMASS_API_KEY! };
  if (o.uid) headers["user-uid"] = o.uid;
  if (payload) { headers["Content-Type"] = "application/json"; headers["Content-Length"] = String(payload.length); }
  const lib = u.protocol === "https:" ? https : http;
  return new Promise<Res>((resolve, reject) => {
    const req = lib.request(u, { method, headers, timeout: 60_000, ...(u.protocol === "https:" ? { ...clientCert(), rejectUnauthorized: cfg.verifyTls } : {}) }, (res) => {
      const parts: Buffer[] = [];
      let size = 0;
      res.on("data", (d: Buffer) => { size += d.length; if (size > 50 * 1024 * 1024) { req.destroy(new Error("eMASS response is too large.")); return; } parts.push(d); });
      res.on("end", () => {
        const text = Buffer.concat(parts).toString("utf8");
        let body: unknown = null;
        try { body = text ? JSON.parse(text) : null; } catch { body = null; }
        resolve({ status: res.statusCode ?? 0, body });
      });
    });
    req.on("timeout", () => req.destroy(new Error("eMASS did not answer within 60 seconds.")));
    req.on("error", (e) => reject(new Error(`Could not reach eMASS at ${u.host}: ${e.message}`)));
    if (payload) req.write(payload);
    req.end();
  });
}

export async function testEmassConnection() {
  const r = await call("GET", "/api");
  responseItems(r.status, r.body);
  const ok = (r.body as { data?: { success?: boolean } })?.data?.success;
  if (!ok) throw new Error("eMASS answered, but did not report success.");
  const s = await call("GET", "/api/systems?policy=rmf&includeDecommissioned=false");
  return { systems: responseItems(s.status, s.body).length };
}

export async function emassSystems() {
  const r = await call("GET", "/api/systems?policy=rmf&includeDecommissioned=false");
  return (responseItems(r.status, r.body) as unknown as { systemId: number; name: string | null; acronym: string | null }[])
    .map((s) => ({ systemId: s.systemId, name: s.name ?? "", acronym: s.acronym ?? "" })).sort((a, b) => a.name.localeCompare(b.name));
}

/* ---------- sync state ---------- */

const tag = (s: System) => (s.acronym || `SYS${s.id}`).replace(/[^A-Za-z0-9_-]+/g, "_");

function localPoams(s: System): LocalPoam[] {
  const sync = new Map(all<{ id: number; emass_poam_id: number | null; emass_display_id: number | null; emass_hash: string | null }>("SELECT id, emass_poam_id, emass_display_id, emass_hash FROM poam_items WHERE system_id = ?", s.id).map((r) => [r.id, r]));
  const msync = new Map(all<{ id: number; emass_milestone_id: number | null; emass_hash: string | null }>("SELECT m.id, m.emass_milestone_id, m.emass_hash FROM poam_milestones m JOIN poam_items p ON p.id = m.poam_id WHERE p.system_id = ?", s.id).map((r) => [r.id, r]));
  return emassPoams(s).map((p) => ({
    ...p, ...sync.get(p.id)!,
    milestones: (p.milestones as (typeof p.milestones[number] & { id: number })[]).map((m) => ({ ...m, emass_milestone_id: msync.get(m.id)?.emass_milestone_id ?? null, emass_hash: msync.get(m.id)?.emass_hash ?? null })),
  }));
}

function linked(systemId: number) {
  const s = getSystem(systemId);
  if (!s) throw new Error("System not found.");
  const eid = get<{ emass_system_id: number | null }>("SELECT emass_system_id FROM systems WHERE id = ?", systemId)?.emass_system_id;
  if (!eid) throw new Error("Link this system to its eMASS system ID first.");
  return { s, eid };
}

async function remotePoams(eid: number): Promise<RemotePoam[]> {
  const r = await call("GET", `/api/systems/${eid}/poams?systemOnly=true`);
  return responseItems(r.status, r.body) as unknown as RemotePoam[];
}

export async function poamPlan(systemId: number) {
  const { s, eid } = linked(systemId);
  const remote = await remotePoams(eid);
  return { plan: planPoams(localPoams(s), remote, { org: getSetting("org_name") ?? "", tag: tag(s), systemId: eid }), remote: remote.length, eid };
}

function log(systemId: number, u: User, kind: string, counts: { sent: number; ok: number; failed: number }, details: unknown) {
  run("INSERT INTO emass_push_log(system_id, user_id, kind, sent, ok, failed, details) VALUES (?,?,?,?,?,?,?)", systemId, u.id, kind, counts.sent, counts.ok, counts.failed, JSON.stringify(details).slice(0, 20000));
}
export const emassLog = (systemId: number) => all<{ id: number; at: string; kind: string; sent: number; ok: number; failed: number; details: string; display_name: string | null }>(
  "SELECT l.*, u.display_name FROM emass_push_log l LEFT JOIN users u ON u.id = l.user_id WHERE l.system_id = ? ORDER BY l.id DESC LIMIT 20", systemId);

/* ---------- POA&M push ---------- */

export async function pushPoams(systemId: number, u: User) {
  const uid = userUidFor(u);
  const { eid, plan } = await poamPlan(systemId);
  const failures: { item: string; error: string }[] = [];
  let created = 0, updated = 0, msSent = 0;
  const fail = (a: PoamAction, e: string) => failures.push({ item: `#${a.item.id}`, error: e.slice(0, 500) });

  // Create new items, milestones inline.
  const creates = plan.filter((a) => a.action === "Create");
  for (const batch of chunk(creates)) {
    let res: ApiItemResult[];
    try { const r = await call("POST", `/api/systems/${eid}/poams`, { body: batch.map((a) => a.body), uid }); res = responseItems(r.status, r.body); }
    catch (e) { for (const a of batch) fail(a, e instanceof Error ? e.message : String(e)); continue; }
    batch.forEach((a, i) => {
      const r = res.find((x) => x.externalUid === a.uid) ?? res[i];
      if (r?.success && r.poamId) { run("UPDATE poam_items SET emass_poam_id = ?, emass_hash = ?, emass_synced_at = datetime('now') WHERE id = ?", r.poamId, a.bodyHash!, a.item.id); created++; }
      else fail(a, errorText(r?.errors) || "eMASS did not confirm the item.");
    });
  }

  // Updates: POA&M fields by PUT; milestones through the milestone endpoints.
  const updates = plan.filter((a) => a.action === "Update");
  const fieldUpdates = updates.filter((a) => a.bodyHash !== a.item.emass_hash);
  for (const batch of chunk(fieldUpdates)) {
    let res: ApiItemResult[];
    try { const r = await call("PUT", `/api/systems/${eid}/poams`, { body: batch.map((a) => a.body), uid }); res = responseItems(r.status, r.body); }
    catch (e) { for (const a of batch) fail(a, e instanceof Error ? e.message : String(e)); continue; }
    batch.forEach((a, i) => {
      const r = res.find((x) => x.poamId === a.remote!.poamId) ?? res[i];
      if (r?.success) { run("UPDATE poam_items SET emass_poam_id = ?, emass_hash = ?, emass_synced_at = datetime('now') WHERE id = ?", a.remote!.poamId, a.bodyHash!, a.item.id); updated++; }
      else fail(a, errorText(r?.errors) || "eMASS did not confirm the update.");
    });
  }
  for (const a of updates) {
    if (a.bodyHash === a.item.emass_hash) run("UPDATE poam_items SET emass_poam_id = ? WHERE id = ?", a.remote!.poamId, a.item.id);
    const pid = a.remote!.poamId;
    try {
      if (a.milestones.create.length) {
        const r = await call("POST", `/api/systems/${eid}/poams/${pid}/milestones`, { body: a.milestones.create.map(milestoneBody), uid });
        responseItems(r.status, r.body).forEach((x, i) => { const m = a.milestones.create[i]; if (x.success && x.milestoneId && m) { run("UPDATE poam_milestones SET emass_milestone_id = ?, emass_hash = ? WHERE id = ?", x.milestoneId, hash(milestoneBody(m)), m.id); msSent++; } else if (m) fail(a, `Milestone "${m.description.slice(0, 40)}": ${errorText(x.errors) || "not confirmed"}`); });
      }
      if (a.milestones.update.length) {
        const r = await call("PUT", `/api/systems/${eid}/poams/${pid}/milestones`, { body: a.milestones.update.map((m) => ({ milestoneId: m.emass_milestone_id, ...milestoneBody(m) })), uid });
        responseItems(r.status, r.body).forEach((x, i) => { const m = a.milestones.update[i]; if (x.success && m) { run("UPDATE poam_milestones SET emass_hash = ? WHERE id = ?", hash(milestoneBody(m)), m.id); msSent++; } else if (m) fail(a, `Milestone "${m.description.slice(0, 40)}": ${errorText(x.errors) || "not confirmed"}`); });
      }
    } catch (e) { fail(a, e instanceof Error ? e.message : String(e)); }
  }

  // Record eMASS's display IDs and the milestone IDs of newly created items.
  if (created) {
    try {
      const remote = await remotePoams(eid);
      for (const a of creates) {
        const r = remote.find((x) => x.externalUid === a.uid);
        if (!r) continue;
        run("UPDATE poam_items SET emass_display_id = ? WHERE id = ?", r.displayPoamId ?? null, a.item.id);
        const mr = await call("GET", `/api/systems/${eid}/poams/${r.poamId}/milestones`);
        const got = responseItems(mr.status, mr.body) as unknown as { milestoneId: number; description: string; scheduledCompletionDate: number }[];
        for (const m of a.item.milestones.filter((x) => x.due_date)) {
          const b = milestoneBody(m), hit = got.find((g) => g.description === b.description && g.scheduledCompletionDate === b.scheduledCompletionDate);
          if (hit) run("UPDATE poam_milestones SET emass_milestone_id = ?, emass_hash = ? WHERE id = ?", hit.milestoneId, hash(b), m.id);
        }
      }
    } catch (e) { failures.push({ item: "(follow-up)", error: `Items were created, but their eMASS IDs could not be read back: ${e instanceof Error ? e.message : e}` }); }
  }
  for (const a of updates) if (a.remote?.displayPoamId) run("UPDATE poam_items SET emass_display_id = ? WHERE id = ?", a.remote.displayPoamId, a.item.id);

  const counts = { sent: creates.length + fieldUpdates.length, ok: created + updated, failed: failures.length };
  log(systemId, u, "POA&M", counts, { created, updated, milestones: msSent, blocked: plan.filter((a) => a.action === "Blocked").map((a) => `#${a.item.id}`), failures, uid });
  audit(u, "Pushed POA&M items to eMASS", { system: systemId, details: { eMASS_system: eid, created, updated, milestones: msSent, failed: failures.length } });
  return { created, updated, milestones: msSent, failures, blocked: plan.filter((a) => a.action === "Blocked").length };
}

/* ---------- test results ---------- */

export const apMap = (systemId: number) => new Map(all<{ cci: string; ap: string }>("SELECT cci, ap FROM emass_ap_map WHERE system_id = ?", systemId).map((r) => [r.cci, r.ap]));
export const apMapCount = (systemId: number) => get<{ n: number; src: string | null }>("SELECT COUNT(*) AS n, group_concat(DISTINCT source) AS src FROM emass_ap_map WHERE system_id = ?", systemId)!;

export function saveApPairs(systemId: number, pairs: [string, string][], source: string) {
  tx(() => { for (const [cci, ap] of pairs) run("INSERT INTO emass_ap_map(system_id, cci, ap, source) VALUES (?,?,?,?) ON CONFLICT(system_id, cci) DO UPDATE SET ap = excluded.ap, source = excluded.source", systemId, cci, ap, source); });
}

/** Learn CCI → assessment procedure pairs from the system's existing eMASS test results. */
export async function fetchApMap(systemId: number) {
  const { eid } = linked(systemId);
  const r = await call("GET", `/api/systems/${eid}/test-results?latestOnly=false`);
  const rows = responseItems(r.status, r.body) as unknown as { cci?: string; assessmentProcedure?: string }[];
  const pairs = rows.filter((x) => x.cci && x.assessmentProcedure).map((x) => [String(x.cci).startsWith("CCI-") ? String(x.cci) : `CCI-${String(x.cci).padStart(6, "0")}`, String(x.assessmentProcedure)] as [string, string]);
  saveApPairs(systemId, pairs, "eMASS test results");
  return new Set(pairs.map((p) => p[0])).size;
}

export function testPlan(systemId: number, assessmentId?: number): TestPlanRow[] {
  const s = getSystem(systemId)!;
  const sent = new Map(all<{ ap: string; hash: string }>("SELECT ap, hash FROM emass_test_sent WHERE system_id = ?", systemId).map((r) => [r.ap, r.hash]));
  return planTests(emassTestResults(s, assessmentId), apMap(systemId), sent);
}

export async function pushTests(systemId: number, u: User, assessmentId?: number) {
  const uid = userUidFor(u);
  const { eid } = linked(systemId);
  // One row per AP: when several CCIs map to the same AP, send it once.
  const seen = new Set<string>();
  const rows = testPlan(systemId, assessmentId).filter((r) => r.action === "Send" && !seen.has(r.ap!) && seen.add(r.ap!));
  const failures: { ap: string; error: string }[] = [];
  let ok = 0;
  for (const batch of chunk(rows)) {
    let res: ApiItemResult[];
    try { const r = await call("POST", `/api/systems/${eid}/test-results`, { body: batch.map((x) => x.body), uid }); res = responseItems(r.status, r.body); }
    catch (e) { for (const x of batch) failures.push({ ap: x.ap!, error: e instanceof Error ? e.message : String(e) }); continue; }
    batch.forEach((x, i) => {
      const r = res[i];
      if (r?.success) { run("INSERT INTO emass_test_sent(system_id, ap, hash) VALUES (?,?,?) ON CONFLICT(system_id, ap) DO UPDATE SET hash = excluded.hash, sent_at = datetime('now')", systemId, x.ap!, x.hash!); ok++; }
      else failures.push({ ap: x.ap!, error: errorText(r?.errors) || "eMASS did not confirm the result." });
    });
  }
  log(systemId, u, "Test results", { sent: rows.length, ok, failed: failures.length }, { assessment: assessmentId ?? "latest", failures, uid });
  audit(u, "Pushed test results to eMASS", { system: systemId, details: { eMASS_system: eid, sent: rows.length, ok, failed: failures.length } });
  return { sent: rows.length, ok, failures };
}

/* ---------- control implementation plan ---------- */

export const slcmFor = (systemId: number) => get<Slcm>(`SELECT ${SLCM_FIELDS.join(", ")} FROM emass_slcm WHERE system_id = ?`, systemId) ?? null;

export function saveSlcm(systemId: number, v: Slcm) {
  run(`INSERT INTO emass_slcm(system_id, ${SLCM_FIELDS.join(", ")}) VALUES (?, ${SLCM_FIELDS.map(() => "?").join(",")})
       ON CONFLICT(system_id) DO UPDATE SET ${SLCM_FIELDS.map((k) => `${k} = excluded.${k}`).join(", ")}`, systemId, ...SLCM_FIELDS.map((k) => v[k]));
}

export function controlPlan(systemId: number): ControlPlanRow[] {
  const rows = all<ControlIn>("SELECT sc.control_id, sc.included, sc.control_type, sc.inherited_from, sc.impl_status, sc.impl_statement, sc.responsible_role, sc.planned_date, sc.tailoring_justification, sc.updated_at FROM system_controls sc JOIN controls c ON c.id = sc.control_id WHERE sc.system_id = ? ORDER BY c.family_id, c.sort_id", systemId);
  const sent = new Map(all<{ control_id: string; hash: string }>("SELECT control_id, hash FROM emass_control_sent WHERE system_id = ?", systemId).map((r) => [r.control_id, r.hash]));
  return planControls(rows, slcmFor(systemId), sent);
}

export async function pushControls(systemId: number, u: User) {
  const uid = userUidFor(u);
  const { eid } = linked(systemId);
  const rows = controlPlan(systemId).filter((r) => r.action === "Send");
  const failures: { item: string; error: string }[] = [];
  let ok = 0;
  for (const batch of chunk(rows)) {
    let res: ApiItemResult[];
    try { const r = await call("PUT", `/api/systems/${eid}/controls`, { body: batch.map((x) => x.body), uid }); res = responseItems(r.status, r.body); }
    catch (e) { for (const x of batch) failures.push({ item: x.acronym, error: e instanceof Error ? e.message : String(e) }); continue; }
    batch.forEach((x, i) => {
      const r = res.find((y) => y.acronym === x.acronym) ?? res[i];
      if (r?.success) { run("INSERT INTO emass_control_sent(system_id, control_id, hash) VALUES (?,?,?) ON CONFLICT(system_id, control_id) DO UPDATE SET hash = excluded.hash, sent_at = datetime('now')", systemId, x.control, x.hash!); ok++; }
      else failures.push({ item: x.acronym, error: errorText(r?.errors) || "eMASS did not confirm the control." });
    });
  }
  log(systemId, u, "Controls", { sent: rows.length, ok, failed: failures.length }, { failures, uid });
  audit(u, "Pushed control implementation plan to eMASS", { system: systemId, details: { eMASS_system: eid, sent: rows.length, ok, failed: failures.length } });
  return { sent: rows.length, ok, failures };
}
