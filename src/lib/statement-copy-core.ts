// Reusing implementation statements (SP 800-37 S-4, I-1): starting a system's statements from another system's, or from
// the organization's standard statements, instead of typing them again. Pure: it works out what a copy would do to each
// of the system's controls, which of the ticked controls may still be copied when the form comes back, and the wording.
//
// The rules:
// - Controls are matched by their SP 800-53 identifier, so a Rev. 4 system and a Rev. 5 system can share statements.
//   Parameter values travel only within one revision, where the parameters are the same.
// - Nothing is copied down in classification: the source system's classification may not be higher than the receiving
//   system's (AC-4, information flow enforcement).
// - A statement this system already has is replaced only when that control was ticked for replacement.
// - What was ticked is what gets copied: each ticked control carries a fingerprint of the two statements shown, and a
//   control whose statement has changed on either side since then is left alone.
// - Implementation status, control type, inheritance, tailoring and evidence are never copied: they are facts about the
//   receiving system, not wording.
// - A copied statement says where it came from until someone reviews it for this system.
import { createHash } from "node:crypto";
import { bareId, revOf, revName } from "./rev.ts";
import { classRank } from "./registration-core.ts";
import { skippedText } from "./control-bulk-core.ts";

/** Where statements are copied from: the organization's standard statements, another system, or a Word SSP uploaded to this system. */
export type CopySource = { kind: "org" } | { kind: "ramp" } | { kind: "system"; id: number } | { kind: "file"; id: number };

/** Reads "org", "ramp", "12", "system:12" or "file:3" (the form a control's copy mark is stored in); anything else is null. */
export function parseSource(raw: unknown): CopySource | null {
  const v = typeof raw === "string" ? raw.trim() : "";
  if (v === "org") return { kind: "org" };
  if (v === "ramp") return { kind: "ramp" };
  const f = /^file:([1-9]\d{0,8})$/.exec(v);
  if (f) return { kind: "file", id: Number(f[1]) };
  const m = /^(?:system:)?([1-9]\d{0,8})$/.exec(v);
  return m ? { kind: "system", id: Number(m[1]) } : null;
}
/** The mark stored on a copied statement: "org", "system:12" or "file:3". */
export const sourceTag = (s: CopySource) => (s.kind === "org" || s.kind === "ramp" ? s.kind : `${s.kind}:${s.id}`);
/** The source as the copy page's address and form carry it: "org", "12" or "file:3". */
export const sourceParam = (s: CopySource) => (s.kind === "system" ? String(s.id) : sourceTag(s));
/** What a Word SSP is called as a source. */
export const fileSourceName = (fileName: string) => `the Word file ${fileName}`;

export const ORG_SOURCE_NAME = "the organization's standard statements";
/** RAMP's own statements about itself (ramp-package-core.ts), for the system that is RAMP. */
export const RAMP_SOURCE_NAME = "RAMP's statements about itself";
export const STATEMENT_MAX = 20000;
export const NOTE_MAX = 300;

/**
 * Why statements may not be copied from a system into another, or null. A classification that is not recorded counts
 * as the lowest, so a system without one receives only from systems without one or Unclassified.
 */
export function classificationProblem(from: { name: string; classification: string }, to: { classification: string }): string | null {
  if (classRank(from.classification) <= classRank(to.classification)) return null;
  return `${from.name} is registered as ${from.classification} and this system ${to.classification ? `as ${to.classification}` : "has no classification recorded"}. Statements are not copied from a higher classification to a lower one.${to.classification ? "" : " If this system is at that level too, record its classification in the registration profile first."}`;
}

const norm = (s: string | null | undefined) => (s ?? "").replace(/\r\n?/g, "\n").trim();
/** Whether two statements read the same: line endings and space around the text do not count. */
export const sameText = (a: string | null | undefined, b: string | null | undefined) => norm(a) === norm(b);

/**
 * A system's control as the copy sees it. `params` are the control's parameter ids in the catalog; `provider` names who
 * it is inherited from, and `inherited_from` is that provider when it is a system here.
 */
export type CopyTarget = {
  control_id: string; label: string; title: string; included: number; control_type: string; provider: string; inherited_from?: number | null;
  impl_statement: string; responsible_role: string; param_values: string; params: string[];
};
/**
 * A statement offered by the source, for the control with this id (in the source's own revision). `copied` marks one
 * that is itself a copy nobody has reviewed for the source system yet.
 */
export type CopyFrom = { control_id: string; statement: string; responsible_role?: string; param_values?: string; control_type?: string; provider?: string; copied?: boolean };

/**
 * What copying would do to one control:
 * - fill: the system has no statement and would get the source's
 * - replace: the system has a different statement of its own
 * - same: both read the same already
 * - none: the source has no statement for it
 * - out: the control is tailored out of this system
 */
export type CopyAction = "fill" | "replace" | "same" | "none" | "out";
export type CopyRow = {
  control_id: string; label: string; title: string; action: CopyAction;
  /** The source's statement and this system's. */
  from: string; to: string;
  /** The control the statement is on in the source (another id than control_id when the revisions differ), or null. */
  from_id: string | null;
  /** Sent back with a ticked control: a fingerprint of both statements as shown. */
  key: string;
  /** Something to read before copying, such as a control inherited on one side only; such a control is not ticked for you. */
  caution: string;
  /** What comes along when asked for: the responsible role if this system has none, and parameter values it has not set. */
  role: string; params: Record<string, string>;
};

const values = (json: string | undefined): Record<string, string> => {
  try {
    const o: unknown = JSON.parse(json || "{}");
    if (!o || typeof o !== "object" || Array.isArray(o)) return {};
    return Object.fromEntries(Object.entries(o as Record<string, unknown>).filter(([, v]) => typeof v === "string" && v.trim()).map(([k, v]) => [k, (v as string).trim()]));
  } catch { return {}; }
};

/** The fingerprint a ticked control carries: the two statements exactly as stored when the preview was made. */
export const copyKey = (from: string, to: string) => createHash("sha256").update(JSON.stringify([from, to])).digest("hex").slice(0, 16);

/**
 * Why a statement may not carry over as it is: the control is inherited on one side only, or from someone else; a
 * standard statement was written for the other revision's wording of the control; or the statement is itself a copy
 * that nobody has reviewed in the source. `sourceId` is the source when it is a system: copying from the provider a
 * control is inherited from brings the provider's own statement.
 */
function cautionFor(t: CopyTarget, s: CopyFrom, name: string, sourceId?: number): string {
  const why: string[] = [];
  const here = t.control_type === "Common", there = s.control_type === "Common";
  const mine = t.control_type === "System-Specific" ? "" : t.provider, theirs = s.control_type === "System-Specific" ? "" : s.provider ?? "";
  if (s.control_type === undefined) {
    // The organization's statements have no designation; one written for the other revision's control says so.
    if (revOf(s.control_id) !== revOf(t.control_id)) why.push(`Written for the ${revName(revOf(s.control_id))} control`);
  } else if (t.control_type !== "System-Specific" && sourceId !== undefined && t.inherited_from === sourceId) why.push(`${here ? "Inherited here from" : "Shared here with"} ${name}, and this is ${name}'s own statement as the provider`);
  else if (here && !there) why.push(`Inherited here${mine ? ` from ${mine}` : ""}, not in ${name}`);
  else if (there && !here) why.push(`Inherited in ${name}${theirs ? ` from ${theirs}` : ""}, not here`);
  else if (t.control_type === s.control_type && t.control_type !== "System-Specific" && mine !== theirs)
    why.push(`${here ? "Inherited from" : "Shared with"} ${mine || "an unnamed provider"} here and ${theirs || "an unnamed provider"} in ${name}`);
  if (s.copied) why.push(`${why.length ? "it is" : "Itself"} a copy that nobody has reviewed in ${name} yet`);
  return why.join("; ");
}

/**
 * What a copy would do to each of the system's controls, in the order given. `source` holds the statements on offer (one
 * per control; when both revisions offer one, the system's own revision wins), `name` is how the source is called in
 * the cautions, and `sourceId` is the source system's id when it is a system.
 */
export function planCopy(target: CopyTarget[], source: CopyFrom[], name: string, sourceId?: number): CopyRow[] {
  const offered = new Map<string, CopyFrom[]>();
  for (const s of source) if (norm(s.statement)) offered.set(bareId(s.control_id), [...(offered.get(bareId(s.control_id)) ?? []), s]);
  return target.map((t) => {
    const list = offered.get(bareId(t.control_id)) ?? [];
    const s = list.find((x) => revOf(x.control_id) === revOf(t.control_id)) ?? list[0];
    const row: CopyRow = { control_id: t.control_id, label: t.label, title: t.title, action: "none", from: s?.statement ?? "", to: t.impl_statement ?? "", from_id: s?.control_id ?? null, key: "", caution: "", role: "", params: {} };
    row.key = copyKey(row.from, row.to);
    if (!t.included) return { ...row, action: "out" as const };
    if (!s) return row;
    if (sameText(row.from, row.to)) return { ...row, action: "same" as const };
    row.action = norm(row.to) ? "replace" : "fill";
    row.caution = cautionFor(t, s, name, sourceId);
    if (!(t.responsible_role ?? "").trim() && (s.responsible_role ?? "").trim()) row.role = s.responsible_role!.trim();
    if (revOf(s.control_id) === revOf(t.control_id)) {
      const mine = values(t.param_values), theirs = values(s.param_values);
      for (const id of t.params) if (!mine[id] && theirs[id]) row.params[id] = theirs[id];
    }
    return row;
  });
}

/** How many controls fall under each action. */
export function countActions(rows: CopyRow[]): Record<CopyAction, number> {
  const n: Record<CopyAction, number> = { fill: 0, replace: 0, same: 0, none: 0, out: 0 };
  for (const r of rows) n[r.action]++;
  return n;
}

/** A ticked control as the form sends it: the control's id and the fingerprint shown with it, "ac-2.1:0123456789abcdef". */
export const pickValue = (r: Pick<CopyRow, "control_id" | "key">) => `${r.control_id}:${r.key}`;
const parsePick = (v: string) => { const i = v.lastIndexOf(":"); return i > 0 ? { id: v.slice(0, i), key: v.slice(i + 1) } : { id: v, key: "" }; };

export type CopyOptions = { role: boolean; params: boolean };
export type CopyChange = { control_id: string; label: string; statement: string; replaced: boolean; role: string; params: Record<string, string> };
export type CopyPlan = { apply: CopyChange[]; skipped: { label: string; reason: string }[] };

/**
 * Which of the ticked controls are copied, given the plan as it stands now. `fill` are the controls ticked to receive a
 * statement where the system had none, `replace` those ticked to have their own statement replaced; a control in both
 * counts as ticked for replacement.
 *
 * - A control whose statements no longer match the fingerprint is skipped: someone changed one of them after the
 *   preview was made.
 * - A control ticked only under `fill` never has a statement replaced.
 * - The role and parameter values come along only when asked for, and only where the plan found the system had none.
 */
export function chooseCopies(rows: CopyRow[], fill: string[], replace: string[], opts: CopyOptions): CopyPlan {
  const by = new Map(rows.map((r) => [r.control_id, r]));
  const ticked = new Map<string, { key: string; replace: boolean }>();
  for (const v of fill) { const p = parsePick(v); ticked.set(p.id, { key: p.key, replace: false }); }
  for (const v of replace) { const p = parsePick(v); ticked.set(p.id, { key: p.key, replace: true }); }
  const out: CopyPlan = { apply: [], skipped: [] };
  for (const [id, t] of ticked) {
    const r = by.get(id);
    if (!r) { out.skipped.push({ label: bareId(id).toUpperCase().slice(0, 30), reason: "not selected for this system" }); continue; }
    const skip = (reason: string) => { out.skipped.push({ label: r.label, reason }); };
    if (r.action === "out") skip("tailored out of this system");
    else if (r.key !== t.key) skip("changed since the preview was made");
    else if (r.action === "none") skip("no statement in the source");
    else if (r.action === "same") skip("already the same");
    else if (r.action === "replace" && !t.replace) skip("this system has its own statement");
    else out.apply.push({ control_id: id, label: r.label, statement: r.from, replaced: r.action === "replace", role: opts.role ? r.role : "", params: opts.params ? r.params : {} });
  }
  return out;
}

/** The message shown after a copy: how many were copied, how many of those replaced a statement, and what was skipped. */
export function copyMessage(p: CopyPlan, from: string): string {
  const n = p.apply.length, r = p.apply.filter((a) => a.replaced).length;
  const head = n ? `${n} statement${n === 1 ? "" : "s"} copied from ${from} and marked for review${r ? ` (${r} replaced this system's own)` : ""}.` : "No statements copied.";
  return head + skippedText(p.skipped);
}

/** The start of a statement on one line, for a list. */
export function excerpt(text: string, max = 220): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  return t.length <= max ? t : t.slice(0, max).replace(/\s+\S*$/, "") + "…";
}

/**
 * Other systems' statements for one control, grouped where they read the same: the wording used by the most systems
 * first, then by system name. `limit` caps the groups shown; `more` says how many systems' statements were left out.
 */
export function groupOffers(rows: { id: number; name: string; statement: string }[], limit = 5): { groups: { statement: string; systems: { id: number; name: string }[] }[]; more: number } {
  const by = new Map<string, { statement: string; systems: { id: number; name: string }[] }>();
  for (const r of [...rows].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id)) {
    const k = norm(r.statement);
    if (!k) continue;
    const g = by.get(k) ?? { statement: r.statement, systems: [] };
    g.systems.push({ id: r.id, name: r.name });
    by.set(k, g);
  }
  const all = [...by.values()].sort((a, b) => b.systems.length - a.systems.length || (a.systems[0]?.name ?? "").localeCompare(b.systems[0]?.name ?? ""));
  return { groups: all.slice(0, limit), more: all.slice(limit).reduce((n, g) => n + g.systems.length, 0) };
}

/** What is wrong with a standard statement an administrator entered, or null. A blank statement removes the entry. */
export function orgStatementProblem(statement: string, note: string): string | null {
  if (statement.length > STATEMENT_MAX) return `Statement: keep it to ${STATEMENT_MAX.toLocaleString("en-US")} characters.`;
  if (note.length > NOTE_MAX) return `Note: keep it to ${NOTE_MAX} characters.`;
  return null;
}
