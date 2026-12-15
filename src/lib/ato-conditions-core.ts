// Terms and conditions of an authorization (SP 800-37 Task R-4): each condition tracked to a due date and closed with
// evidence, or waived by the AO. Pure: the server loads the conditions.
import type { Reminder } from "./reminder-core.ts";

export const CONDITION_STATUSES = ["Open", "Met", "Waived"] as const;
export type Condition = { id: number; text: string; due_date: string | null; owner_id: number | null; status: string; evidence: string; closed_on: string | null };
export type ConditionState = "Met" | "Waived" | "Overdue" | "Due soon" | "Open" | "No due date";

/** Conditions due within this many days are flagged as due soon. */
export const CONDITION_LEAD_DAYS = 14;
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export function conditionState(c: Pick<Condition, "status" | "due_date">, today: string): ConditionState {
  if (c.status === "Met" || c.status === "Waived") return c.status;
  if (!c.due_date) return "No due date";
  if (c.due_date < today) return "Overdue";
  return days(today, c.due_date) <= CONDITION_LEAD_DAYS ? "Due soon" : "Open";
}

export function conditionSummary(cs: Condition[], today: string) {
  const st = cs.map((c) => conditionState(c, today));
  return { total: cs.length, open: st.filter((s) => s !== "Met" && s !== "Waived").length, overdue: st.filter((s) => s === "Overdue").length, soon: st.filter((s) => s === "Due soon").length, met: st.filter((s) => s === "Met").length };
}

/** Each non-empty line of the decision's conditions text, as a condition to track (list markers removed). */
export const splitConditions = (text: string) => text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim()).filter((l) => l.length > 2);

/** Digest items: conditions overdue or due soon, to the ISSM, system owner and AO, and to each condition's owner. */
export function conditionReminders(s: { id: number; name: string }, cs: Condition[], today: string): Reminder[] {
  const out: Reminder[] = [];
  const base = { system_id: s.id, system: s.name, kind: "Authorization" as const, path: `/systems/${s.id}/authorize#conditions` };
  const late = cs.filter((c) => conditionState(c, today) === "Overdue"), soon = cs.filter((c) => conditionState(c, today) === "Due soon");
  const first = (xs: Condition[]) => xs.map((c) => c.due_date!).sort()[0] ?? null; // only called with a non-empty list
  const list = (xs: Condition[]) => xs.slice(0, 2).map((c) => c.text.slice(0, 80)).join("; ") + (xs.length > 2 ? "; ..." : "");
  if (late.length) out.push({ ...base, urgency: "Overdue", due: first(late), roles: ["ISSM", "SO", "AO"], title: `${late.length} condition${late.length === 1 ? "" : "s"} of the authorization past due (earliest ${first(late)}): ${list(late)}` });
  if (soon.length) out.push({ ...base, urgency: "Due soon", due: first(soon), roles: ["ISSM", "SO"], title: `${soon.length} condition${soon.length === 1 ? "" : "s"} of the authorization due by ${soon.map((c) => c.due_date!).sort().pop()}: ${list(soon)}` });
  const owners = new Map<number, Condition[]>();
  for (const c of [...late, ...soon]) if (c.owner_id) owners.set(c.owner_id, [...(owners.get(c.owner_id) ?? []), c]);
  for (const [uid, xs] of owners) out.push({ ...base, urgency: xs.some((c) => c.due_date! < today) ? "Overdue" : "Due soon", due: first(xs), roles: [], users: [uid], title: `Assigned to you: ${xs.length} condition${xs.length === 1 ? "" : "s"} of the authorization (earliest ${first(xs)}).` });
  return out;
}
