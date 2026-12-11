// Pure rules for external assessors' access (c3pao.ts).
import { isDate } from "./accred-core.ts";


/** What is wrong with an assessor's last day of access, or null. Open-ended access is allowed; a past day is not. */
export function assessorProblem(x: { until: string | null; today: string }): string | null {
  if (x.until === null) return null;
  if (!isDate(x.until)) return "Give the last day of access as a date.";
  if (x.until < x.today) return "The last day of access can't be in the past.";
  return null;
}

/** Whether an assignment gives access on the day: not removed, and not past its last day. */
export const accessCurrent = (x: { until: string | null; removed_at: string | null }, today: string) => !x.removed_at && (x.until === null || x.until >= today);
