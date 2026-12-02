import "server-only";
import { all, get, run } from "./db";
import { audit, type User } from "./auth";
import { networkMode, outboundFetch } from "./network";
import { kevRefreshDue } from "./kev-core";
import { storePostureReport } from "./posture-report";
import { sourceProblem, sourceReportUrl, type PostureSourceInput } from "./posture-report-core";

/**
 * Posture reports pulled from the RAMP installations of the organizations this one oversees, for connected networks: each
 * source's /api/v1/posture-report, with a read token the overseen organization issues and the administrator puts in an
 * RMF_INTEG_ environment variable on this server (never in the database). Daily once enabled, or on demand. Pulled reports
 * are checked and kept exactly like imported files. Air-gapped installations exchange files instead.
 */

export type PostureSource = { id: number; name: string; url: string; token_env: string; query: string; enabled: number; last_try: string | null; last_ok: string | null; last_result: string; created_at: string };
type Query = { unit: string; fisma: boolean; systems: boolean; include?: boolean };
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
  const query = JSON.stringify({ unit: v.unit, fisma: v.fisma, systems: v.systems, include: !!v.include });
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
  return done;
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
