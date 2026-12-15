// POA&M milestones past their due date on items still being remediated, and milestones planned after the item's own
// scheduled completion (CA-5: the plan of action sets milestones, and they must add up to the item's date). Pure.
import type { Reminder } from "./reminder-core.ts";

const OPEN = ["Open", "Ongoing"];
export type MsRow = { poam_id: number; weakness: string; due_date: string | null; status: string; item_status: string; scheduled_completion: string | null };

/** A milestone not done, due before today, on an open or ongoing item. */
export const msOverdue = (m: MsRow, today: string) => OPEN.includes(m.item_status) && m.status !== "Complete" && !!m.due_date && m.due_date.slice(0, 10) < today;
/** A milestone not done, due after the item's scheduled completion: the item can't finish on its date. */
export const msAfterItem = (m: MsRow) => OPEN.includes(m.item_status) && m.status !== "Complete" && !!m.due_date && !!m.scheduled_completion && m.due_date.slice(0, 10) > m.scheduled_completion.slice(0, 10);

export type MsItem = { poam_id: number; weakness: string; n: number; oldest: string };
export type MsSummary = { overdue: MsItem[]; milestones: number; after: { poam_id: number; weakness: string }[] };

/** Items with overdue milestones (oldest first), how many milestones in all, and items with milestones past their own date. */
export function msSummary(rows: MsRow[], today: string): MsSummary {
  const by = new Map<number, MsItem>(), after = new Map<number, { poam_id: number; weakness: string }>();
  let milestones = 0;
  for (const m of rows) {
    if (msOverdue(m, today)) {
      milestones++;
      const x = by.get(m.poam_id) ?? { poam_id: m.poam_id, weakness: m.weakness, n: 0, oldest: m.due_date!.slice(0, 10) };
      x.n++; if (m.due_date!.slice(0, 10) < x.oldest) x.oldest = m.due_date!.slice(0, 10);
      by.set(m.poam_id, x);
    }
    if (msAfterItem(m) && !after.has(m.poam_id)) after.set(m.poam_id, { poam_id: m.poam_id, weakness: m.weakness });
  }
  return { overdue: [...by.values()].sort((a, b) => a.oldest.localeCompare(b.oldest) || a.poam_id - b.poam_id), milestones, after: [...after.values()] };
}

const label = (x: { poam_id: number; weakness: string }) => `#${x.poam_id} ${x.weakness.slice(0, 60)}`;
const names = (xs: { poam_id: number; weakness: string }[], n: number) => xs.slice(0, n).map(label).join(", ") + (xs.length > n ? `, and ${xs.length - n} more` : "");

/** Sentences for next actions and reminders. */
export function msLines(s: MsSummary, n = 3): string[] {
  const out: string[] = [];
  if (s.overdue.length) out.push(`${s.milestones} POA&M milestone${s.milestones === 1 ? " is" : "s are"} overdue on ${s.overdue.length} open item${s.overdue.length === 1 ? "" : "s"} (${names(s.overdue, n)})`);
  if (s.after.length) out.push(`${s.after.length} open POA&M item${s.after.length === 1 ? " has" : "s have"} a milestone due after the item's scheduled completion (${names(s.after, n)})`);
  return out;
}

/** A digest reminder for the ISSO and ISSM when milestones are overdue. */
export function msReminder(sys: { id: number; name: string }, s: MsSummary): Reminder | null {
  if (!s.overdue.length) return null;
  return {
    system_id: sys.id, system: sys.name, kind: "POA&M", urgency: "Overdue", due: s.overdue[0]?.oldest ?? null, path: `/poam?system=${sys.id}&ms=1`, roles: ["ISSO", "ISSM"],
    title: `${msLines({ ...s, after: [] }, 3)[0]}. Complete them, or replan the milestones and record why.`,
  };
}
