// Organization policy and procedure library: the documents behind each family's "-1" control (AC-1, AT-1, ...),
// with approval and periodic review. Pure.

import { isOneOf } from "./guards-core.ts";

export const KINDS = ["Policy", "Procedure", "Policy and procedures"] as const;
export type Kind = (typeof KINDS)[number];
export const STATUSES = ["Draft", "Approved", "Retired"] as const;
export const DUE_SOON_DAYS = 60;

export type Doc = {
  id: number; family: string; kind: string; title: string; status: string;
  approved_date: string | null; last_review: string | null; review_months: number;
};

/** "ac" for "ac-1" or "r4_ac-1"; null when the control is not a family's -1 control. */
export function familyOfDashOne(controlId: string) {
  const m = controlId.replace(/^r4_/, "").match(/^([a-z]{2})-1$/);
  return m ? m[1] : null;
}

export function addMonths(date: string, months: number) {
  const [y = NaN, m = NaN, d = NaN] = date.slice(0, 10).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}

export type State = "Current" | "Review due soon" | "Review overdue" | "Draft" | "Retired";
/** Approved documents are reviewed every `review_months` from the later of approval and the last review. */
export function docState(d: Doc, today: string): { state: State; next: string | null } {
  if (d.status === "Retired") return { state: "Retired", next: null };
  if (d.status !== "Approved" || !d.approved_date) return { state: "Draft", next: null };
  const from = d.last_review && d.last_review > d.approved_date ? d.last_review : d.approved_date;
  const next = addMonths(from, d.review_months);
  if (next < today) return { state: "Review overdue", next };
  const soon = Math.round((Date.parse(next) - Date.parse(today)) / 86400000) <= DUE_SOON_DAYS;
  return { state: soon ? "Review due soon" : "Current", next };
}

const usable = (s: State) => s === "Current" || s === "Review due soon";

export type Coverage<D extends Doc = Doc> = { family: string; policy: D[]; procedure: D[]; state: "Covered" | "Review overdue" | "Missing policy" | "Missing procedures" | "Missing both" | "Drafts only"; detail: string };

/** Whether a family has an approved, in-date policy and procedures (one combined document may cover both). */
export function coverage<D extends Doc>(family: string, docs: D[], today: string): Coverage<D> {
  const mine = docs.filter((d) => d.family === family && d.status !== "Retired");
  const policy = mine.filter((d) => d.kind === "Policy" || d.kind === "Policy and procedures");
  const procedure = mine.filter((d) => d.kind === "Procedure" || d.kind === "Policy and procedures");
  // For each side: in date, approved but overdue, draft only, or nothing.
  const side = (xs: D[]) => xs.some((d) => usable(docState(d, today).state)) ? "ok" : xs.some((d) => d.status === "Approved") ? "overdue" : xs.length ? "draft" : "none";
  const p = side(policy), q = side(procedure);
  const out = (state: Coverage["state"], detail: string): Coverage<D> => ({ family, policy, procedure, state, detail });
  if (p === "ok" && q === "ok") return out("Covered", "Approved policy and procedures are in date.");
  if (!mine.length) return out("Missing both", "No policy or procedures on file.");
  if (p === "draft" && q === "draft") return out("Drafts only", "The documents are drafts; none is approved.");
  if (p === "none" || p === "draft") return out("Missing policy", p === "draft" ? "The policy is still a draft." : "No policy on file.");
  if (q === "none" || q === "draft") return out("Missing procedures", q === "draft" ? "The procedures are still a draft." : "No procedures on file.");
  return out("Review overdue", "An approved document is past its review date.");
}

/** Suggested assessment result for a family's -1 control. */
export function dashOneResult(c: Coverage, label: string) {
  if (c.state === "Covered") return { result: "Satisfied" as const, finding: "" };
  return { result: "Other Than Satisfied" as const, finding: `${label}: ${c.detail}` };
}

export function docProblem(x: { family: string; kind: string; title: string; status: string; approved_date: string | null; review_months: number; last_review: string | null }, families: string[], today: string) {
  if (!families.includes(x.family)) return "Choose a control family.";
  if (!isOneOf(KINDS, x.kind)) return "Choose a document type.";
  if (!x.title.trim()) return "Give the document a title.";
  if (!isOneOf(STATUSES, x.status)) return "Unknown status.";
  if (x.status === "Approved" && !x.approved_date) return "Enter the approval date for an approved document.";
  if (x.approved_date && x.approved_date > today) return "The approval date is in the future.";
  if (x.last_review && x.approved_date && x.last_review < x.approved_date) return "The last review is before the approval date.";
  if (!Number.isInteger(x.review_months) || x.review_months < 1 || x.review_months > 60) return "Review every 1 to 60 months.";
  return null;
}
