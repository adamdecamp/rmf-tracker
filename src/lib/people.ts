// Choosing a person in a form. Up to PICKER_SELECT_MAX accounts a form shows a plain list; past that (a large
// organization's thousands of accounts) it shows a text box with suggestions instead, sent as `<field>__who`, so a page
// doesn't carry every account once for each form on it. The server turns what was typed back into the account's id.
import { get } from "./db.ts";

export const PICKER_SELECT_MAX = 300;
export const WHO = "__who";
export const WAS = "__was";

/** The username in what was typed: "Name (username)" as a suggestion reads, or the bare username. */
export function typedUsername(text: string): string {
  const t = text.trim();
  return (/\(([^()]+)\)\s*$/.exec(t)?.[1] ?? t).trim();
}

/**
 * The id of the account typed into a person box, 0 when it was left empty. Only an active account matches, unless it is
 * the one the form already held (`<field>__was`), so saving a form unchanged keeps a disabled owner. Names that match no
 * account are refused rather than taken as "no one".
 */
export function personFromForm(fd: FormData, field: string): number {
  const text = String(fd.get(field + WHO) ?? "").trim();
  if (!text) return 0;
  const was = Number(fd.get(field + WAS)) || 0;
  const name = typedUsername(text);
  const hit = get<{ id: number }>("SELECT id FROM users WHERE username = ? COLLATE NOCASE AND (active = 1 OR id = ?)", name, was)
    ?? get<{ id: number }>("SELECT id FROM users WHERE display_name = ? COLLATE NOCASE AND active = 1 AND (SELECT COUNT(*) FROM users WHERE display_name = ? COLLATE NOCASE AND active = 1) = 1", text, text);
  if (!hit) throw new Error(`No active account "${text}". Type a username, or choose one of the suggestions.`);
  return hit.id;
}
