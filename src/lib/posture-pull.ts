import "server-only";
import { all, get, getSetting, run, setSetting } from "./db";
import { audit, type User } from "./auth";
import { networkMode, outboundFetch } from "./network";
import { kevRefreshDue } from "./kev-core";
import { storePostureReport, storeUpstreamTargets, requireSigned, trustedKeyMap, signatureState } from "./posture-report";
import { sourceProblem, sourceReportUrl, passedOnProblem, type PostureSourceInput, type PostureSignature } from "./posture-report-core";
import { moduleOn } from "./modules";
import { applyPassedOnDirectives, directiveManagerIds, receivedNotice } from "./directives";
import { notifyUsers } from "./notify";

/**
 * Posture reports pulled from the RAMP installations of the organizations this one oversees, for connected networks: each
 * source's /api/v1/posture-report, with a read token the overseen organization issues and the administrator puts in an
 * RMF_INTEG_ environment variable on this server (never in the database). Daily once enabled, or on demand. Pulled reports
 * are checked and kept exactly like imported files. Air-gapped installations exchange files instead.
 */

export type PostureSource = { id: number; name: string; url: string; token_env: string; query: string; enabled: number; last_try: string | null; last_ok: string | null; last_result: string; created_at: string };
type Query = { unit: string; fisma: boolean; systems: boolean; directives?: boolean; include?: boolean };
export const sourceQuery = (s: Pick<PostureSource, "query">): Query => { try { return { unit: "", fisma: false, systems: false, ...(JSON.parse(s.query || "{}") as Partial<Query>) }; } catch { return { unit: "", fisma: false, systems: false }; } };

export const postureSources = () => all<PostureSource>("SELECT * FROM posture_sources ORDER BY name");
const one = (id: number) => get<PostureSource>("SELECT * FROM posture_sources WHERE id = ?", id);

function requireAdmin(u: User) { if (!u.is_admin) throw new Error("Only administrators manage reporting sources."); }

/** Add a source, or change one (administrators). */
export function savePostureSource(u: User, x: PostureSourceInput & { id?: number }) {
  requireAdmin(u);
  const v = { ...x, name: x.name.trim(), url: x.url.trim().replace(/\/+$/, ""), token_env: x.token_env.trim(), unit: x.unit.trim() };
  const prob = sourceProblem(v);
  if (prob) throw new Error(prob);
  const query = JSON.stringify({ unit: v.unit, fisma: v.fisma, systems: v.systems, directives: !!v.directives, include: !!v.include });
  if (x.id) {
    if (!one(x.id)) throw new Error("No such source.");
    run("UPDATE posture_sources SET name = ?, url = ?, token_env = ?, query = ? WHERE id = ?", v.name, v.url, v.token_env, query, x.id);
  } else run("INSERT INTO posture_sources(name, url, token_env, query, created_by) VALUES (?,?,?,?,?)", v.name, v.url, v.token_env, query, u.id);
  audit(u, `${x.id ? "Changed" : "Added"} posture reporting source ${v.name}`, { entity: "posture_source", id: x.id, details: { url: v.url, token_env: v.token_env, query: JSON.parse(query) } });
}

export function setPostureSourceEnabled(u: User, id: number, enabled: boolean) {
  requireAdmin(u);
  const s = one(id);
  if (!s) throw new Error("No such source.");
  run("UPDATE posture_sources SET enabled = ? WHERE id = ?", enabled ? 1 : 0, id);
  audit(u, `${enabled ? "Resumed" : "Paused"} daily pulls from ${s.name}`, { entity: "posture_source", id });
}

export function deletePostureSource(u: User, id: number) {
  requireAdmin(u);
  const s = one(id);
  if (!s) throw new Error("No such source.");
  run("DELETE FROM posture_sources WHERE id = ?", id);
  audit(u, `Removed posture reporting source ${s.name}`, { entity: "posture_source", id, details: { url: s.url } });
}

/** Pull one source's report now. `actor` is the administrator who asked, or null for the daily pull. Returns what happened, in words. */
export async function pullPostureSource(actor: User | null, id: number, now = new Date()): Promise<string> {
  if (actor) requireAdmin(actor);
  const s = one(id);
  if (!s) throw new Error("No such source.");
  const at = now.toISOString().slice(0, 16).replace("T", " ") + " UTC";
  run("UPDATE posture_sources SET last_try = ? WHERE id = ?", now.toISOString(), id);
  try {
    if (networkMode() !== "connected") throw new Error("Air-gapped mode is on: exchange posture report files instead.");
    const token = process.env[s.token_env];
    if (!token) throw new Error(`The environment variable ${s.token_env} isn't set on this server.`);
    const r = await outboundFetch(sourceReportUrl({ url: s.url, ...sourceQuery(s) }), { headers: { authorization: `Bearer ${token}`, accept: "application/json" } });
    const text = await r.text();
    if (text.length > 20 * 1024 * 1024) throw new Error("The report is larger than 20 MB.");
    const res = storePostureReport(actor, text, `${new URL(s.url).hostname} (pulled)`, `pull from ${s.name}`);
    const msg = res.status === "duplicate" ? `${at}: report of ${res.as_of.slice(0, 10)} unchanged` : `${at}: received the report of ${res.as_of.slice(0, 10)} from ${res.organization}`;
    run("UPDATE posture_sources SET last_ok = ?, last_result = ? WHERE id = ?", now.toISOString(), msg, id);
    return msg;
  } catch (e) {
    const msg = `${at}: failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500);
    run("UPDATE posture_sources SET last_result = ? WHERE id = ?", msg, id);
    audit(actor, `Posture report pull from ${s.name} failed`, { entity: "posture_source", id, details: { error: msg } });
    throw new Error(msg);
  }
}

/** The daily pull: each enabled source not pulled successfully in 24 hours, and not tried in the last hour. */
export async function scheduledPosturePulls(now = new Date()) {
  if (networkMode() !== "connected") return [];
  const done: string[] = [];
  for (const s of postureSources().filter((x) => x.enabled && kevRefreshDue(x.last_ok ? new Date(x.last_ok) : null, x.last_try ? new Date(x.last_try) : null, now))) {
    try { done.push(await pullPostureSource(null, s.id, now)); } catch (e) { done.push(e instanceof Error ? e.message : String(e)); }
  }
  const up = upstreamSource();
  if (up && kevRefreshDue(up.last_ok ? new Date(up.last_ok) : null, up.last_try ? new Date(up.last_try) : null, now)) {
    try { done.push(await pullUpstreamTargets(null, now)); } catch (e) { done.push(e instanceof Error ? e.message : String(e)); }
  }
  return done;
}

/* ---------- Targets pulled from the organization above (connected mode) ---------- */

export type UpstreamSource = { url: string; token_env: string; last_try: string | null; last_ok: string | null; last_result: string };

/** Where this installation pulls the targets the organization above sets, or null. */
export function upstreamSource(): UpstreamSource | null {
  try { const v = JSON.parse(getSetting("upstream_targets_source") || "null"); return v && typeof v.url === "string" ? v : null; } catch { return null; }
}
const putUpstream = (v: UpstreamSource | null) => setSetting("upstream_targets_source", v ? JSON.stringify(v) : "");

/** Pull targets daily from the organization above's RAMP (administrators); the token stays in an RMF_INTEG_ environment variable. */
export function saveUpstreamSource(u: User, x: { url: string; token_env: string }) {
  if (!u.is_admin) throw new Error("Only administrators set where targets are pulled from.");
  const v = { url: x.url.trim().replace(/\/+$/, ""), token_env: x.token_env.trim() };
  const prob = sourceProblem({ name: "above", url: v.url, token_env: v.token_env, unit: "", fisma: false, systems: false });
  if (prob) throw new Error(prob);
  const was = upstreamSource();
  putUpstream({ ...v, last_try: null, last_ok: null, last_result: was && was.url === v.url ? was.last_result : "" });
  audit(u, "Set where posture targets are pulled from", { details: v });
}

export function clearUpstreamSource(u: User) {
  if (!u.is_admin) throw new Error("Only administrators set where targets are pulled from.");
  const was = upstreamSource();
  if (!was) return;
  putUpstream(null);
  audit(u, "Stopped pulling posture targets", { details: { url: was.url } });
}

/** Pull the targets now. `actor` is the administrator who asked, or null for the daily pull. Returns what happened, in words. */
export async function pullUpstreamTargets(actor: User | null, now = new Date()): Promise<string> {
  if (actor && !actor.is_admin) throw new Error("Only administrators pull targets.");
  const s = upstreamSource();
  if (!s) throw new Error("No address is set for the organization above.");
  const at = now.toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const keep = (x: Partial<UpstreamSource>) => putUpstream({ ...s, last_try: now.toISOString(), ...x });
  // Directives come with the targets but don't depend on them: a headquarters may pass on directives and set no targets.
  let token: string | undefined, dirs = "";
  const withDirs = async () => { if (token && !dirs && moduleOn("directives")) dirs = `; ${await pullPassedOnDirectives(actor, s.url, token)}`; return dirs; };
  try {
    if (networkMode() !== "connected") throw new Error("Air-gapped mode is on: import the targets file instead.");
    token = process.env[s.token_env];
    if (!token) throw new Error(`The environment variable ${s.token_env} isn't set on this server.`);
    let r: Response;
    try { r = await outboundFetch(`${s.url}/api/v1/posture-targets`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" } }); }
    catch (e) {
      // 409: the organization above sets no targets. Not a failure; whatever targets are in use stay.
      if (!/HTTP 409$/.test(e instanceof Error ? e.message : "")) throw e;
      const msg = `${at}: no targets set by the organization above${await withDirs()}`;
      keep({ last_ok: now.toISOString(), last_result: msg });
      return msg;
    }
    const text = await r.text();
    if (text.length > 1024 * 1024) throw new Error("The targets file is larger than 1 MB.");
    const res = storeUpstreamTargets(actor, text, `pull from ${new URL(s.url).hostname}`, now);
    const msg = `${res.status === "unchanged" ? `${at}: targets of ${res.file.issued_at.slice(0, 10)} unchanged` : `${at}: received ${Object.keys(res.file.targets).length} target(s) of ${res.file.issued_at.slice(0, 10)} from ${res.file.organization}`}${await withDirs()}`;
    keep({ last_ok: now.toISOString(), last_result: msg });
    return msg;
  } catch (e) {
    let more = "";
    try { more = await withDirs(); } catch { /* reported in its own words */ }
    const msg = `${at}: failed: ${e instanceof Error ? e.message : String(e)}${more}`.slice(0, 500);
    keep({ last_result: msg });
    audit(actor, "Posture targets pull failed", { details: { url: s.url, error: msg } });
    throw new Error(msg);
  }
}

/**
 * The directives the organization above passed on, pulled alongside its targets: new ones recorded, open ones updated,
 * closed ones left alone. A failure here is reported in the result without failing the targets pull.
 */
async function pullPassedOnDirectives(actor: User | null, url: string, token: string): Promise<string> {
  try {
    const r = await outboundFetch(`${url}/api/v1/directives/passed-on`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" } });
    const text = await r.text();
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    if (text.length > 4 * 1024 * 1024) throw new Error("the directives are larger than 4 MB");
    let body: unknown;
    try { body = JSON.parse(text); } catch { throw new Error("the answer isn't JSON"); }
    const prob = passedOnProblem(body);
    if (prob) throw new Error(prob);
    const b = body as { head: string[]; rows: string[][]; organization?: unknown; signature?: PostureSignature; closed?: { number: string; closed_at?: string | null; note?: string }[] };
    if (requireSigned()) {
      // Nothing is applied unless signed by a key trusted here for the organization above, the same rule as its targets.
      const org = typeof b.organization === "string" ? b.organization : new URL(url).hostname;
      const st = signatureState({ organization: org, signature: b.signature }, trustedKeyMap());
      if (st.state !== "Trusted") throw new Error(st.state === "Unsigned" ? "not signed, and this installation requires signed files"
        : st.state === "Unregistered key" ? `signed by a key that isn't trusted here (fingerprint ${st.fingerprint})` : `signed by a key trusted for ${st.registeredTo}, not for ${org}`);
    }
    if (!b.rows.length && !b.closed?.length) return "no directives passed on";
    const res = applyPassedOnDirectives(actor, [b.head, ...b.rows], `pull from ${new URL(url).hostname}`, typeof b.organization === "string" ? b.organization : new URL(url).hostname, b.closed ?? []);
    if (res.added || res.updated || res.closed) {
      const m = receivedNotice(res.org, res.addedNumbers, res.changes, res.closedList);
      notifyUsers(directiveManagerIds(), m.subject, m.body, "/directives");
    }
    return `directives: ${res.added} new, ${res.updated} updated${res.closed ? `, ${res.closed} closed by them` : ""}${res.errors.length ? `, ${res.errors.length} not read (${res.errors[0]})` : ""}`;
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    // An older RAMP above, or one with the module off, has no such address.
    if (/HTTP 404$/.test(m)) return "directives: not offered by the organization above";
    return `directives failed: ${m}`;
  }
}

type G = typeof globalThis & { __rmfPostureTimer?: NodeJS.Timeout };
export function ensurePostureScheduler() {
  const g = globalThis as G;
  if (g.__rmfPostureTimer || process.env.RMF_DISABLE_SCHEDULER === "1" || process.env.NEXT_PHASE === "phase-production-build") return;
  const tick = () => { scheduledPosturePulls().catch((e) => console.error("[posture]", e instanceof Error ? e.message : e)); };
  g.__rmfPostureTimer = setInterval(tick, 30 * 60_000);
  g.__rmfPostureTimer.unref?.();
  setTimeout(tick, 150_000).unref?.();
}
