// Evidence requests (assessment data calls; CA-2, CA-7): the assessor asks, the system team answers, the assessor
// accepts or returns. Pure.

export const STATUSES = ["Open", "Submitted", "Accepted", "Returned", "Cancelled"] as const;
export type Status = (typeof STATUSES)[number];
export const isOpen = (s: string) => s === "Open" || s === "Returned";

export type Request = { status: string; due_date: string | null; requested_by: number | null; assignee_id: number | null; responded_by: number | null };

export const overdue = (r: Pick<Request, "status" | "due_date">, today: string) => isOpen(r.status) && !!r.due_date && r.due_date < today;

export function createProblem(x: { title: string; due_date: string | null; today: string; assigneeHasRole: boolean }) {
  if (!x.title.trim()) return "Say what evidence is needed.";
  if (x.due_date && x.due_date < x.today) return "The due date is in the past.";
  if (!x.assigneeHasRole) return "Assign the request to someone with a role on this system.";
  return null;
}

/** The system team responds while the request is open or returned, with a written response or at least one file. */
export function respondProblem(r: Request, x: { response: string; files: number }) {
  if (!isOpen(r.status)) return "This request is not waiting for a response.";
  if (!x.response.trim() && !x.files) return "Write a response or attach the evidence.";
  return null;
}

/** The assessor accepts or returns a submission; never their own (assessor independence, CA-2(1)). */
export function reviewProblem(r: Request, userId: number, isAssessor: boolean, accept: boolean, note: string) {
  if (r.status !== "Submitted") return "Only a submitted response can be accepted or returned.";
  if (!isAssessor) return "Only an SCA on this system can review evidence.";
  if (r.responded_by === userId) return "You submitted this evidence, so another assessor must review it.";
  if (!accept && !note.trim()) return "Say what is missing so the team can respond.";
  return null;
}

/** Summary counts for a list of requests. */
export function tally(rows: Request[], today: string) {
  return {
    open: rows.filter((r) => isOpen(r.status)).length,
    overdue: rows.filter((r) => overdue(r, today)).length,
    submitted: rows.filter((r) => r.status === "Submitted").length,
    accepted: rows.filter((r) => r.status === "Accepted").length,
  };
}
