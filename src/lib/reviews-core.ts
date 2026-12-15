// Recurring security and privacy activities (annual tests, reviews, training) and when each is due.
// Pure logic. Frequencies are organization-defined in SP 800-53; the defaults below follow the common
// "at least annually" practice and are editable per system.

export type Template = { key: string; title: string; control: string; months: number; owner: string; basis: string };

export const TEMPLATES: Template[] = [
  { key: "ca-2", title: "Annual security control assessment", control: "ca-2", months: 12, owner: "SCA", basis: "FISMA annual assessment; SP 800-53 CA-2; DoDI 8510.01 continuous monitoring" },
  { key: "pl-2", title: "System security and privacy plan review", control: "pl-2", months: 12, owner: "ISSO", basis: "SP 800-53 PL-2(d): review the plans at an organization-defined frequency" },
  { key: "ra-3", title: "Risk assessment review", control: "ra-3", months: 12, owner: "ISSM", basis: "SP 800-53 RA-3(d)" },
  { key: "cp-2", title: "Contingency plan review", control: "cp-2", months: 12, owner: "SO", basis: "SP 800-53 CP-2(d)" },
  { key: "cp-4", title: "Contingency plan test or exercise", control: "cp-4", months: 12, owner: "SO", basis: "SP 800-53 CP-4(a); FISMA annual contingency plan testing" },
  { key: "cp-9", title: "Backup restoration test", control: "cp-9.1", months: 12, owner: "ISSO", basis: "SP 800-53 CP-9(1)" },
  { key: "ca-8", title: "Penetration test", control: "ca-8", months: 12, owner: "ISSM", basis: "SP 800-53 CA-8; FedRAMP annual penetration test" },
  { key: "ir-3", title: "Incident response test or exercise", control: "ir-3", months: 12, owner: "ISSM", basis: "SP 800-53 IR-3" },
  { key: "ir-8", title: "Incident response plan review", control: "ir-8", months: 12, owner: "ISSM", basis: "SP 800-53 IR-8(b)" },
  { key: "cm-2", title: "Baseline configuration review", control: "cm-2", months: 12, owner: "ISSO", basis: "SP 800-53 CM-2(b)" },
  { key: "ac-2", title: "Account review", control: "ac-2", months: 12, owner: "ISSO", basis: "SP 800-53 AC-2(j): review accounts for compliance with account management requirements" },
  { key: "at-2", title: "Security and privacy awareness training completion check", control: "at-2", months: 12, owner: "ISSM", basis: "SP 800-53 AT-2; DoD Cyber Awareness Challenge (annual)" },
  { key: "at-3", title: "Role-based training completion check", control: "at-3", months: 12, owner: "ISSM", basis: "SP 800-53 AT-3; DoD 8140 workforce qualification" },
  { key: "ca-7", title: "Continuous monitoring strategy review", control: "ca-7", months: 12, owner: "ISSM", basis: "SP 800-53 CA-7; SP 800-137" },
  { key: "au-6", title: "Audit record review and analysis", control: "au-6", months: 1, owner: "ISSO", basis: "SP 800-53 AU-6(a): review and analyze audit records at an organization-defined frequency for inappropriate or unusual activity; set the frequency your policy requires" },
  { key: "ac-6.7", title: "Review of user privileges", control: "ac-6.7", months: 12, owner: "ISSM", basis: "SP 800-53 AC-6(7): review the privileges assigned to organization-defined roles or classes of users to validate the need for them" },
  { key: "pe-2", title: "Physical access authorization list review", control: "pe-2", months: 12, owner: "ISSO", basis: "SP 800-53 PE-2(c): review the list of individuals with authorized facility access" },
  { key: "pe-8", title: "Visitor access records review", control: "pe-8", months: 3, owner: "ISSO", basis: "SP 800-53 PE-8(b): review visitor access records at an organization-defined frequency" },
  { key: "cm-8", title: "System component inventory review", control: "cm-8", months: 12, owner: "ISSO", basis: "SP 800-53 CM-8(b): review and update the system component inventory" },
  { key: "pl-4", title: "Rules of behavior review", control: "pl-4", months: 12, owner: "ISSM", basis: "SP 800-53 PL-4(c): review and update the rules of behavior" },
  { key: "sr-2", title: "Supply chain risk management plan review", control: "sr-2", months: 12, owner: "ISSM", basis: "SP 800-53 SR-2(b): review and update the supply chain risk management plan" },
];

export const OUTCOMES = ["Completed", "Completed with findings", "Not completed"] as const;
export type ReviewRow = { id: number; title: string; control_id: string | null; months: number; owner_role: string; last_done: string | null; first_due: string | null; active: number };
export type ReviewState = "Overdue" | "Due soon" | "Current" | "Paused";
export const DUE_SOON_DAYS = 30;

/** Add months to a YYYY-MM-DD date, clamping to the end of shorter months (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(date: string, months: number) {
  const [y = NaN, m = NaN, d = NaN] = date.slice(0, 10).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Next due date: frequency after the last time it was done, else the first due date, else today (never done). */
export const nextDue = (r: Pick<ReviewRow, "last_done" | "first_due" | "months">, today: string) => (r.last_done ? addMonths(r.last_done, r.months) : r.first_due ?? today);

export function reviewState(r: ReviewRow, today: string): { state: ReviewState; due: string; days: number } {
  const due = nextDue(r, today), d = days(today, due);
  if (!r.active) return { state: "Paused", due, days: d };
  return { state: d < 0 || (!r.last_done && !r.first_due) ? "Overdue" : d <= DUE_SOON_DAYS ? "Due soon" : "Current", due, days: d };
}

/** Templates whose control is selected in the system and that are not already tracked. */
export function suggestedTemplates(selected: Set<string>, tracked: Set<string>) {
  return TEMPLATES.filter((t) => !tracked.has(t.key) && (selected.has(t.control) || selected.has(t.control.split(".")[0] ?? "")));
}

export type ControlResult = { control: string; result: "Satisfied" | "Other Than Satisfied"; evidence: string; finding: string };

/** For a control's page: whether its recurring activity is current. */
export function controlCadence(r: ReviewRow, last: { done_on: string; outcome: string } | null, today: string): ControlResult {
  const s = reviewState(r, today);
  const ok = s.state !== "Overdue" && last?.outcome !== "Not completed";
  return {
    control: r.control_id ?? "",
    result: ok ? "Satisfied" : "Other Than Satisfied",
    evidence: last ? `${r.title}: last ${last.outcome.toLowerCase()} ${last.done_on}; next due ${s.due} (every ${r.months} month${r.months === 1 ? "" : "s"}).` : `${r.title}: no record of it being done.`,
    finding: ok ? "" : s.state === "Overdue" ? `${r.title} is overdue (due ${s.due}).` : `${r.title} was not completed on ${last!.done_on}.`,
  };
}

/* ---------- Across systems ---------- */

export const REVIEW_FILTERS = [["attention", "Need attention"], ["overdue", "Overdue"], ["soon", "Due soon"], ["missed", "Last not completed"], ["all", "All"]] as const;
export type ReviewFilter = (typeof REVIEW_FILTERS)[number][0];
export const reviewFilterOf = (v: string | null | undefined): ReviewFilter => (REVIEW_FILTERS.some(([k]) => k === v) ? v as ReviewFilter : "attention");

export type AcrossRow = { state: ReviewState; lastOutcome: string | null };
/** Need attention: overdue, due soon, or last recorded as not completed. */
export function reviewMatches(r: AcrossRow, f: ReviewFilter): boolean {
  if (f === "all") return true;
  if (f === "overdue") return r.state === "Overdue";
  if (f === "soon") return r.state === "Due soon";
  if (f === "missed") return r.lastOutcome === "Not completed";
  return r.state === "Overdue" || r.state === "Due soon" || r.lastOutcome === "Not completed";
}

/** The activity a review is an instance of: its template, else "custom" (one the system added itself). */
export const activityOf = (r: { template_key: string | null }) => (r.template_key && TEMPLATES.some((t) => t.key === r.template_key) ? r.template_key : "custom");
export const activityName = (key: string) => (key === "custom" ? "Added by the system" : TEMPLATES.find((t) => t.key === key)?.title ?? key);

/** Per activity: on how many systems it is tracked, overdue and due soon. Template order, then the system-added ones. */
export function byActivity(rows: (AcrossRow & { template_key: string | null })[]) {
  const m = new Map<string, { tracked: number; overdue: number; soon: number }>();
  for (const r of rows) {
    const k = activityOf(r), x = m.get(k) ?? { tracked: 0, overdue: 0, soon: 0 };
    x.tracked++; if (r.state === "Overdue") x.overdue++; if (r.state === "Due soon") x.soon++;
    m.set(k, x);
  }
  const order = [...TEMPLATES.map((t) => t.key), "custom"];
  return [...m.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([key, x]) => ({ key, name: activityName(key), ...x }));
}

export const REVIEW_CSV_HEAD = ["Activity", "Control", "Every (months)", "Owner role", "State", "Due", "Last done", "Last outcome"];
