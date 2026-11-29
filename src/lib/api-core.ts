// Personal access tokens for the API: format, parsing and lifetime rules. Pure.

export const PREFIX = "rmft_";
export const SCOPES = ["read", "import"] as const;
export type Scope = (typeof SCOPES)[number];
export const DEFAULT_MAX_DAYS = 90, LIMIT_MAX_DAYS = 365;

/** The token from an "Authorization: Bearer …" header, if it has the right shape. */
export function bearer(header: string | null): string | null {
  const m = (header ?? "").match(/^Bearer\s+(\S+)\s*$/i);
  return m && new RegExp(`^${PREFIX}[A-Za-z0-9_-]{40,64}$`).test(m[1]) ? m[1] : null;
}

/** "import" implies "read". */
export const allows = (granted: string, need: Scope) => need === "read" ? granted === "read" || granted === "import" : granted === need;

export function createProblem(x: { name: string; scope: string; days: number; maxDays: number; enabled: boolean; active: number }) {
  if (!x.enabled) return "API access is turned off by your administrator.";
  if (!x.name.trim()) return "Name the token after what will use it, such as \"ACAS weekly import\".";
  if (!(SCOPES as readonly string[]).includes(x.scope)) return "Choose read or import.";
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
