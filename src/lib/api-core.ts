// Personal access tokens for the API: format, parsing and lifetime rules. Pure.

import { isOneOf } from "./guards-core.ts";

export const PREFIX = "rmft_";
// "calendar" is the narrowest scope: it reads the owner's calendar of due dates and nothing else, so it is the only one
// that may travel in an address (a calendar program subscribes to an address and can't send a header).
export const SCOPES = ["read", "import", "calendar"] as const;
export type Scope = (typeof SCOPES)[number];
export const DEFAULT_MAX_DAYS = 90, LIMIT_MAX_DAYS = 365;

/** The token from an "Authorization: Bearer …" header, if it has the right shape. */
export function bearer(header: string | null): string | null {
  const tok = (header ?? "").match(/^Bearer\s+(\S+)\s*$/i)?.[1];
  return tok && new RegExp(`^${PREFIX}[A-Za-z0-9_-]{40,64}$`).test(tok) ? tok : null;
}

/** The token from a calendar address's ?token=, if it has the right shape. */
export function queryToken(value: string | null): string | null {
  return value && new RegExp(`^${PREFIX}[A-Za-z0-9_-]{40,64}$`).test(value) ? value : null;
}

/** "import" implies "read", and either can read the calendar; a calendar token can do nothing else. */
export const allows = (granted: string, need: Scope) =>
  need === "calendar" ? granted === "calendar" || granted === "read" || granted === "import" : need === "read" ? granted === "read" || granted === "import" : granted === need;

export function createProblem(x: { name: string; scope: string; days: number; maxDays: number; enabled: boolean; active: number }) {
  if (!x.enabled) return "API access is turned off by your administrator.";
  if (!x.name.trim()) return "Name the token after what will use it, such as \"ACAS weekly import\".";
  if (!isOneOf(SCOPES, x.scope)) return "Choose read, import or calendar.";
  if (!Number.isInteger(x.days) || x.days < 1 || x.days > x.maxDays) return `Tokens last 1 to ${x.maxDays} days.`;
  if (x.active >= 10) return "You have 10 active tokens; revoke one first.";
  return null;
}

export type TokenRow = { revoked_at: string | null; expires_at: string; active: number };
/** Why a presented token can't be used, or null when it can. */
export function useProblem(t: TokenRow | undefined, now: string, enabled: boolean) {
  if (!enabled) return "API access is turned off.";
  if (!t) return "Unknown token.";
  if (t.revoked_at) return "This token was revoked.";
  if (t.expires_at <= now) return "This token has expired.";
  if (!t.active) return "The account that owns this token is disabled.";
  return null;
}
