// Tool findings linked to library controls: live context for the people who assess requirements. Pure.
//
// A link says a finding from the integration layer bears on a control (a failed check, an open vulnerability or an
// alert in what the control protects). The finding keeps its own lifecycle: the link shows its current status and
// how recently a source saw it. Nothing here sets an assessment result: an open finding is a reason to look, and the
// absence of findings is never evidence that a requirement is met.

import { isOneOf } from "./guards-core.ts";

export const OPEN_STATUSES = ["Open", "Fixed - pending verification"] as const;
export const STALE_DAYS = 30;

export type LinkedFinding = { status: string; last_seen: string | null; first_seen: string; severity: string | null };

/** How recently a source reported the finding: Stale after 30 days without a sighting, or with no date at all. */
export function freshness(f: { last_seen: string | null; first_seen: string }, today: string, days = STALE_DAYS): "Current" | "Stale" {
  const seen = (f.last_seen ?? f.first_seen ?? "").slice(0, 10);
  if (!seen) return "Stale";
  const cut = new Date(Date.parse(`${today}T00:00:00Z`) - days * 86400000).toISOString().slice(0, 10);
  return seen < cut ? "Stale" : "Current";
}

export const isOpen = (status: string) => isOneOf(OPEN_STATUSES, status);

/** Counts for a control or a requirement, with the reason each matters. */
export function summarize(list: LinkedFinding[], today: string) {
  const open = list.filter((f) => isOpen(f.status));
  const stale = open.filter((f) => freshness(f, today) === "Stale").length;
  const high = open.filter((f) => f.severity === "critical" || f.severity === "high").length;
  return {
    total: list.length, open: open.length, closed: list.length - open.length, stale, high,
    text: list.length === 0 ? "No tool findings linked." : `${open.length} open of ${list.length} linked${high ? `, ${high} critical or high` : ""}${stale ? `, ${stale} open but not reported for over ${STALE_DAYS} days` : ""}.`,
  };
}

/** SP 800-53 identifiers in the app's form (ac-4, ac-4.21) from a control's own text, such as "AC-4" or "AC-4(21)". */
export function cited80053(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\b([A-Z]{2})-(\d{1,2})(?:\((\d{1,2})\))?(?![\d-])/g)) out.add(`${(m[1] ?? "").toLowerCase()}-${Number(m[2])}${m[3] ? `.${Number(m[3])}` : ""}`);
  return [...out];
}

/**
 * Findings worth linking to a control: those whose sources name an SP 800-53 control (directly, or through CCIs)
 * that the control's own title or statement cites. An enhancement also matches its base control. Suggestions only.
 */
export function suggestLinks(cited: string[], findings: { id: number; controls: string[] }[], linked: Set<number>) {
  if (!cited.length) return [];
  const want = new Set(cited), base = (c: string) => c.replace(/\.\d+$/, "");
  return findings.filter((f) => !linked.has(f.id)).map((f) => ({ id: f.id, via: [...new Set(f.controls.filter((c) => want.has(c) || want.has(base(c))))] }))
    .filter((x) => x.via.length).map((x) => ({ ...x, via: x.via.map((c) => c.toUpperCase().replace(/\.(\d+)$/, "($1)")) }));
}
