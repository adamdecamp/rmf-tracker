// Accreditation programs as workflows: each program is stages of items, and each item is an automatic check against what RAMP
// already holds, a recorded fact (a date, text, choice or artifact), an attestation, or an internal sign-off. Every item cites
// the official requirement it comes from, so the workflow follows the program's own process rather than RAMP's idea of it.
// A program states its source; nothing here decides an accreditation, which the program's authority grants. Pure.

export type Cite = { id: string; text?: string };
export type FieldKind = "date" | "text" | "choice" | "artifact" | "number";
export type Field = { key: string; label: string; kind: FieldKind; options?: readonly string[]; required?: boolean; placeholder?: string };
export type Check = { ok: boolean; detail: string };
export type Values = Record<string, string>;
export type ItemState = { values: Values; attested: boolean; by: string | null; at: string | null };

export type Item = {
  id: string; title: string; cite: Cite[];
  /** auto: from RAMP's records; record: entered values; attest: someone confirms it; signoff: an approval workflow. */
  kind: "auto" | "record" | "attest" | "signoff";
  fields?: Field[];
  /** A check over the gathered facts and this item's (and others') entered values. Auto items need one; others may add one. */
  check?: (f: Facts, v: (item: string, key: string) => string, today: string) => Check;
  /** Shown only when this holds (for example, only on the Agency path). */
  when?: (f: Facts) => boolean;
  help?: string;
  /** For signoff items: the approval workflow kind. */
  workflow?: string;
  /** Where in RAMP the work for this item is done. */
  link?: (f: Facts) => string;
  /** The date this step must next be done or renewed by (an expiry, the next report), for reminders. */
  due?: (f: Facts, v: (item: string, key: string) => string, today: string) => string | null;
};
export type Stage = { id: string; title: string; summary: string; items: Item[]; when?: (f: Facts) => boolean };
export type Program = {
  id: string; name: string; authority: string; summary: string;
  source: { title: string; url: string; version: string; note?: string };
  /** Whether the program applies to a system (shown on its page); others can still be started by choice. */
  appliesTo: (f: Facts) => boolean;
  /** What makes it apply, shown when nothing does yet. */
  appliesNote: string;
  stages: Stage[];
  /** The outcome field the program's authority sets, recorded in the last stage. */
  outcomes: readonly string[];
  /** Where that decision is recorded, and which outcomes grant the accreditation. */
  decision: { item: string; key: string; granted: readonly string[] };
};

/** Facts about a system that programs' automatic checks read. Gathered on the server; anything absent is undefined. */
export type Facts = Record<string, unknown> & { systemId: number };

export type ItemResult = { item: Item; state: ItemState; status: "done" | "open" | "na"; check: Check | null; due: string | null };
export type StageResult = { stage: Stage; items: ItemResult[]; done: boolean; open: number };

const filled = (it: Item, st: ItemState) => (it.fields ?? []).filter((f) => f.required !== false).every((f) => (st.values[f.key] ?? "").trim());

/**
 * Where a system stands in a program: each applicable item's status, each stage's, and the current stage (the first not done).
 * A record item is done when its required fields are filled and its own check (if any) passes; an attestation when attested;
 * an auto or sign-off item when its check passes.
 */
export function evaluate(p: Program, f0: Facts, states: Record<string, ItemState>, today: string) {
  const empty: ItemState = { values: {}, attested: false, by: null, at: null };
  const f = withEntered(f0, states), v = entered(f);
  const stages: StageResult[] = p.stages.filter((s) => !s.when || s.when(f)).map((stage) => {
    const items = stage.items.filter((it) => !it.when || it.when(f)).map((item): ItemResult => {
      const state = states[item.id] ?? empty;
      const check = item.check ? item.check(f, v, today) : null;
      let ok: boolean;
      if (item.kind === "attest") ok = state.attested && (check?.ok ?? true);
      else if (item.kind === "record") ok = filled(item, state) && (check?.ok ?? true);
      else ok = check?.ok ?? false;
      const due = item.due?.(f, v, today) || null;
      return { item, state, status: ok ? "done" : "open", check, due };
    });
    const open = items.filter((i) => i.status === "open").length;
    return { stage, items, done: open === 0, open };
  });
  const current = stages.find((s) => !s.done) ?? null;
  const outcome = v(p.decision.item, p.decision.key) || null;
  return { outcome, granted: outcome ? p.decision.granted.includes(outcome) : null, stages, current, complete: !current, doneItems: stages.reduce((a, s) => a + s.items.filter((i) => i.status === "done").length, 0), totalItems: stages.reduce((a, s) => a + s.items.length, 0) };
}

/** Facts plus what was entered in the program's own steps, so a step can depend on an earlier choice (a target status, a path). */
export const withEntered = (f: Facts, states: Record<string, ItemState>): Facts => ({ ...f, entered: (item: string, key: string) => (states[item]?.values[key] ?? "").trim() });
/** Reads an entered value from facts made by withEntered (empty when none). */
export const entered = (f: Facts) => (f.entered as ((item: string, key: string) => string) | undefined) ?? (() => "");

/** A real calendar date as YYYY-MM-DD (not 2026-02-31 or 2026-13-01). */
export const isDate = (x: string) => /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x)) && new Date(`${x}T00:00:00Z`).toISOString().slice(0, 10) === x;

/** Problems with entered values: required fields, date and number formats, and choices from their list. */
export function valuesProblem(it: Item, values: Values): string | null {
  for (const f of it.fields ?? []) {
    const x = (values[f.key] ?? "").trim();
    if (!x) continue;
    if (f.kind === "date" && !isDate(x)) return `${f.label}: enter a date.`;
    if (f.kind === "number" && !/^\d+(\.\d+)?$/.test(x)) return `${f.label}: enter a number.`;
    if (f.kind === "choice" && f.options && !f.options.includes(x)) return `${f.label}: choose from the list.`;
    if (f.kind === "artifact" && !/^\d+$/.test(x)) return `${f.label}: choose an artifact.`;
  }
  return null;
}

/** Steps with a due date that has passed or falls within `leadDays`, soonest first. */
export function deadlines(r: { stages: StageResult[] }, today: string, leadDays: number) {
  const horizon = new Date(Date.parse(today) + leadDays * 86400_000).toISOString().slice(0, 10);
  return r.stages.flatMap((s) => s.items.filter((i) => i.due && i.due <= horizon).map((i) => ({ stage: s.stage, item: i.item, due: i.due!, overdue: i.due! < today, check: i.check })))
    .sort((a, b) => a.due.localeCompare(b.due));
}

export const ACCRED_CSV_HEAD = ["Program", "Applies", "Stage", "Step", "Citations", "Kind", "Status", "Detail", "Due", "Recorded by", "Recorded at (UTC)"];
/** One row per step shown, for the accreditation CSV. */
export function accredCsvRows(st: { program: Program; applies: boolean; stages: StageResult[] }): string[][] {
  return st.stages.flatMap((s) => s.items.map((i) => [st.program.name, st.applies ? "Yes" : "No", s.stage.title, i.item.title, i.item.cite.map((c) => c.id).join("; "), i.item.kind,
    i.status === "done" ? "Done" : "Open", i.check?.detail ?? "", i.due ?? "", i.state.by ?? "", i.state.at?.slice(0, 16) ?? ""]));
}

export type AuthRecord = { decision: string; decision_date: string; termination_date: string | null };
/**
 * A program's decision step against RAMP's own authorization record (the Authorize step): the latest decision there must be
 * one this step's decision corresponds to, on the same date. Null when they agree, or when either is not recorded yet.
 */
export function vsAuthorization(f: Facts, recorded: string, date: string, corresponds: readonly string[]): Check | null {
  const a = f.lastAuthorization as AuthRecord | null | undefined;
  if (!a) return recorded ? { ok: false, detail: `Also record the decision on the Authorize step, so RAMP's authorization record matches (${corresponds.join(" or ")} on ${date}).` } : null;
  if (!recorded) return { ok: false, detail: `RAMP's Authorize step records ${a.decision} on ${a.decision_date.slice(0, 10)}; record it here too.` };
  if (!corresponds.includes(a.decision) || a.decision_date.slice(0, 10) !== date) return { ok: false, detail: `This differs from RAMP's authorization record (${a.decision} on ${a.decision_date.slice(0, 10)}); correct whichever is wrong.` };
  return null;
}

/** An item's entered values as "Label: value" text, with artifacts named by the given lookup. */
export function valuesText(it: Item, values: Values, artifact: (id: string) => string = (id) => `artifact #${id}`): string {
  return (it.fields ?? []).filter((f) => (values[f.key] ?? "").trim()).map((f) => `${f.label}: ${f.kind === "artifact" ? artifact(values[f.key] ?? "") : values[f.key]}`).join("; ");
}

/** The offering's entry in the loaded FedRAMP Marketplace data (registration's FedRAMP ID), when there is one. */
export type MktFact = { id: string; status: string; impact: string; authType: string; asOf: string | null };
export const mktFact = (f: Facts) => (f.mkt as MktFact | null | undefined) ?? null;
/** "FedRAMP Authorized" and so on as the short status TX-RAMP and GovRAMP name; LI-SaaS kept apart. */
export function mktShort(m: MktFact): "Authorized" | "Authorized (LI-SaaS)" | "Ready" | "In Process" | null {
  if (m.status === "FedRAMP Authorized") return /li-saas/i.test(m.impact) ? "Authorized (LI-SaaS)" : "Authorized";
  if (m.status === "FedRAMP Ready") return "Ready";
  if (m.status === "FedRAMP In Process") return "In Process";
  return null;
}
/** The Marketplace impact level as Low, Moderate or High (LI-SaaS and 20x Low are Low), or null if it can't be read. */
export function mktLevelOf(m: MktFact): "Low" | "Moderate" | "High" | null {
  const i = m.impact.replace(/^20x\s+/i, "").trim().toLowerCase();
  return i === "low" || i === "li-saas" ? "Low" : i === "moderate" ? "Moderate" : i === "high" ? "High" : null;
}
const of = (m: MktFact) => (m.asOf ? ` (Marketplace data of ${m.asOf.slice(0, 10)})` : "");
export const mktSays = (m: MktFact) => `The loaded Marketplace data lists ${m.id} as "${m.status}"${m.impact ? ` at ${m.impact}` : ""}${m.authType ? `, ${m.authType}` : ""}${of(m)}.`;

/** A sign-off step's check: the latest internal approval workflow of that kind on the system (facts.signoffs). */
export function signoffCheck(f: Facts, kind: string): Check {
  const st = ((f.signoffs as Record<string, string | null> | undefined) ?? {})[kind] ?? null;
  return st === "Approved" ? { ok: true, detail: "Approved." } : { ok: false, detail: st === "In Review" ? "In review." : st === "Returned" ? "Returned; correct it and submit again on this page." : "Submit it for internal approval on this page." };
}

/** How a program's standing reads in one word or phrase: the recorded decision, otherwise Complete or the current stage. */
export function standing(r: { outcome: string | null; granted: boolean | null; complete: boolean; current: { stage: Stage } | null }): { text: string; tone: "ok" | "bad" | "info" } {
  if (r.outcome) return { text: r.outcome, tone: r.granted ? "ok" : "bad" };
  return r.complete ? { text: "Complete", tone: "ok" } : { text: `Now: ${r.current!.stage.title}`, tone: "info" };
}

/* ---------- Date helpers the programs share ---------- */

export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400_000);
export function addMonthsIso(date: string, months: number) {
  const [y = NaN, m = NaN, d = NaN] = date.slice(0, 10).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
}
/** Whether `date` falls within `months` before `ref` (inclusive), as a check. */
export function withinMonths(date: string, ref: string, months: number, what: string): Check {
  if (!date) return { ok: false, detail: `Record when ${what}.` };
  if (date > ref) return { ok: false, detail: `${what} on ${date}: after ${ref}; check the date.` };
  const ok = date <= ref && addMonthsIso(date, months) >= ref;
  return { ok, detail: ok ? `${what} on ${date}, within ${months} months.` : `${what} on ${date}: more than ${months} months before ${ref}.` };
}
