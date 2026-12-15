import "server-only";
import { remediationTimelines } from "./remediation";
import crypto from "node:crypto";
import { all, get, run, tx, getSetting } from "./db";
import { likePattern } from "./search-core";
import { audit, assertRole, visibleSystemIds, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { assertMarking } from "./handling";
import { exposureOf } from "./inventory-coverage-core";
import { overallImpact, getSystem } from "./systems";
import { kevMap } from "./kev";
import { notifyUsers } from "./notify";
import { systemIdsUnder } from "./orgs";
import { parseFindingFilter, type FindingFilter } from "./integ-core";

// The KEV catalog is read once a minute at most, not once per finding (an import can recompute thousands).
let kevCache: { at: number; map: ReturnType<typeof kevMap> } | null = null;
const kevNow = () => { if (!kevCache || Date.now() - kevCache.at > 60_000) kevCache = { at: Date.now(), map: kevMap() }; return kevCache.map; };
import { identsOf, matchAsset, obsKey, findingKey, rekeyAsset, movedKey, familyOf, obsState, nextStatus, riskScore, maxSeverity, sevRank, type Batch, type Obs, type Severity, type FindingStatus, type RecordType } from "./integ-core";

/**
 * A finding nobody has acted on: still open, with no owner, exception, note, POA&M item or incident. Only such a finding
 * may be dropped when its evidence moves elsewhere; anything else is kept, so a POA&M item or incident keeps its source.
 */
const UNTOUCHED = "status IN ('Open', 'Fixed - pending verification') AND owner_id IS NULL AND exception_note IS NULL AND status_note IS NULL AND poam_id IS NULL AND incident_id IS NULL";
export * from "./integ-core";

/* ---------- connectors and runs ---------- */

export type Connector = {
  id: number; product: string; impl: string; name: string; config: string; enabled: number; schedule_minutes: number | null; system_id: number | null;
  environment: string; marking: string; created_at: string; last_attempt_at: string | null; last_success_at: string | null; last_error: string | null; cursor: string | null;
};
export type RunRow = { id: number; connector_id: number; kind: string; started_at: string; finished_at: string | null; status: string; label: string; file_name: string | null; file_sha256: string | null; format: string | null; counts: string; messages: string; who: string | null };

export const connectors = () => all<Connector>("SELECT * FROM integ_connectors ORDER BY name");

/** Who may import files into a connector: administrators, or an editor or SCA on the connector's system. */
export function assertCanImport(u: User, c: Connector) {
  if (u.is_admin) return;
  if (!c.system_id) throw new Error("Only an administrator can import into a connector that is not tied to a system.");
  assertRole(u, c.system_id, [...EDITOR_ROLES, "SCA"], "import into this connector");
}

/** Connectors a user can see: all for administrators, otherwise those tied to systems where they hold a role. */
export function visibleConnectors(u: User) {
  const vis = visibleSystemIds(u);
  return connectors().filter((c) => u.is_admin || (c.system_id && vis !== "all" && vis.includes(c.system_id)));
}
export const connector = (id: number) => get<Connector>("SELECT * FROM integ_connectors WHERE id = ?", id) ?? null;
export const runsFor = (id: number, limit = 25) => all<RunRow>("SELECT r.*, u.display_name AS who FROM integ_runs r LEFT JOIN users u ON u.id = r.triggered_by WHERE r.connector_id = ? ORDER BY r.id DESC LIMIT ?", id, limit);
export const configOf = (c: Connector) => { try { return JSON.parse(c.config) as Record<string, string>; } catch { return {}; } };

export function startRun(c: Connector, kind: "import" | "sync" | "test" | "preview", u: User | null, file?: { name: string; sha256: string }, format?: string) {
  run("UPDATE integ_connectors SET last_attempt_at = datetime('now') WHERE id = ?", c.id);
  return Number(run("INSERT INTO integ_runs(connector_id, kind, status, label, file_name, file_sha256, triggered_by, format) VALUES (?,?,?,?,?,?,?,?)", c.id, kind, "running", "", file?.name ?? null, file?.sha256 ?? null, u?.id ?? null, format?.slice(0, 300) ?? null).lastInsertRowid);
}

/** Close a run. A partial run keeps what it stored and says what failed; secrets never reach these messages. */
export function finishRun(c: Connector, runId: number, status: "ok" | "partial" | "failed", counts: Record<string, number>, messages: string[], label = "") {
  run("UPDATE integ_runs SET finished_at = datetime('now'), status = ?, counts = ?, messages = ?, label = ? WHERE id = ?", status, JSON.stringify(counts), JSON.stringify(messages.slice(0, 50)), label.slice(0, 200), runId);
  if (status === "failed") run("UPDATE integ_connectors SET last_error = ? WHERE id = ?", messages[0]?.slice(0, 500) ?? "Failed.", c.id);
  else run("UPDATE integ_connectors SET last_success_at = datetime('now'), last_error = ? WHERE id = ?", status === "partial" ? messages[0]?.slice(0, 500) ?? null : null, c.id);
}

export const alreadyImported = (connectorId: number, sha256: string) => !!get("SELECT 1 AS x FROM integ_runs WHERE connector_id = ? AND file_sha256 = ? AND status IN ('ok','partial')", connectorId, sha256);
export const sha = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex");

/* ---------- ingest ---------- */

type Counts = Record<"assets_new" | "assets_matched" | "obs_new" | "obs_updated" | "findings_new" | "not_detected" | "review", number> & { refiled?: number; checks_passed?: number };
const now = () => new Date().toISOString().slice(0, 19).replace("T", " ");
const j = (v: unknown) => JSON.stringify(v);
const scopeOf = (o: Obs) => (o.type === "vulnerability" ? "vuln" : o.type === "configuration" ? `config:${String(o.raw.stigId ?? o.raw.benchmark ?? "")}` : o.type);

/**
 * Store a normalized batch from one connector: resolve assets within the connector's environment, keep every source
 * observation (related sources share one), group observations into findings, mark observations that this batch
 * re-checked and did not report as "not detected", and recompute the affected findings. Nothing is closed.
 */
export function ingest(c: Connector, runId: number, product: string, b: Batch): Counts {
  // Nothing is stored under a marking this instance may not hold (the callers screen content before this point).
  assertMarking(c.marking, `Connector "${c.name}"`);
  const counts: Counts = { assets_new: 0, assets_matched: 0, obs_new: 0, obs_updated: 0, findings_new: 0, not_detected: 0, review: 0 };
  const env = c.environment || "default", ts = now(), fam = familyOf(product);
  const touched = new Set<number>(), findings = new Set<number>(), created = new Set<number>();
  tx(() => {
    // Assets.
    const refs = new Map<string, number>();
    const lookup = (i: { kind: string; value: string }) => all<{ id: number; hostname: string | null; fqdn: string | null }>(
      "SELECT DISTINCT a.id, a.hostname, a.fqdn FROM integ_asset_ids x JOIN integ_assets a ON a.id = x.asset_id WHERE x.kind = ? AND x.value = ? AND x.environment = ? AND a.merged_into IS NULL ORDER BY x.last_seen DESC, a.id", i.kind, i.value, env)
      .map((a) => ({ id: a.id, names: [a.fqdn, a.hostname].filter((n): n is string => !!n) }));
    for (const a of b.assets) {
      const ids = identsOf(a, product);
      const m = matchAsset(ids, lookup);
      let id = m.assetId;
      const name = a.fqdn ?? a.hostname ?? a.netbios ?? a.ip ?? a.appId ?? a.ref;
      if (!id) {
        id = Number(run(`INSERT INTO integ_assets(system_id, environment, kind, name, hostname, fqdn, ip, mac, os, app_id, ports, first_seen, last_seen, review, match_note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          c.system_id, env, a.kind, name, a.hostname, a.fqdn, a.ip, a.mac, a.os, a.appId, a.ports ? j(a.ports) : null, ts, ts, m.review ? 1 : 0, m.review ? m.reason : null).lastInsertRowid);
        counts.assets_new++;
      } else {
        run(`UPDATE integ_assets SET hostname = COALESCE(hostname, ?), fqdn = COALESCE(fqdn, ?), ip = COALESCE(?, ip), mac = COALESCE(mac, ?), os = COALESCE(?, os), app_id = COALESCE(app_id, ?),
             ports = COALESCE(?, ports), system_id = COALESCE(system_id, ?), last_seen = ?, review = CASE WHEN ? THEN 1 ELSE review END, match_note = CASE WHEN ? THEN ? ELSE match_note END WHERE id = ?`,
          a.hostname, a.fqdn, a.ip, a.mac, a.os, a.appId, a.ports ? j(a.ports) : null, c.system_id, ts, m.review ? 1 : 0, m.review ? 1 : 0, m.reason, id);
        counts.assets_matched++;
      }
      if (m.review) counts.review++;
      for (const i of ids) run("INSERT INTO integ_asset_ids(asset_id, kind, value, environment, first_seen, last_seen) VALUES (?,?,?,?,?,?) ON CONFLICT(kind, value, environment, asset_id) DO UPDATE SET last_seen = excluded.last_seen", id, i.kind, i.value, env, ts, ts);
      // Which connectors have reported this asset (some, like Nmap, report hosts without findings).
      run("UPDATE integ_assets SET seen_by = CASE WHEN instr(',' || COALESCE(seen_by, '') || ',', ',' || ? || ',') > 0 THEN seen_by ELSE COALESCE(seen_by || ',', '') || ? END WHERE id = ?", String(c.id), String(c.id), id);
      refs.set(a.ref, id);
    }
    // Identities.
    const idRefs = new Map<string, number>();
    for (const i of b.identities) {
      run("INSERT INTO integ_identities(account, domain, upn, environment, first_seen, last_seen) VALUES (?,?,?,?,?,?) ON CONFLICT(account, domain, environment) DO UPDATE SET last_seen = excluded.last_seen, upn = COALESCE(excluded.upn, upn)", i.account.toLowerCase(), (i.domain ?? "").toLowerCase(), i.upn, env, ts, ts);
      idRefs.set(i.ref, get<{ id: number }>("SELECT id FROM integ_identities WHERE account = ? AND domain = ? AND environment = ?", i.account.toLowerCase(), (i.domain ?? "").toLowerCase(), env)!.id);
    }
    // Observations and findings.
    for (const o of b.obs) {
      const assetId = o.assetRef ? refs.get(o.assetRef) ?? null : null;
      const okey = obsKey(product, assetId, o), state = obsState(o);
      const prev = get<{ id: number; finding_id: number; sources: string }>("SELECT id, finding_id, sources FROM integ_obs WHERE okey = ?", okey);
      let fid = prev?.finding_id;
      const k = findingKey(o, assetId, product, (cve) => get<{ fkey: string }>("SELECT fkey FROM integ_findings WHERE type = 'vulnerability' AND asset_id IS ? AND cves LIKE ?", assetId, `%"${cve}"%`)?.fkey ?? null);
      if (prev) {
        // The source's record changed so that it belongs elsewhere (e.g. a plugin update added or dropped a CVE): re-file it.
        const cur = get<{ fkey: string; cves: string; type: string }>("SELECT fkey, cves, type FROM integ_findings WHERE id = ?", prev.finding_id);
        const stillFits = !!cur && cur.type === o.type && (cur.fkey === k.key || o.cves.some((c) => (JSON.parse(cur.cves) as string[]).includes(c)));
        if (!stillFits) { findings.add(prev.finding_id); fid = undefined; counts.refiled = (counts.refiled ?? 0) + 1; }
      }
      if (!fid) {
        const f = get<{ id: number }>("SELECT id FROM integ_findings WHERE fkey = ?", k.key);
        if (f) fid = f.id;
        else {
          const sys = assetId ? get<{ system_id: number | null }>("SELECT system_id FROM integ_assets WHERE id = ?", assetId)?.system_id ?? c.system_id : c.system_id;
          fid = Number(run("INSERT INTO integ_findings(type, fkey, title, asset_id, identity_id, system_id, severity, status, first_seen, last_seen, corr_why, marking) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            o.type, k.key, o.title.slice(0, 300), assetId, o.identityRef ? idRefs.get(o.identityRef) ?? null : null, sys, o.severity, "Open", o.firstSeen ?? o.detectedAt ?? o.observedAt ?? ts, o.lastSeen ?? o.observedAt ?? ts, k.why, c.marking).lastInsertRowid);
          counts.findings_new++;
          created.add(fid);
        }
      }
      const vals = [o.type, o.title.slice(0, 300), o.description.slice(0, 8000), o.severityOrig, o.severity, o.cvss, o.cvssVersion, j(o.cves), j(o.cwes), o.stigRule, o.stigVulnId, j(o.ccis), o.pluginId, o.port, o.protocol,
        o.exploit == null ? null : o.exploit ? 1 : 0, o.detectedAt, o.observedAt, o.firstSeen, o.lastSeen, o.statusOrig, state, o.remediation?.slice(0, 4000) ?? null, o.provenance, o.confidence, o.reviewNeeded ? 1 : 0, o.sourceRef, j(o.raw).slice(0, 20000), j(o.controls)];
      if (prev) {
        const sources = [...new Set([...(JSON.parse(prev.sources) as string[]), product])];
        run(`UPDATE integ_obs SET type = ?, title = ?, description = ?, severity_orig = ?, severity = ?, cvss = ?, cvss_version = ?, cves = ?, cwes = ?, stig_rule = ?, stig_vuln_id = ?, ccis = ?, plugin_id = ?, port = ?, protocol = ?,
             exploit = ?, detected_at = COALESCE(detected_at, ?), observed_at = ?, first_seen = COALESCE(first_seen, ?), last_seen = COALESCE(?, last_seen), status_orig = ?, state = ?, remediation = ?, provenance = ?, confidence = ?, review = ?, source_ref = ?, raw = ?, controls = ?,
             sources = ?, connector_id = ?, run_id = ?, ingested_at = ?, finding_id = ? WHERE id = ?`, ...vals, j(sources), c.id, runId, ts, fid, prev.id);
        touched.add(prev.id); counts.obs_updated++;
      } else {
        const id = Number(run(`INSERT INTO integ_obs(type, title, description, severity_orig, severity, cvss, cvss_version, cves, cwes, stig_rule, stig_vuln_id, ccis, plugin_id, port, protocol, exploit, detected_at, observed_at, first_seen, last_seen,
             status_orig, state, remediation, provenance, confidence, review, source_ref, raw, controls, okey, finding_id, connector_id, run_id, product, family, sources, source_id, asset_id, scope, marking, ingested_at) VALUES (${Array(41).fill("?").join(",")})`,
          ...vals, okey, fid, c.id, runId, product, fam, j([product]), o.sourceId.slice(0, 500), assetId, scopeOf(o), c.marking, ts).lastInsertRowid);
        touched.add(id); counts.obs_new++;
      }
      findings.add(fid);
    }
    // Re-checked but not reported: "not detected" (pending verification), never closed.
    for (const cov of b.coverage) {
      const ids = cov.assetRefs.map((r) => refs.get(r)).filter((x): x is number => !!x);
      for (const aid of ids) {
        const scopeSql = cov.scope === "vuln" ? "scope = 'vuln'" : "scope = ?";
        const args: (string | number)[] = cov.scope === "vuln" ? [] : [cov.scope.replace(/^config:/, "config:")];
        const stale = all<{ id: number; finding_id: number }>(`SELECT id, finding_id FROM integ_obs WHERE family = ? AND asset_id = ? AND state = 'open' AND ${scopeSql}`, fam, aid, ...args).filter((x) => !touched.has(x.id));
        for (const s of stale) { run("UPDATE integ_obs SET state = 'not detected', observed_at = ? WHERE id = ?", ts, s.id); findings.add(s.finding_id); counts.not_detected++; }
      }
    }
    for (const fid of findings) {
      // A finding emptied by re-filing has no evidence of its own; drop it unless someone has acted on it (kept for their record).
      if (!get("SELECT 1 FROM integ_obs WHERE finding_id = ?", fid) && get(`SELECT 1 FROM integ_findings WHERE id = ? AND ${UNTOUCHED}`, fid)) {
        run("DELETE FROM integ_findings WHERE id = ?", fid); continue;
      }
      recompute(fid);
    }
    // A configuration check that passed is recorded, but it is not a new finding.
    for (const fid of created) if (get("SELECT 1 FROM integ_findings WHERE id = ? AND status = 'Not a finding'", fid)) { counts.findings_new--; counts.checks_passed = (counts.checks_passed ?? 0) + 1; }
  });
  pruneRaw();
  return counts;
}

/** The finding's asset matched to its system's inventory (public-facing and critical flags), or unknown. */
function exposureFor(assetId: number | null, systemId: number | null) {
  if (!assetId || !systemId) return { publicFacing: null, critical: null };
  const a = get<{ name: string; hostname: string | null; fqdn: string | null; ip: string | null }>("SELECT name, hostname, fqdn, ip FROM integ_assets WHERE id = ?", assetId);
  if (!a) return { publicFacing: null, critical: null };
  const comps = all<{ id: number; name: string; ip_or_fqdn: string; kind: string; public_facing: number; critical_asset: number }>(
    "SELECT id, name, ip_or_fqdn, kind, public_facing, critical_asset FROM components WHERE system_id = ? AND kind IN ('Hardware','Service')", systemId);
  return exposureOf(a, comps);
}

/**
 * Once a day: exceptions past their expiry lapse (the finding returns to Open, or to pending verification if no source
 * reports it), and overdue findings are re-scored, since days past due count toward risk. Claimed per day in the
 * database so only one server runs it; `force` runs it now (an administrator's button). Returns null when already run.
 */
export function dailyMaintenance(u: User | null, force = false) {
  const today = new Date().toISOString().slice(0, 10);
  if (!force) {
    run("INSERT INTO settings(key, value) VALUES ('integ_daily_last', '') ON CONFLICT DO NOTHING");
    if (!run("UPDATE settings SET value = ? WHERE key = 'integ_daily_last' AND value <> ?", today, today).changes) return null;
  }
  const expired = all<{ id: number; system_id: number | null; title: string; owner_id: number | null; exception_until: string }>(
    "SELECT id, system_id, title, owner_id, exception_until FROM integ_findings WHERE status = 'Exception' AND exception_until < ?", today);
  const overdue = all<{ id: number }>("SELECT id FROM integ_findings WHERE status = 'Open' AND due_date < ?", today);
  tx(() => { for (const f of [...expired, ...overdue]) recompute(f.id); });
  const bySystem = new Map<number | null, typeof expired>();
  for (const f of expired) {
    const now = get<{ status: string }>("SELECT status FROM integ_findings WHERE id = ?", f.id)?.status ?? "Open";
    audit(u, "Integration finding exception expired", { system: f.system_id ?? undefined, entity: "integ_finding", id: f.id, details: { title: f.title.slice(0, 120), expired: f.exception_until, status: now } });
    bySystem.set(f.system_id, [...(bySystem.get(f.system_id) ?? []), f]);
  }
  for (const [sid, fs] of bySystem) {
    const staff = sid ? all<{ user_id: number }>("SELECT DISTINCT user_id FROM effective_roles WHERE system_id = ? AND role IN ('ISSM','ISSO')", sid).map((r) => r.user_id) : all<{ id: number }>("SELECT id FROM users WHERE is_admin = 1 AND active = 1").map((r) => r.id);
    const owners = fs.map((f) => f.owner_id).filter((x): x is number => !!x);
    const sys = sid ? get<{ name: string }>("SELECT name FROM systems WHERE id = ?", sid)?.name : null;
    notifyUsers([...staff, ...owners], `${fs.length} finding exception${fs.length === 1 ? "" : "s"} expired${sys ? ` on ${sys}` : ""}`,
      [`These exceptions reached their expiry date, so the findings are open again (or wait for verification if no source reports them):`,
        ...fs.slice(0, 25).map((f) => `- #${f.id} ${f.title.slice(0, 120)} (expired ${f.exception_until})`), fs.length > 25 ? `...and ${fs.length - 25} more.` : "",
        "Remediate them, or record a new exception with a fresh justification and expiry."].filter(Boolean).join("\n"),
      sid ? `/integrations/findings?system=${sid}` : "/integrations/findings");
  }
  const keep = historyDays();
  const pruned = keep ? pruneHistory(u, keep, true) : null;
  return { lapsed: expired.length, refreshed: overdue.length, pruned };
}

/** Recompute every finding on a system, e.g. after inventory flags change what its risk scores rest on. */
export function recomputeSystem(systemId: number) {
  tx(() => { for (const f of all<{ id: number }>("SELECT id FROM integ_findings WHERE system_id = ?", systemId)) recompute(f.id); });
}

/** The KEV catalog in use, as recorded on findings it enriches: its version and release date. */
const kevCatalogLabel = () => { const v = getSetting("kev_version") || "version not recorded", d = getSetting("kev_released"); return `CISA KEV ${v}${d ? `, released ${d.slice(0, 10)}` : ""}`; };

/** Recompute a finding from its observations: severity, CVEs, KEV, status, due date and risk (with reasons). */
export function recompute(fid: number) {
  const f = get<{ id: number; type: RecordType; status: FindingStatus; asset_id: number | null; system_id: number | null; due_date: string | null; exception_until: string | null; first_seen: string; ever_open: number }>("SELECT * FROM integ_findings WHERE id = ?", fid);
  if (!f) return;
  const obs = all<{ severity: Severity | null; cves: string; cwes: string; exploit: number | null; state: string; first_seen: string | null; last_seen: string | null; observed_at: string | null; title: string; review: number; stig_rule: string | null }>("SELECT * FROM integ_obs WHERE finding_id = ?", fid);
  const sev = maxSeverity(obs.map((o) => o.severity));
  const cves = [...new Set(obs.flatMap((o) => JSON.parse(o.cves) as string[]))].sort();
  const cwes = [...new Set(obs.flatMap((o) => JSON.parse(o.cwes) as string[]))].sort();
  const kev = kevNow();
  const kevHit = cves.map((c) => kev.get(c)).filter(Boolean).sort((a, b) => a!.due.localeCompare(b!.due))[0] ?? null;
  const exploit = obs.some((o) => o.exploit === 1) ? true : obs.every((o) => o.exploit === 0) && obs.length ? false : null;
  const today = new Date().toISOString().slice(0, 10);
  const exceptionActive = !!f.exception_until && f.exception_until >= today;
  // A configuration check that has only ever passed (or been not applicable) is not a finding, not something fixed.
  const everOpen = !!f.ever_open || obs.some((o) => o.state === "open");
  if (everOpen && !f.ever_open) run("UPDATE integ_findings SET ever_open = 1 WHERE id = ?", fid);
  const status = nextStatus(f.status, obs.map((o) => o.state as never), exceptionActive, f.type === "configuration" && !everOpen);
  let due = f.due_date;
  if (!due && (f.type === "vulnerability" || f.type === "configuration") && sev) {
    // The organization's remediation timeline for the severity (Settings), or the KEV due date when sooner.
    const window = new Date(Date.parse(f.first_seen.replace(" ", "T") + (f.first_seen.includes("Z") ? "" : "Z")) + remediationTimelines().findings[sev] * 86400000).toISOString().slice(0, 10);
    due = kevHit && kevHit.due < window ? kevHit.due : window;
  }
  const sys = f.system_id ? getSystem(f.system_id) : null;
  const overdue = due && status === "Open" && due < today ? Math.round((Date.parse(today) - Date.parse(due)) / 86400000) : null;
  const ex = exposureFor(f.asset_id, f.system_id);
  const r = riskScore({ severity: sev, kev: !!kevHit, exploit, systemImpact: sys ? overallImpact(sys) : null, internetFacing: ex.publicFacing, criticalAsset: ex.critical, overdueDays: overdue, type: f.type });
  const top = [...obs].sort((a, b) => sevRank(b.severity) - sevRank(a.severity))[0];
  const lastSeen = obs.map((o) => o.last_seen ?? o.observed_at).filter(Boolean).sort().pop() ?? null;
  run(`UPDATE integ_findings SET severity = ?, cves = ?, cwes = ?, kev = ?, exploit = ?, status = ?, due_date = ?, risk = ?, risk_why = ?, title = COALESCE(?, title), last_seen = COALESCE(?, last_seen),
       stig_rule = COALESCE(stig_rule, ?), review = ?, updated_at = datetime('now') WHERE id = ?`,
    sev, j(cves), j(cwes), kevHit ? 1 : 0, exploit == null ? null : exploit ? 1 : 0, status, due, r.score, j(r.why), top?.title ?? null, lastSeen, obs.find((o) => o.stig_rule)?.stig_rule ?? null, obs.some((o) => o.review) ? 1 : 0, fid);
  // Enrichment provenance: which KEV catalog matched and since when (kept while the same catalog still matches).
  if (kevHit) { const cat = kevCatalogLabel(); run("UPDATE integ_findings SET kev_at = CASE WHEN kev_catalog IS ? AND kev_at IS NOT NULL THEN kev_at ELSE datetime('now') END, kev_catalog = ? WHERE id = ?", cat, cat, fid); }
  else run("UPDATE integ_findings SET kev_catalog = NULL, kev_at = NULL WHERE id = ? AND kev_catalog IS NOT NULL", fid);
}

/* ---------- history retention ---------- */

/** Finding statuses that are settled, so the finding may age out once nothing else depends on it. */
const SETTLED = "'Closed - verified','False positive','Not a finding'";
const AGED = `status IN (${SETTLED}) AND updated_at < datetime('now', ?) AND poam_id IS NULL AND incident_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM lib_finding_links l WHERE l.finding_id = integ_findings.id)`;
/** Connector runs past the period, always keeping each connector's latest run. */
const OLD_RUNS = "started_at < datetime('now', ?) AND id NOT IN (SELECT MAX(id) FROM integ_runs GROUP BY connector_id)";

/** The history retention period in days, or null to keep everything (the default). */
export function historyDays(): number | null {
  const d = Number(getSetting("integ_history_days"));
  return Number.isInteger(d) && d >= 90 && d <= 3650 ? d : null;
}

/**
 * Remove integration history older than the period: settled findings (closed and verified, false positive, not a
 * finding) not changed since, with their observations, unless a POA&M item, an incident or a library control
 * refers to them; and connector run logs, keeping each connector's latest. Open, pending, excepted and referenced
 * findings are never removed. With `apply` false, only counts. A finding a source reports again later starts anew.
 */
export function pruneHistory(u: User | null, days: number, apply: boolean) {
  if (!Number.isInteger(days) || days < 90 || days > 3650) throw new Error("Keep integration history for 90 to 3,650 days.");
  const arg = `-${days} days`;
  const findings = get<{ n: number }>(`SELECT COUNT(*) n FROM integ_findings WHERE ${AGED}`, arg)!.n;
  const observations = get<{ n: number }>(`SELECT COUNT(*) n FROM integ_obs WHERE finding_id IN (SELECT id FROM integ_findings WHERE ${AGED})`, arg)!.n;
  const runs = get<{ n: number }>(`SELECT COUNT(*) n FROM integ_runs WHERE ${OLD_RUNS}`, arg)!.n;
  if (apply && (findings || runs)) {
    tx(() => { run(`DELETE FROM integ_findings WHERE ${AGED}`, arg); run(`DELETE FROM integ_runs WHERE ${OLD_RUNS}`, arg); });
    audit(u, "Removed integration history past retention", { details: { days, findings, observations, runs } });
  }
  return { findings, observations, runs };
}

function pruneRaw() {
  const days = Number(getSetting("integ_raw_days")) || 365;
  run("UPDATE integ_obs SET raw = '{}' WHERE raw <> '{}' AND ingested_at < datetime('now', ?)", `-${days} days`);
}

/* ---------- reading, scoped to what the user may see ---------- */

export function visibleSql(u: User, col = "system_id") {
  const ids = visibleSystemIds(u);
  if (ids === "all") return { sql: "1 = 1", args: [] as number[] };
  if (!ids.length) return { sql: "0 = 1", args: [] as number[] };
  return { sql: `${col} IN (${ids.map(() => "?").join(",")})`, args: ids };
}

export type FindingRow = { id: number; type: RecordType; title: string; asset_id: number | null; asset: string | null; system_id: number | null; system: string | null; severity: Severity | null; cves: string; kev: number; exploit: number | null;
  status: FindingStatus; first_seen: string; last_seen: string | null; owner_id: number | null; owner: string | null; due_date: string | null; risk: number | null; sources: string | null; obs: number; review: number; stig_rule: string | null; marking: string; poam_id: number | null; poam_status: string | null; incident_id: number | null };

export { type FindingFilter } from "./integ-core";
/** The findings filters from a query string, for the page and its CSV alike. */
export const findingFilter = (u: User, q: (k: string) => string | null | undefined) => parseFindingFilter(q, u.id);

export function findings(u: User, f: FindingFilter) {
  const v = visibleSql(u, "f.system_id");
  const where = [v.sql], args: (string | number)[] = [...v.args];
  if (f.type) { where.push("f.type = ?"); args.push(f.type); }
  if (f.severity) { where.push("f.severity = ?"); args.push(f.severity); }
  if (f.status === "active") where.push("f.status IN ('Open','Fixed - pending verification')");
  else if (f.status) { where.push("f.status = ?"); args.push(f.status); }
  if (f.source) { where.push("EXISTS (SELECT 1 FROM integ_obs o WHERE o.finding_id = f.id AND o.sources LIKE ?)"); args.push(`%"${f.source}"%`); }
  if (f.system) { where.push("f.system_id = ?"); args.push(f.system); }
  if (f.asset) { where.push("f.asset_id = ?"); args.push(f.asset); }
  if (f.owner) { where.push("f.owner_id = ?"); args.push(f.owner); }
  if (f.since) { where.push("COALESCE(f.last_seen, f.first_seen) >= ?"); args.push(f.since); }
  if (f.until) { where.push("substr(COALESCE(f.last_seen, f.first_seen), 1, 10) <= ?"); args.push(f.until); }
  if (f.env) { where.push("a.environment = ?"); args.push(f.env); }
  if (f.unit) { const ids = [...systemIdsUnder(f.unit)]; where.push(ids.length ? `f.system_id IN (${ids.map(() => "?").join(",")})` : "0 = 1"); args.push(...ids); }
  if (f.profile) { where.push("EXISTS (SELECT 1 FROM lib_finding_links l JOIN lib_mappings m ON m.control_id = l.control_id AND m.review = 'Accepted' WHERE l.finding_id = f.id AND m.profile_id = ?)"); args.push(f.profile); }
  if (f.identity) { where.push("f.identity_id = ?"); args.push(f.identity); }
  if (f.control) { where.push("EXISTS (SELECT 1 FROM lib_finding_links l WHERE l.finding_id = f.id AND l.control_id = ?)"); args.push(f.control); }
  if (f.q) { where.push("(f.title LIKE ? ESCAPE '\\' OR f.cves LIKE ? ESCAPE '\\' OR f.stig_rule LIKE ? ESCAPE '\\')"); const p = likePattern(f.q); args.push(p, p, p); }
  return all<FindingRow>(`SELECT f.*, a.name AS asset, s.name AS system, u.display_name AS owner, (SELECT status FROM poam_items p WHERE p.id = f.poam_id) AS poam_status,
      (SELECT group_concat(DISTINCT o.product) FROM integ_obs o WHERE o.finding_id = f.id) AS sources, (SELECT COUNT(*) FROM integ_obs o WHERE o.finding_id = f.id) AS obs
    FROM integ_findings f LEFT JOIN integ_assets a ON a.id = f.asset_id LEFT JOIN systems s ON s.id = f.system_id LEFT JOIN users u ON u.id = f.owner_id
    WHERE ${where.join(" AND ")} ORDER BY CASE f.status WHEN 'Open' THEN 0 WHEN 'Fixed - pending verification' THEN 1 ELSE 2 END, COALESCE(f.risk, 0) DESC, f.id DESC LIMIT ?`, ...args, f.limit ?? 500);
}

export function finding(u: User, id: number) {
  const v = visibleSql(u, "f.system_id");
  return get<FindingRow & { cwes: string; risk_why: string; corr_why: string; exception_note: string | null; exception_until: string | null; exception_by: string | null; verified_at: string | null; verifier: string | null; status_note: string | null }>(
    `SELECT f.*, a.name AS asset, s.name AS system, u.display_name AS owner, eu.display_name AS exception_by, vu.display_name AS verifier, NULL AS sources, 0 AS obs FROM integ_findings f LEFT JOIN integ_assets a ON a.id = f.asset_id
     LEFT JOIN systems s ON s.id = f.system_id LEFT JOIN users u ON u.id = f.owner_id LEFT JOIN users eu ON eu.id = f.exception_by_id LEFT JOIN users vu ON vu.id = f.verified_by WHERE f.id = ? AND ${v.sql}`, id, ...v.args) ?? null;
}
export const observations = (findingId: number) => all<Record<string, string | number | null> & { id: number; product: string; sources: string; raw: string; connector: string | null }>(
  "SELECT o.*, c.name AS connector FROM integ_obs o LEFT JOIN integ_connectors c ON c.id = o.connector_id WHERE o.finding_id = ? ORDER BY o.id", findingId);

export type IdentityRow = { id: number; account: string; domain: string; upn: string | null; environment: string; first_seen: string; last_seen: string; findings: number; open: number; systems: string | null; sources: string | null };
/**
 * The identity inventory: accounts the sources named, with the findings about them. A non-administrator sees an
 * identity only through findings on systems they can see, and only those findings are counted.
 */
export function identities(u: User, f: { q?: string | undefined; env?: string | undefined }) {
  const v = visibleSql(u, "f.system_id"), v2 = visibleSql(u, "f2.system_id");
  const where: string[] = [], args: (string | number)[] = [];
  if (f.q) { const p = likePattern(f.q); where.push("(i.account LIKE ? ESCAPE '\\' OR i.domain LIKE ? ESCAPE '\\' OR i.upn LIKE ? ESCAPE '\\')"); args.push(p, p, p); }
  if (f.env) { where.push("i.environment = ?"); args.push(f.env); }
  const rows = all<IdentityRow>(`SELECT i.*, COUNT(f.id) findings, SUM(CASE WHEN f.status IN ('Open','Fixed - pending verification') THEN 1 ELSE 0 END) open,
      group_concat(DISTINCT s.name) systems, (SELECT group_concat(DISTINCT o.product) FROM integ_obs o JOIN integ_findings f2 ON f2.id = o.finding_id WHERE f2.identity_id = i.id AND (${v2.sql})) sources
    FROM integ_identities i LEFT JOIN integ_findings f ON f.identity_id = i.id AND (${v.sql}) LEFT JOIN systems s ON s.id = f.system_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""} GROUP BY i.id ORDER BY open DESC, i.last_seen DESC LIMIT 1000`, ...v2.args, ...v.args, ...args);
  // Identities aren't tied to a system: a non-administrator sees one only through a finding they may see.
  return u.is_admin ? rows : rows.filter((r) => r.findings > 0);
}

export type AssetRow = { id: number; system_id: number | null; system: string | null; environment: string; kind: string; name: string; hostname: string | null; fqdn: string | null; ip: string | null; mac: string | null; os: string | null; app_id: string | null;
  ports: string | null; owner_id: number | null; first_seen: string; last_seen: string; review: number; match_note: string | null; merged_into: number | null; open: number; sources: string | null };
export function assets(u: User, f: { system?: number | undefined; q?: string | undefined; review?: boolean; source?: string | undefined }) {
  const v = visibleSql(u, "a.system_id");
  const where = [v.sql, "a.merged_into IS NULL"], args: (string | number)[] = [...v.args];
  if (f.system) { where.push("a.system_id = ?"); args.push(f.system); }
  if (f.review) where.push("a.review = 1");
  if (f.source) { where.push("EXISTS (SELECT 1 FROM integ_obs o WHERE o.asset_id = a.id AND o.sources LIKE ?)"); args.push(`%"${f.source}"%`); }
  if (f.q) { where.push("(a.name LIKE ? ESCAPE '\\' OR a.ip LIKE ? ESCAPE '\\' OR a.hostname LIKE ? ESCAPE '\\' OR a.os LIKE ? ESCAPE '\\')"); const p = likePattern(f.q); args.push(p, p, p, p); }
  return all<AssetRow>(`SELECT a.*, s.name AS system, (SELECT COUNT(*) FROM integ_findings x WHERE x.asset_id = a.id AND x.status IN ('Open','Fixed - pending verification')) AS open,
      (SELECT group_concat(DISTINCT o.product) FROM integ_obs o WHERE o.asset_id = a.id) AS sources FROM integ_assets a LEFT JOIN systems s ON s.id = a.system_id WHERE ${where.join(" AND ")} ORDER BY a.review DESC, a.name LIMIT 1000`, ...args);
}
export function asset(u: User, id: number) {
  const v = visibleSql(u, "a.system_id");
  return get<AssetRow>(`SELECT a.*, s.name AS system, 0 AS open, NULL AS sources FROM integ_assets a LEFT JOIN systems s ON s.id = a.system_id WHERE a.id = ? AND ${v.sql}`, id, ...v.args) ?? null;
}
export const assetIds = (id: number) => all<{ kind: string; value: string; environment: string; first_seen: string; last_seen: string }>("SELECT * FROM integ_asset_ids WHERE asset_id = ? ORDER BY kind", id);

/* ---------- people's decisions (audited) ---------- */

function mayEdit(u: User, systemId: number | null) {
  if (u.is_admin) return;
  if (!systemId) throw new Error("Only an administrator can change findings that are not tied to a system.");
  const ok = all<{ role: string }>("SELECT DISTINCT role FROM effective_roles WHERE user_id = ? AND system_id = ?", u.id, systemId).some((r) => r.role !== "VIEW");
  if (!ok) throw new Error("You need a role on this finding's system to change it.");
}

export function decide(u: User, id: number, op: string, x: { note: string; until: string | null; owner: number | null; due: string | null }) {
  const f = get<{ id: number; system_id: number | null; status: FindingStatus; title: string }>("SELECT id, system_id, status, title FROM integ_findings WHERE id = ?", id);
  if (!f) throw new Error("Finding not found.");
  mayEdit(u, f.system_id);
  const open = get<{ n: number }>("SELECT COUNT(*) AS n FROM integ_obs WHERE finding_id = ? AND state = 'open'", id)!.n;
  if (f.status === "Not a finding" && op !== "assign") throw new Error("Every source reports this check as passed or not applicable, so there is nothing to verify, except or reopen.");
  if (op === "verify") {
    if (open) throw new Error(`${open} source observation(s) still report this as present; it can't be verified closed yet.`);
    if (!x.note.trim()) throw new Error("Say how the fix was verified (rescan, manual check, evidence).");
    run("UPDATE integ_findings SET status = 'Closed - verified', verified_at = datetime('now'), verified_by = ?, status_note = ? WHERE id = ?", u.id, x.note.trim().slice(0, 2000), id);
  } else if (op === "exception") {
    if (!x.note.trim() || !x.until) throw new Error("An exception needs a justification and an expiry date.");
    if (x.until <= new Date().toISOString().slice(0, 10)) throw new Error("The exception's expiry date must be in the future.");
    run("UPDATE integ_findings SET status = 'Exception', exception_note = ?, exception_until = ?, exception_by_id = ? WHERE id = ?", x.note.trim().slice(0, 2000), x.until, u.id, id);
  } else if (op === "false-positive") {
    if (!x.note.trim()) throw new Error("Say why this is a false positive.");
    run("UPDATE integ_findings SET status = 'False positive', status_note = ? WHERE id = ?", x.note.trim().slice(0, 2000), id);
  } else if (op === "reopen") {
    run("UPDATE integ_findings SET status = 'Open', status_note = ?, exception_until = NULL, verified_at = NULL WHERE id = ?", x.note.trim().slice(0, 2000) || null, id);
  } else if (op === "assign") {
    const was = get<{ owner_id: number | null }>("SELECT owner_id FROM integ_findings WHERE id = ?", id)!.owner_id;
    if (x.owner && x.owner !== was) {
      const ok = f.system_id
        ? get("SELECT 1 AS x FROM effective_roles e JOIN users u ON u.id = e.user_id WHERE e.system_id = ? AND e.user_id = ? AND e.role <> 'VIEW' AND u.active = 1", f.system_id, x.owner)
        : get("SELECT 1 AS x FROM users WHERE id = ? AND active = 1", x.owner);
      if (!ok) throw new Error(f.system_id ? "The owner needs an active account and a role on the finding's system." : "The owner needs an active account.");
    }
    run("UPDATE integ_findings SET owner_id = ?, due_date = COALESCE(?, due_date) WHERE id = ?", x.owner, x.due, id);
  } else throw new Error("Unknown action.");
  if (op !== "assign") recompute(id);
  const done: Record<string, string> = { verify: "Verified closed.", exception: `Exception recorded until ${x.until}.`, "false-positive": "Marked as a false positive.", reopen: "Reopened.", assign: "Owner and due date saved." };
  audit(u, `Integration finding: ${op}`, { system: f.system_id, entity: "integ_finding", id, details: { title: f.title.slice(0, 120), note: x.note.trim() || undefined, until: x.until ?? undefined, owner: x.owner ?? undefined, due: x.due ?? undefined } });
  return done[op];
}

/** Correct an uncertain match: fold one asset into another (their observations and findings move with it). */
export function mergeAssets(u: User, from: number, into: number) {
  if (!u.is_admin) throw new Error("Only an administrator can merge assets.");
  if (from === into) throw new Error("Choose a different asset.");
  const a = get<{ environment: string; name: string }>("SELECT environment, name FROM integ_assets WHERE id = ? AND merged_into IS NULL", from), b = get<{ environment: string; name: string }>("SELECT environment, name FROM integ_assets WHERE id = ? AND merged_into IS NULL", into);
  if (!a || !b) throw new Error("Asset not found.");
  if (a.environment !== b.environment) throw new Error("Assets in different environments can't be merged.");
  tx(() => {
    run("UPDATE integ_assets SET merged_into = ?, review = 0 WHERE id = ?", into, from);
    run("UPDATE integ_assets SET seen_by = trim(COALESCE(seen_by, '') || ',' || COALESCE((SELECT seen_by FROM integ_assets WHERE id = ?), ''), ',') WHERE id = ?", from, into);
    run("INSERT INTO integ_asset_ids(asset_id, kind, value, environment, first_seen, last_seen) SELECT ?, kind, value, environment, first_seen, last_seen FROM integ_asset_ids WHERE asset_id = ? ON CONFLICT DO NOTHING", into, from);
    run("DELETE FROM integ_asset_ids WHERE asset_id = ?", from);
    // Keys embed the asset, so re-key them; otherwise the next report of the same host would duplicate everything.
    // Where both assets already had the same observation, the older copy keeps its source record under a unique key.
    for (const o of all<{ id: number; okey: string }>("SELECT id, okey FROM integ_obs WHERE asset_id = ?", from)) {
      const k = rekeyAsset(o.okey, from, into, "obs");
      run("UPDATE integ_obs SET asset_id = ?, okey = ? WHERE id = ?", into, k !== o.okey && get("SELECT 1 FROM integ_obs WHERE okey = ?", k) ? `${o.okey}|merged:${o.id}` : k, o.id);
    }
    const touched = new Set<number>();
    for (const f of all<{ id: number; fkey: string; status: string; owner_id: number | null; exception_note: string | null; status_note: string | null; poam_id: number | null; incident_id: number | null }>("SELECT id, fkey, status, owner_id, exception_note, status_note, poam_id, incident_id FROM integ_findings WHERE asset_id = ?", from)) {
      const k = rekeyAsset(f.fkey, from, into, "finding");
      const same = k !== f.fkey ? get<{ id: number }>("SELECT id FROM integ_findings WHERE fkey = ?", k) : undefined;
      if (!same) { run("UPDATE integ_findings SET asset_id = ?, fkey = ? WHERE id = ?", into, k, f.id); touched.add(f.id); continue; }
      // The same finding exists on the surviving asset: its observations join that one.
      run("UPDATE integ_obs SET finding_id = ? WHERE finding_id = ?", same.id, f.id);
      touched.add(same.id);
      const actedOn = !["Open", "Fixed - pending verification"].includes(f.status) || f.owner_id || f.exception_note || f.status_note || f.poam_id || f.incident_id;
      if (actedOn) { run("UPDATE integ_findings SET asset_id = ?, fkey = ? WHERE id = ?", into, `${f.fkey}|merged:${f.id}`, f.id); touched.add(f.id); }
      else run("DELETE FROM integ_findings WHERE id = ?", f.id);
    }
    run("UPDATE integ_findings SET asset_id = ? WHERE asset_id = ?", into, from);
    for (const fid of touched) recompute(fid);
  });
  audit(u, "Merged integration assets", { entity: "integ_asset", id: into, details: { from: a.name, into: b.name } });
}

/**
 * Correct a wrong match: move observations (picked one by one, or every one from chosen sources) and the identifiers
 * that caused the match to another asset, new or existing in the same environment. Moving the identifiers means later
 * imports match the right asset. Findings keyed by asset are re-filed onto the target; findings left empty are removed
 * unless someone acted on them. Returns the target asset's id.
 */
export function separateAsset(u: User, fromId: number, x: { obsIds: number[]; sources: string[]; idents: { kind: string; value: string }[]; into: number | null; newName: string }) {
  if (!u.is_admin) throw new Error("Only an administrator can separate assets.");
  const from = get<{ id: number; name: string; environment: string; system_id: number | null; kind: string; hostname: string | null; fqdn: string | null; ip: string | null; mac: string | null }>(
    "SELECT id, name, environment, system_id, kind, hostname, fqdn, ip, mac FROM integ_assets WHERE id = ? AND merged_into IS NULL", fromId);
  if (!from) throw new Error("Asset not found.");
  const picked = new Set(x.obsIds);
  const onAsset = all<{ id: number; okey: string; finding_id: number; connector_id: number; product: string }>("SELECT id, okey, finding_id, connector_id, product FROM integ_obs WHERE asset_id = ?", fromId);
  const moving = onAsset.filter((o) => picked.has(o.id) || x.sources.includes(o.product));
  // Whether any of a finding's observations stay behind decides if the finding moves whole or is split.
  const staysBehind = new Set(onAsset.filter((o) => !moving.includes(o)).map((o) => o.finding_id));
  const idents = x.idents.filter((i) => get("SELECT 1 FROM integ_asset_ids WHERE asset_id = ? AND kind = ? AND value = ? AND environment = ?", fromId, i.kind, i.value, from.environment));
  if (!moving.length && !idents.length) throw new Error("Choose the observations or identifiers that belong to another asset.");
  let target: number;
  if (x.into) {
    const t = get<{ environment: string }>("SELECT environment FROM integ_assets WHERE id = ? AND merged_into IS NULL", x.into);
    if (!t || x.into === fromId) throw new Error("Choose a different asset.");
    if (t.environment !== from.environment) throw new Error("Assets in different environments can't share data.");
    target = x.into;
  } else if (!x.newName.trim()) throw new Error("Name the new asset (for example its host name or address).");
  else target = 0;
  const findingsTouched = new Set<number>();
  tx(() => {
    if (!target) {
      const val = (k: string) => idents.find((i) => i.kind === k)?.value ?? null;
      target = Number(run(`INSERT INTO integ_assets(system_id, environment, kind, name, hostname, fqdn, ip, mac, first_seen, last_seen, review, match_note, seen_by)
        VALUES (?,?,?,?,?,?,?,?,datetime('now'),datetime('now'),0,?,?)`, from.system_id, from.environment, from.kind, x.newName.trim().slice(0, 200), val("hostname"), val("fqdn"), val("ip"), val("mac"),
        `Separated from ${from.name} by ${u.username}.`, [...new Set(moving.map((o) => o.connector_id))].join(",") || null).lastInsertRowid);
    }
    for (const i of idents) {
      run("INSERT INTO integ_asset_ids(asset_id, kind, value, environment, first_seen, last_seen) SELECT ?, kind, value, environment, first_seen, last_seen FROM integ_asset_ids WHERE asset_id = ? AND kind = ? AND value = ? AND environment = ? ON CONFLICT DO NOTHING", target, fromId, i.kind, i.value, from.environment);
      run("DELETE FROM integ_asset_ids WHERE asset_id = ? AND kind = ? AND value = ? AND environment = ?", fromId, i.kind, i.value, from.environment);
      // The asset's own columns stop claiming an identifier that was never its own.
      const col = ({ ip: "ip", hostname: "hostname", fqdn: "fqdn", mac: "mac" } as Record<string, string>)[i.kind];
      if (col) run(`UPDATE integ_assets SET ${col} = NULL WHERE id = ? AND ${col} = ?`, fromId, i.value);
    }
    const okeyTaken = (k: string) => !!get("SELECT 1 FROM integ_obs WHERE okey = ?", k);
    for (const o of moving) {
      run("UPDATE integ_obs SET asset_id = ?, okey = ? WHERE id = ?", target, movedKey(o.okey, fromId, target, "obs", okeyTaken, o.id), o.id);
      const f = get<{ id: number; fkey: string; type: string; title: string; severity: string | null; first_seen: string; last_seen: string | null; corr_why: string; marking: string; identity_id: number | null }>("SELECT * FROM integ_findings WHERE id = ?", o.finding_id)!;
      const k = rekeyAsset(f.fkey, fromId, target, "finding");
      const stays = staysBehind.has(f.id);
      const sysOf = "COALESCE((SELECT system_id FROM integ_assets WHERE id = ?), system_id)";
      if (k === f.fkey && !stays) { run(`UPDATE integ_findings SET asset_id = ?, system_id = ${sysOf} WHERE id = ?`, target, target, f.id); findingsTouched.add(f.id); continue; }
      // Every observation moves and the target has no such finding yet: the finding itself moves, keeping its owner,
      // exception, notes and POA&M or incident links.
      if (!stays && !get("SELECT 1 FROM integ_findings WHERE fkey = ?", k)) { run(`UPDATE integ_findings SET asset_id = ?, fkey = ?, system_id = ${sysOf} WHERE id = ?`, target, k, target, f.id); findingsTouched.add(f.id); continue; }
      // Keyed by asset (or shared with observations that stay): file it under a finding on the target asset.
      const key = k === f.fkey ? `${f.fkey}|moved:${f.id}` : k;
      let fid = get<{ id: number }>("SELECT id FROM integ_findings WHERE fkey = ?", key)?.id;
      if (!fid) {
        const sys = get<{ system_id: number | null }>("SELECT system_id FROM integ_assets WHERE id = ?", target)?.system_id ?? null;
        fid = Number(run("INSERT INTO integ_findings(type, fkey, title, asset_id, identity_id, system_id, severity, status, first_seen, last_seen, corr_why, marking) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
          f.type, key, f.title, target, f.identity_id, sys, f.severity, "Open", f.first_seen, f.last_seen, `Separated from ${from.name}: ${f.corr_why}`.slice(0, 500), f.marking).lastInsertRowid);
      }
      run("UPDATE integ_obs SET finding_id = ? WHERE id = ?", fid, o.id);
      findingsTouched.add(f.id); findingsTouched.add(fid);
    }
    run("UPDATE integ_assets SET review = 0, match_note = ? WHERE id = ?", `Records were separated to another asset by ${u.username}.`, fromId);
    for (const fid of findingsTouched) {
      if (!get("SELECT 1 FROM integ_obs WHERE finding_id = ?", fid) && get(`SELECT 1 FROM integ_findings WHERE id = ? AND ${UNTOUCHED}`, fid)) {
        run("DELETE FROM integ_findings WHERE id = ?", fid); continue;
      }
      recompute(fid);
    }
  });
  audit(u, "Separated records from integration asset", { entity: "integ_asset", id: fromId, details: { from: from.name, to: target, observations: moving.length, identifiers: idents.map((i) => `${i.kind}:${i.value}`) } });
  return target;
}

export function setAsset(u: User, id: number, x: { system_id: number | null; owner: number | null; reviewed: boolean }) {
  const a = get<{ system_id: number | null; name: string }>("SELECT system_id, name FROM integ_assets WHERE id = ?", id);
  if (!a) throw new Error("Asset not found.");
  if (!u.is_admin) { mayEdit(u, a.system_id); if (x.system_id !== a.system_id) throw new Error("Only an administrator can move an asset between systems."); }
  const was = get<{ owner_id: number | null }>("SELECT owner_id FROM integ_assets WHERE id = ?", id)!.owner_id;
  if (x.owner && x.owner !== was && !get("SELECT 1 AS x FROM users WHERE id = ? AND active = 1", x.owner)) throw new Error("The asset owner needs an active account.");
  tx(() => {
    run("UPDATE integ_assets SET system_id = ?, owner_id = ?, review = CASE WHEN ? THEN 0 ELSE review END, match_note = CASE WHEN ? THEN NULL ELSE match_note END WHERE id = ?", x.system_id, x.owner, x.reviewed ? 1 : 0, x.reviewed ? 1 : 0, id);
    run("UPDATE integ_findings SET system_id = ? WHERE asset_id = ?", x.system_id, id);
  });
  for (const f of all<{ id: number }>("SELECT id FROM integ_findings WHERE asset_id = ?", id)) recompute(f.id);
  audit(u, "Updated integration asset", { system: x.system_id, entity: "integ_asset", id, details: { name: a.name, system: x.system_id, owner: x.owner, reviewed: x.reviewed || undefined } });
}

/* ---------- coverage: what data each system has, and what is missing ---------- */

export const COVERAGE_KINDS: { key: string; label: string; types: RecordType[]; families?: string[] }[] = [
  { key: "vuln", label: "Vulnerability scanning", types: ["vulnerability"], families: ["acas", "tenable_sc", "defender_endpoint", "qualys", "rapid7"] },
  { key: "config", label: "Configuration compliance (STIG/SCAP)", types: ["configuration"] },
  { key: "edr", label: "Endpoint detection (EDR) alerts", types: ["alert"], families: ["defender_endpoint", "crowdstrike", "sentinelone", "ess"] },
  { key: "nids", label: "Network detection alerts", types: ["alert"], families: ["suricata", "zeek", "snort", "security_onion"] },
  { key: "appsec", label: "Application and software security", types: ["vulnerability"], families: ["trivy", "snyk", "checkmarx", "fortify", "veracode", "sonarqube", "codeql", "semgrep", "owasp_zap", "anchore", "jfrog_xray", "black_duck", "burp"] },
];
export function coverage(u: User) {
  const v = visibleSql(u, "s.id");
  const systems = all<{ id: number; name: string; acronym: string | null }>(`SELECT s.id, s.name, s.acronym FROM systems s WHERE s.disposed_at IS NULL AND ${v.sql} ORDER BY s.name`, ...v.args);
  const rows = all<{ system_id: number | null; family: string; type: string; last: string }>("SELECT f.system_id, o.family, o.type, MAX(o.ingested_at) AS last FROM integ_obs o JOIN integ_findings f ON f.id = o.finding_id GROUP BY f.system_id, o.family, o.type");
  const assetsBy = all<{ system_id: number | null; n: number }>("SELECT system_id, COUNT(*) AS n FROM integ_assets WHERE merged_into IS NULL GROUP BY system_id");
  return systems.map((s) => ({
    ...s, assets: assetsBy.find((a) => a.system_id === s.id)?.n ?? 0,
    kinds: COVERAGE_KINDS.map((k) => {
      const hit = rows.filter((r) => r.system_id === s.id && k.types.includes(r.type as RecordType) && (!k.families || k.families.some((fm) => r.family === fm || r.family.startsWith("sarif:"))));
      return { key: k.key, last: hit.map((h) => h.last).sort().pop() ?? null };
    }),
  }));
}

export function evidenceRefs(u: User) {
  const v = visibleSql(u, "e.system_id");
  return all<{ id: number; system_id: number | null; system: string | null; kind: string; name: string; location: string; sha256: string | null; size_bytes: number | null; marking: string; notes: string; who: string | null; created_at: string }>(
    `SELECT e.*, s.name AS system, u.display_name AS who FROM integ_evidence e LEFT JOIN systems s ON s.id = e.system_id LEFT JOIN users u ON u.id = e.created_by WHERE ${v.sql} ORDER BY e.id DESC`, ...v.args);
}

/** The built-in connector analyst entries are recorded under (one per system), so every entry has provenance. */
export function analystConnector(u: User, systemId: number | null): Connector {
  const c = get<Connector>("SELECT * FROM integ_connectors WHERE impl = 'analyst' AND system_id IS ?", systemId);
  if (c) return c;
  const id = Number(run("INSERT INTO integ_connectors(product, impl, name, config, system_id, created_by) VALUES ('analyst', 'analyst', ?, '{}', ?, ?)", `Analyst entries${systemId ? "" : " (no system)"}`, systemId, u.id).lastInsertRowid);
  return connector(id)!;
}
