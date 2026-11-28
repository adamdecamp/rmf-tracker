// Session lock and termination (AC-11, AC-12): idle and absolute limits. Pure.

export const IDLE_MIN = 2, IDLE_MAX = 60, IDLE_DEFAULT = 15;
export const MAX_HOURS_MIN = 1, MAX_HOURS_MAX = 24, MAX_HOURS_DEFAULT = 8;
/** How long before a lock the browser warns. */
export const WARN_MS = 2 * 60_000;
/** Server-side activity is recorded at most this often, to keep writes down. */
export const TOUCH_EVERY_MS = 30_000;

export type Policy = { idleMinutes: number; maxHours: number };
export type SessionTimes = { created_at: string; last_seen_at: string | null; expires_at: string };

/** Parse "YYYY-MM-DD HH:MM:SS" (SQLite, UTC) or ISO. */
export const ms = (t: string | null | undefined) => (t ? Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(t) ? `${t.replace(" ", "T")}Z` : t) : NaN);

export function clampPolicy(idle: number, maxHours: number): Policy {
  return {
    idleMinutes: Number.isInteger(idle) && idle >= IDLE_MIN && idle <= IDLE_MAX ? idle : IDLE_DEFAULT,
    maxHours: Number.isInteger(maxHours) && maxHours >= MAX_HOURS_MIN && maxHours <= MAX_HOURS_MAX ? maxHours : MAX_HOURS_DEFAULT,
  };
}

export type SessionState = { ok: true; idleLeftMs: number; absoluteLeftMs: number } | { ok: false; reason: "idle" | "expired" };

/**
 * Whether a session may continue. The absolute limit is the earlier of its stored expiry and creation + maxHours (so
 * shortening the limit applies to sessions already open). Idle time runs from the last recorded activity.
 */
export function sessionState(s: SessionTimes, now: number, p: Policy): SessionState {
  const created = ms(s.created_at);
  const absoluteEnd = Math.min(ms(s.expires_at), Number.isFinite(created) ? created + p.maxHours * 3_600_000 : Infinity);
  if (!(now < absoluteEnd)) return { ok: false, reason: "expired" };
  const seen = ms(s.last_seen_at) || created;
  const idleEnd = (Number.isFinite(seen) ? seen : now) + p.idleMinutes * 60_000;
  if (!(now < idleEnd)) return { ok: false, reason: "idle" };
  return { ok: true, idleLeftMs: idleEnd - now, absoluteLeftMs: absoluteEnd - now };
}

export const shouldTouch = (lastSeen: string | null, now: number) => !(now - (ms(lastSeen) || 0) < TOUCH_EVERY_MS);

export function endMessage(reason: "idle" | "expired", p: Policy) {
  return reason === "idle"
    ? `Your session was locked after ${p.idleMinutes} minutes without activity. Sign in again to continue.`
    : `Your session reached its ${p.maxHours}-hour limit. Sign in again to continue.`;
}

/** m:ss for a countdown. */
export const clock = (msLeft: number) => { const s = Math.max(0, Math.ceil(msLeft / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
