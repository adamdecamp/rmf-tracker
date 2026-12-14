import type { User } from "./auth";
import { myQueue } from "./systems";
import { closuresWaitingOn } from "./sod";
import { changesWaitingOn } from "./changes";
import { evidenceWaitingOn } from "./evidence";
import { mentionsFor } from "./comments";
import { accessWaitingOn } from "./access";
import { libraryWaitingOn } from "./lib-evidence";
import { assessmentsToReview } from "./profile-assess";
import { myWork } from "./assign";

/** What the Inbox badge counts: reviews waiting on a role the person holds, and owned work needing attention now. */
export function inboxCount(u: User) {
  const ev = evidenceWaitingOn(u), a = accessWaitingOn(u), l = libraryWaitingOn(u);
  const reviews = myQueue(u.id, !!u.is_admin).length + closuresWaitingOn(u).length + changesWaitingOn(u).length + ev.toAnswer.length + ev.toReview.length
    + mentionsFor(u).length + a.asSupervisor.length + a.asApprover.length + (u.is_admin ? l.mappings.length + l.evidence.length : 0) + assessmentsToReview(u).length;
  const mine = myWork(u).attention;
  return { reviews, mine, total: reviews + mine };
}
