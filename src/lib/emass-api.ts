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
import { profilePlan, controlImportPlan, poamImportPlan, decisionFromEmass, fromUnix, type RemoteSystem, type LocalSystem, type RemoteControl, type LocalControlRow, type RemotePoamFull } from "./emass-import-core";
import { controlAcronym } from "./emass-core";
import { bareId, withRev } from "./rev";
export * from "./emass-api-core";
export * from "./emass-import-core";
import { planBaseline, hwBody, swBody, componentFromRemote, type BaselineComponent, type RemoteAsset } from "./emass-baseline-core";
export * from "./emass-baseline-core";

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
        // Two milestones with the same text and date are two eMASS milestones: each remote one is claimed once.
        const claimed = new Set<number>();
        for (const m of a.item.milestones.filter((x) => x.due_date)) {
          const b = milestoneBody(m), hit = got.find((g) => !claimed.has(g.milestoneId) && g.description === b.description && g.scheduledCompletionDate === b.scheduledCompletionDate);
          if (hit) claimed.add(hit.milestoneId);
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

/* ---------- import from eMASS ---------- */

async function fetchRemote(systemId: number) {
  const { s, eid } = linked(systemId);
  const sysRes = await call("GET", `/api/systems/${eid}`);
  responseItems(sysRes.status, sysRes.body);
  const remoteSys = ((sysRes.body as { data?: RemoteSystem }).data ?? { systemId: eid }) as RemoteSystem;
  const local = all<LocalControlRow & { control_id: string }>("SELECT control_id, impl_status, impl_statement, responsible_role, control_type, inherited_from, planned_date FROM system_controls WHERE system_id = ? AND included = 1", systemId)
    .map((c) => ({ ...c, control_id: bareId(c.control_id) }));
  const controls: RemoteControl[] = [];
  for (const batch of chunk(local.map((c) => controlAcronym(c.control_id)), 50)) {
    const r = await call("GET", `/api/systems/${eid}/controls?acronyms=${encodeURIComponent(batch.join(","))}`);
    controls.push(...(responseItems(r.status, r.body) as unknown as RemoteControl[]));
  }
  const pr = await call("GET", `/api/systems/${eid}/poams?systemOnly=true`);
  const poams = responseItems(pr.status, pr.body) as unknown as RemotePoamFull[];
  return { s, eid, remoteSys, local, controls, poams };
}

export async function importPreview(systemId: number, mode: "fill" | "overwrite") {
  const { s, eid, remoteSys, local, controls, poams } = await fetchRemote(systemId);
  const localPoamIds = all<{ id: number; emass_poam_id: number | null }>("SELECT id, emass_poam_id FROM poam_items WHERE system_id = ?", systemId);
  return {
    eid, remoteName: remoteSys.name ?? "",
    profile: profilePlan(s as unknown as LocalSystem, remoteSys),
    controls: controlImportPlan(local, controls, mode),
    poams: poamImportPlan(localPoamIds, poams, tag(s)),
  };
}

export async function importProfile(systemId: number, u: User, fields: string[]) {
  const { s, eid, remoteSys } = await fetchRemote(systemId);
  const plan = profilePlan(s as unknown as LocalSystem, remoteSys).filter((c) => fields.includes(c.field));
  if (!plan.length) throw new Error("Nothing selected to import.");
  tx(() => {
    for (const c of plan) {
      if (c.field === "acronym") run("UPDATE systems SET acronym = ? WHERE id = ? AND (acronym IS NULL OR acronym = '')", c.remote, systemId);
      if (c.field === "description") run("UPDATE systems SET description = ? WHERE id = ? AND description = ''", c.remote, systemId);
      if (c.field === "cia") {
        const [cf, it, av] = c.remote.split(" / ");
        run("UPDATE systems SET conf = ?, integ = ?, avail = ?, categorization_justification = CASE WHEN categorization_justification = '' THEN ? ELSE categorization_justification END WHERE id = ? AND conf IS NULL AND integ IS NULL AND avail IS NULL",
          cf, it, av, `Imported from eMASS system ${eid} on ${new Date().toISOString().slice(0, 10)}.`, systemId);
      }
      if (c.field === "ato") {
        const d = decisionFromEmass(String(remoteSys.authorizationStatus ?? ""))!;
        const date = fromUnix(remoteSys.authorizationDate)!, term = fromUnix(remoteSys.authorizationTerminationDate);
        run("INSERT INTO authorizations(system_id, decision, risk_level, decision_date, termination_date, conditions, rationale, decided_by) VALUES (?,?,?,?,?,?,?,?)",
          systemId, d, "Imported", date, d === "DATO" ? null : term, "", `Imported from eMASS system ${eid}: "${remoteSys.authorizationStatus}". The decision was made in eMASS; see the authorization package there.`, u.id);
        run("UPDATE systems SET ato_status = ?, ato_date = ?, ato_expiration = ? WHERE id = ?", d === "DATO" ? "Denied" : d, date, d === "DATO" ? null : term, systemId);
      }
    }
  });
  log(systemId, u, "Import profile", { sent: plan.length, ok: plan.length, failed: 0 }, { fields: plan.map((c) => `${c.label}: ${c.remote}`) });
  audit(u, "Imported system profile from eMASS", { system: systemId, details: { eMASS_system: eid, fields: plan.map((c) => c.field) } });
  return plan.length;
}

const CTL_COLS: Record<string, string> = { impl_status: "impl_status", impl_statement: "impl_statement", responsible_role: "responsible_role", control_type: "control_type", planned_date: "planned_date" };

export async function importControls(systemId: number, u: User, mode: "fill" | "overwrite") {
  const { s, eid, local, controls } = await fetchRemote(systemId);
  const plan = controlImportPlan(local, controls, mode).filter((c) => c.action === "Update");
  if (!plan.length) throw new Error("No control details to import.");
  tx(() => {
    for (const c of plan) {
      const keys = Object.keys(c.changes);
      run(`UPDATE system_controls SET ${keys.map((k) => `${CTL_COLS[k]} = ?`).join(", ")}, updated_at = datetime('now') WHERE system_id = ? AND control_id = ?`,
        ...keys.map((k) => { const v = c.changes[k as keyof typeof c.changes]![1]; return k === "planned_date" && !v ? null : v; }), systemId, withRev(s.control_rev, c.control));
    }
  });
  log(systemId, u, "Import controls", { sent: plan.length, ok: plan.length, failed: 0 }, { mode, controls: plan.map((c) => c.acronym).slice(0, 500) });
  audit(u, "Imported control details from eMASS", { system: systemId, details: { eMASS_system: eid, mode, controls: plan.length } });
  return plan.length;
}

export async function importPoams(systemId: number, u: User) {
  const { s, eid, poams } = await fetchRemote(systemId);
  const localIds = all<{ id: number; emass_poam_id: number | null }>("SELECT id, emass_poam_id FROM poam_items WHERE system_id = ?", systemId);
  const plan = poamImportPlan(localIds, poams, tag(s)).filter((p) => p.action !== "Linked");
  if (!plan.length) throw new Error("Every eMASS POA&M item is already tracked here.");
  const milestones = new Map<number, { milestoneId: number; description: string; scheduledCompletionDate: number }[]>();
  for (const p of plan.filter((x) => x.action === "Import")) {
    const r = await call("GET", `/api/systems/${eid}/poams/${p.remote.poamId}/milestones`);
    milestones.set(p.remote.poamId, responseItems(r.status, r.body) as unknown as { milestoneId: number; description: string; scheduledCompletionDate: number }[]);
  }
  const created: number[] = [];
  let linkedCount = 0;
  tx(() => {
    for (const p of plan) {
      if (p.action === "Link") { run("UPDATE poam_items SET emass_poam_id = ?, emass_display_id = ? WHERE id = ? AND system_id = ?", p.remote.poamId, p.remote.displayPoamId ?? null, p.localId!, systemId); linkedCount++; continue; }
      const d = p.draft!;
      const id = Number(run(`INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, likelihood, impact, status, poc, resources, scheduled_completion, remediation_plan, risk_acceptance, completed_at, emass_poam_id, emass_display_id, emass_synced_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, datetime('now'))`,
        systemId, d.control ? withRev(s.control_rev, d.control) : null, d.weakness, d.description, d.source, d.severity, d.likelihood, d.impact, d.status, d.poc, d.resources, d.scheduled_completion, d.remediation_plan, d.risk_acceptance, d.completed_at, p.remote.poamId, p.remote.displayPoamId ?? null).lastInsertRowid);
      for (const m of milestones.get(p.remote.poamId) ?? []) {
        const due = fromUnix(m.scheduledCompletionDate);
        run("INSERT INTO poam_milestones(poam_id, description, due_date, emass_milestone_id, emass_hash) VALUES (?,?,?,?,?)", id, m.description, due, m.milestoneId, due ? hash(milestoneBody({ description: m.description, due_date: due, status: "Pending", completed_at: null })) : null);
      }
      created.push(id);
    }
  });
  // Imported items match eMASS, so record their hashes: the next push shows them Unchanged rather than resending.
  if (created.length) {
    const planNow = planPoams(localPoams(s), poams as RemotePoam[], { org: getSetting("org_name") ?? "", tag: tag(s), systemId: eid });
    for (const a of planNow) if (created.includes(a.item.id) && a.bodyHash) run("UPDATE poam_items SET emass_hash = ? WHERE id = ?", a.bodyHash, a.item.id);
  }
  log(systemId, u, "Import POA&M", { sent: plan.length, ok: created.length + linkedCount, failed: 0 }, { imported: created, linked: linkedCount });
  audit(u, "Imported POA&M items from eMASS", { system: systemId, details: { eMASS_system: eid, imported: created.length, linked: linkedCount } });
  return { imported: created.length, linked: linkedCount };
}

/* ---------- hardware and software baselines ---------- */

async function remoteAssets(eid: number, which: "hw" | "sw") {
  const out: RemoteAsset[] = [];
  for (let page = 0; page < 50; page++) {
    const r = await call("GET", `/api/systems/${eid}/${which}-baseline?pageIndex=${page}&pageSize=20000`);
    const items = responseItems(r.status, r.body) as unknown as RemoteAsset[];
    out.push(...items);
    const pg = (r.body as { pagination?: { totalPages?: number } })?.pagination;
    if (!pg || !pg.totalPages || page + 1 >= pg.totalPages || !items.length) break;
  }
  return out;
}

const baselineComponents = (systemId: number) => all<BaselineComponent>("SELECT * FROM components WHERE system_id = ? AND kind IN ('Hardware','Software') ORDER BY kind, name", systemId);

export async function baselinePlan(systemId: number) {
  const { eid } = linked(systemId);
  const [hw, sw] = [await remoteAssets(eid, "hw"), await remoteAssets(eid, "sw")];
  return { ...planBaseline(baselineComponents(systemId), hw, sw), eid, remoteCount: hw.length + sw.length };
}

export async function pushBaseline(systemId: number, u: User) {
  const uid = userUidFor(u);
  const { eid, actions } = await baselinePlan(systemId);
  const failures: { item: string; error: string }[] = [];
  let created = 0, updated = 0;
  const idKey = (k: "Hardware" | "Software") => (k === "Hardware" ? "hardwareId" : "softwareId");
  for (const kind of ["Hardware", "Software"] as const) {
    const path = `/api/systems/${eid}/${kind === "Hardware" ? "hw" : "sw"}-baseline`;
    for (const [method, list] of [["POST", actions.filter((a) => a.kind === kind && a.action === "Create")], ["PUT", actions.filter((a) => a.kind === kind && a.action === "Update")]] as const) {
      for (const batch of chunk(list)) {
        let res: (ApiItemResult & { hardwareId?: string; softwareId?: string })[];
        try { const r = await call(method, path, { body: batch.map((a) => a.body), uid }); res = responseItems(r.status, r.body); }
        catch (e) { for (const a of batch) failures.push({ item: a.item.name, error: e instanceof Error ? e.message : String(e) }); continue; }
        batch.forEach((a, i) => {
          const r = res[i];
          const gid = (r?.[idKey(kind)] as string | undefined) || a.remoteId || null;
          if (r?.success) { run("UPDATE components SET emass_asset_id = COALESCE(?, emass_asset_id), emass_hash = ? WHERE id = ?", gid, a.hash!, a.item.id); if (method === "POST") created++; else updated++; }
          else failures.push({ item: a.item.name, error: errorText(r?.errors) || "eMASS did not confirm the asset." });
        });
      }
    }
  }
  // eMASS returns results without echoing the asset, so confirm new assets' GUIDs by reading the baseline back.
  if (created) {
    try {
      const { actions: again } = await baselinePlan(systemId);
      for (const a of again) if (a.remoteId) run("UPDATE components SET emass_asset_id = ? WHERE id = ? AND (emass_asset_id IS NULL OR emass_asset_id <> ?)", a.remoteId, a.item.id, a.remoteId);
    } catch { /* the IDs are filled on the next comparison */ }
  }
  log(systemId, u, "Baseline", { sent: actions.filter((a) => a.action === "Create" || a.action === "Update").length, ok: created + updated, failed: failures.length }, { created, updated, failures, uid });
  audit(u, "Pushed hardware and software baseline to eMASS", { system: systemId, details: { eMASS_system: eid, created, updated, failed: failures.length } });
  return { created, updated, failures };
}

/** Add eMASS assets that are not in the inventory, linked to their eMASS GUIDs. */
export async function importBaseline(systemId: number, u: User) {
  const { eid, remoteOnly } = await baselinePlan(systemId);
  if (!remoteOnly.length) throw new Error("Every eMASS baseline asset is already in the inventory.");
  const cols = ["kind", "name", "vendor", "version", "location", "ip_or_fqdn", "notes", "component_type", "model", "serial", "os", "approval_status", "approval_date", "eol_date", "extended_eol_date", "eol_source", "support_note", "software_type", "license", "public_facing", "virtual_asset", "critical_asset", "source"] as const;
  let added = 0;
  tx(() => {
    for (const { kind, remote } of remoteOnly) {
      const c = componentFromRemote(kind, remote);
      if (!c.name) continue;
      const gid = String((kind === "Hardware" ? remote.hardwareId : remote.softwareId) ?? "") || null;
      const asComp = { ...c, id: 0, emass_asset_id: gid, emass_hash: null } as unknown as BaselineComponent;
      run(`INSERT INTO components(system_id, ${cols.join(", ")}, emass_asset_id, emass_hash, updated_at) VALUES (?, ${cols.map(() => "?").join(",")}, ?, ?, datetime('now'))`,
        systemId, ...cols.map((k) => (c as Record<string, string | number | null>)[k]), gid, hash(kind === "Hardware" ? hwBody(asComp) : swBody(asComp)));
      added++;
    }
  });
  log(systemId, u, "Import baseline", { sent: remoteOnly.length, ok: added, failed: 0 }, { added });
  audit(u, "Imported hardware and software baseline from eMASS", { system: systemId, entity: "component", details: { eMASS_system: eid, added } });
  return added;
}
