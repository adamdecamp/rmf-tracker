// Comment threads on controls, POA&M items and evidence requests, with @mentions. Pure.

import { isOneOf } from "./guards-core.ts";

export const ENTITIES = ["control", "poam", "evidence", "assessment"] as const;
export type Entity = (typeof ENTITIES)[number];
export const isEntity = (s: string): s is Entity => isOneOf(ENTITIES, s);
export const MAX_BODY = 8000;

// "@name" at the start or after a non-name character, so e-mail addresses are not mentions.
const MENTION = /(^|[^A-Za-z0-9._@-])@([A-Za-z0-9][A-Za-z0-9._-]{0,63})/g;
const trimName = (n: string) => n.replace(/[._-]+$/, "");

/** Usernames mentioned in a comment, lower-cased and de-duplicated, in order of first mention. */
export function parseMentions(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(MENTION)) {
    const n = trimName(m[2] ?? "").toLowerCase();
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

/** Split a comment into text and mention segments; only names in `known` render as mentions. */
export function segments(body: string, known: Set<string>): { t: string; m?: string }[] {
  const out: { t: string; m?: string }[] = [];
  let last = 0;
  for (const m of body.matchAll(MENTION)) {
    const n = trimName(m[2] ?? "");
    if (!known.has(n.toLowerCase())) continue;
    const at = m.index! + (m[1] ?? "").length;
    if (at > last) out.push({ t: body.slice(last, at) });
    out.push({ t: "@" + n, m: n.toLowerCase() });
    last = at + 1 + n.length;
  }
  if (last < body.length) out.push({ t: body.slice(last) });
  return out;
}

export function bodyProblem(body: string) {
  if (!body.trim()) return "Write a comment.";
  if (body.length > MAX_BODY) return `Comments are limited to ${MAX_BODY} characters.`;
  return null;
}

/**
 * Every mention must name an active user who can see the system, so nobody is told about a record they can't open.
 * `who` maps lower-cased usernames to whether that user can view the system.
 */
export function mentionProblem(names: string[], who: Map<string, boolean>) {
  const unknown = names.filter((n) => !who.has(n));
  if (unknown.length) return `No active user named ${unknown.map((n) => "@" + n).join(", ")}.`;
  const blind = names.filter((n) => !who.get(n));
  if (blind.length) return `${blind.map((n) => "@" + n).join(", ")} can't see this system, so can't be mentioned here.`;
  return null;
}

/** The thread's author, or anyone who works the record (editor roles, assessors, the AO), may resolve or reopen it. */
export const canResolve = (x: { userId: number; authorId: number | null; worksRecord: boolean }) => x.userId === x.authorId || x.worksRecord;

/** Only the author may delete a comment; administrators may remove one (moderation). */
export const canDelete = (x: { userId: number; authorId: number | null; isAdmin: boolean }) => x.userId === x.authorId || x.isAdmin;
