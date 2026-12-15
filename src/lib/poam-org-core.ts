// Organization-wide POA&M view: filters, aging and roll-ups across every system a person can see. Pure.
import { isOneOf } from "./guards-core.ts";
import { beyondTimeline, type Timelines } from "./remediation-core.ts";
import { poamAcceptance, acceptanceNeedsAction } from "./poam-accept-core.ts";

export const SEV_ORDER = ["Very High", "High", "Moderate", "Low", "Very Low"] as const;
export const OPEN = ["Open", "Ongoing"];
export const isOpen = (s: string) => OPEN.includes(s);

export type Item = {
  id: number; system_id: number; system: string; acronym: string | null; control: string | null; weakness: string; severity: string; status: string; source: string;
  poc: string; scheduled_completion: string | null; created_at: string; completed_at: string | null; milestones: number; milestones_done: number; milestones_overdue?: number; acceptance_expires?: string | null;
};

export type Filter = { status: "open" | "accepted" | "closed" | "all"; minSeverity: string; source: string; overdue: boolean; beyond: boolean; acceptance: boolean; msOverdue: boolean; dueWithin: number | null; q: string; system: number | null; sort: "due" | "severity" | "age" | "system" };
export const DEFAULT_FILTER: Filter = { status: "open", minSeverity: "", source: "", overdue: false, beyond: false, acceptance: false, msOverdue: false, dueWithin: null, q: "", system: null, sort: "due" };

const sevRank = (s: string) => { const i = (SEV_ORDER as readonly string[]).indexOf(s); return i < 0 ? SEV_ORDER.length : i; };
const days = (a: string, b: string) => Math.floor((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000);
export const late = (i: Item, today: string) => isOpen(i.status) && !!i.scheduled_completion && i.scheduled_completion < today;
export const age = (i: Item, today: string) => days(i.created_at, i.completed_at && !isOpen(i.status) ? i.completed_at : today);

/** Read the filter from query parameters, ignoring anything unexpected. */
export function readFilter(sp: Record<string, string | undefined>): Filter {
  const status = (["open", "accepted", "closed", "all"] as const).find((s) => s === sp.status) ?? "open";
  const sort = (["due", "severity", "age", "system"] as const).find((s) => s === sp.sort) ?? "due";
  const due = Number(sp.due);
  return {
    status, sort, minSeverity: isOneOf(SEV_ORDER, sp.sev ?? "") ? sp.sev! : "", source: (sp.source ?? "").slice(0, 100),
    overdue: sp.overdue === "1", beyond: sp.beyond === "1", acceptance: sp.acc === "1", msOverdue: sp.ms === "1", dueWithin: [30, 60, 90].includes(due) ? due : null, q: (sp.q ?? "").trim().slice(0, 100), system: Number(sp.system) || null,
  };
}

/** Items scheduled past the remediation timeline for their severity are kept only when `t` is given (`f.beyond`). */
export function applyFilter(items: Item[], f: Filter, today: string, t?: Timelines): Item[] {
  const q = f.q.toLowerCase();
  const out = items.filter((i) => {
    if (f.status === "open" && !isOpen(i.status)) return false;
    if (f.status === "accepted" && i.status !== "Risk Accepted") return false;
    if (f.status === "closed" && !["Completed", "Closed"].includes(i.status)) return false;
    if (f.minSeverity && sevRank(i.severity) > sevRank(f.minSeverity)) return false;
    if (f.source && i.source !== f.source) return false;
    if (f.system && i.system_id !== f.system) return false;
    if (f.overdue && !late(i, today)) return false;
    if (f.beyond && t && !beyondTimeline(i, t)) return false;
    if (f.acceptance && !acceptanceNeedsAction(poamAcceptance(i, today))) return false;
    if (f.msOverdue && !(isOpen(i.status) && (i.milestones_overdue ?? 0) > 0)) return false;
    if (f.dueWithin != null && !(isOpen(i.status) && i.scheduled_completion && i.scheduled_completion >= today && days(today, i.scheduled_completion) <= f.dueWithin)) return false;
    if (q && !`${i.weakness} ${i.control ?? ""} ${i.poc} ${i.system} ${i.acronym ?? ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const by: Record<Filter["sort"], (a: Item, b: Item) => number> = {
    due: (a, b) => (a.scheduled_completion ?? "9999").localeCompare(b.scheduled_completion ?? "9999") || sevRank(a.severity) - sevRank(b.severity),
    severity: (a, b) => sevRank(a.severity) - sevRank(b.severity) || (a.scheduled_completion ?? "9999").localeCompare(b.scheduled_completion ?? "9999"),
    age: (a, b) => a.created_at.localeCompare(b.created_at),
    system: (a, b) => a.system.localeCompare(b.system) || sevRank(a.severity) - sevRank(b.severity),
  };
  return out.sort(by[f.sort]);
}

export const BUCKETS = [{ label: "0–30 days", max: 30 }, { label: "31–90", max: 90 }, { label: "91–180", max: 180 }, { label: "181–365", max: 365 }, { label: "Over a year", max: Infinity }];

/** Headline numbers over open items, and how long they have been open. */
export function summarize(items: Item[], today: string, t?: Timelines) {
  const open = items.filter((i) => isOpen(i.status));
  const ages = open.map((i) => age(i, today)).sort((a, b) => a - b);
  return {
    open: open.length, late: open.filter((i) => late(i, today)).length, high: open.filter((i) => sevRank(i.severity) <= 1).length,
    accepted: items.filter((i) => i.status === "Risk Accepted").length,
    acceptanceAction: items.filter((i) => acceptanceNeedsAction(poamAcceptance(i, today))).length,
    dueIn30: open.filter((i) => i.scheduled_completion && i.scheduled_completion >= today && days(today, i.scheduled_completion) <= 30).length,
    noMilestones: open.filter((i) => !i.milestones).length,
    msOverdue: open.filter((i) => (i.milestones_overdue ?? 0) > 0).length,
    beyond: t ? open.filter((i) => beyondTimeline(i, t)).length : 0,
    medianAge: ages.length ? ages[Math.floor((ages.length - 1) / 2)] : null, oldest: ages.length ? ages[ages.length - 1] : null,
    aging: BUCKETS.map((b, k) => ({ label: b.label, n: ages.filter((a) => a <= b.max && (k === 0 || a > BUCKETS[k - 1].max)).length })),
  };
}

/** Per-system counts of open, late and high items, worst first. */
export function bySystem(items: Item[], today: string) {
  const m = new Map<number, { system_id: number; system: string; acronym: string | null; open: number; late: number; high: number }>();
  for (const i of items) {
    if (!isOpen(i.status)) continue;
    const r = m.get(i.system_id) ?? { system_id: i.system_id, system: i.system, acronym: i.acronym, open: 0, late: 0, high: 0 };
    r.open++; if (late(i, today)) r.late++; if (sevRank(i.severity) <= 1) r.high++;
    m.set(i.system_id, r);
  }
  return [...m.values()].sort((a, b) => b.late - a.late || b.high - a.high || b.open - a.open || a.system.localeCompare(b.system));
}

export const CSV_HEAD = ["System", "Acronym", "POA&M ID", "Control", "Weakness", "Severity", "Status", "Source", "POC", "Scheduled Completion", "Late", "Days Open", "Milestones", "Milestones Done", "Created", "Completed", "Days Beyond Remediation Timeline", "Risk Acceptance Expires", "Risk Acceptance State", "Milestones Overdue"];
export const csvRow = (i: Item, today: string, t?: Timelines) => [i.system, i.acronym ?? "", i.id, i.control ?? "", i.weakness, i.severity, i.status, i.source, i.poc, i.scheduled_completion ?? "", late(i, today) ? "Yes" : "", age(i, today), i.milestones, i.milestones_done, i.created_at.slice(0, 10), i.completed_at?.slice(0, 10) ?? "", (t && beyondTimeline(i, t)) ?? "", i.status === "Risk Accepted" ? i.acceptance_expires ?? "" : "", poamAcceptance(i, today) ?? "", isOpen(i.status) ? i.milestones_overdue ?? 0 : ""];

/**
 * One system's POA&M figures for the security metrics (and so for posture reports): open items rated High or Very High
 * and those of them past scheduled completion; open items more than a year old; items risk accepted; and, over items
 * completed or closed in the last 12 months that had a scheduled completion, those finished by it; risk acceptances expired or with no expiry; and, given the
 * remediation timelines, open items scheduled past the timeline for their severity.
 */
export type PoamFacts = { highOpen: number; highLate: number; overYear: number; accepted: number; finished: number; finishedOnTime: number; acceptLapsed: number; beyond?: number; msOverdue: number };
export function poamFacts(rows: { severity: string; status: string; scheduled_completion: string | null; created_at: string; completed_at: string | null; acceptance_expires?: string | null; ms_overdue?: number }[], today: string, t?: Timelines): PoamFacts {
  const yearAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10);
  const open = rows.filter((r) => isOpen(r.status)), high = open.filter((r) => r.severity === "High" || r.severity === "Very High");
  const isLate = (r: { scheduled_completion: string | null }) => !!r.scheduled_completion && r.scheduled_completion < today;
  const done = rows.filter((r) => (r.status === "Completed" || r.status === "Closed") && r.completed_at && r.completed_at.slice(0, 10) >= yearAgo && r.scheduled_completion);
  return {
    highOpen: high.length, highLate: high.filter(isLate).length, overYear: open.filter((r) => r.created_at.slice(0, 10) < yearAgo).length,
    accepted: rows.filter((r) => r.status === "Risk Accepted").length,
    acceptLapsed: rows.filter((r) => { const a = poamAcceptance(r, today); return a === "Expired" || a === "No expiry"; }).length,
    msOverdue: open.filter((r) => (r.ms_overdue ?? 0) > 0).length,
    finished: done.length, finishedOnTime: done.filter((r) => r.completed_at!.slice(0, 10) <= r.scheduled_completion!).length,
    ...(t ? { beyond: open.filter((r) => beyondTimeline(r, t)).length } : {}),
  };
}
