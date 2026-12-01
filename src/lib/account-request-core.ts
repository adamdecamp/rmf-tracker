// Account requests (AC-2): someone without an account asks for one from the sign-in page, acknowledging the rules of
// behavior (PL-4); an administrator approves or denies it, and approval creates the account. Roles on systems are asked for
// afterward through Request access, so their own approval chain (supervisor, then the system's approver) still applies. Pure.

export const USERNAME_RE = /^[A-Za-z0-9._-]{3,64}$/;
export const REQUEST_STATUSES = ["Pending", "Approved", "Denied"] as const;
/** At most this many requests wait at once, so the public form can't flood the queue. */
export const MAX_PENDING = 200;

export type AccountRequestInput = {
  username: string; displayName: string; email: string; organization: string; supervisor: string;
  systemId: number | null; role: string; justification: string; robAck: boolean;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A problem with a request, or null. The password is checked by the caller (the same policy as every account). */
export function requestProblem(x: AccountRequestInput, ctx: { passwordProblem: string | null; passwordsMatch: boolean; usernameTaken: boolean; pending: number; roles: readonly string[] }) {
  if (ctx.pending >= MAX_PENDING) return "Too many account requests are waiting; ask an administrator directly.";
  if (!USERNAME_RE.test(x.username)) return "Choose a username of 3 to 64 letters, digits, dots, dashes or underscores.";
  if (ctx.usernameTaken) return "That username isn't available; choose another.";
  if (!x.displayName.trim()) return "Enter your name.";
  if (!EMAIL.test(x.email.trim())) return "Enter your work email address, so the administrator can confirm who you are.";
  if (!x.organization.trim()) return "Enter your organization or office.";
  if (!x.supervisor.trim()) return "Name your supervisor; the administrator may confirm the request with them.";
  if (x.justification.trim().length < 20) return "Explain why you need an account (at least 20 characters).";
  if (x.role && !ctx.roles.includes(x.role)) return "Choose a role from the list.";
  if (ctx.passwordProblem) return ctx.passwordProblem;
  if (!ctx.passwordsMatch) return "The passwords don't match.";
  if (!x.robAck) return "Read and acknowledge the rules of behavior.";
  return null;
}

/** A reference code the requester keeps to check on the request: unambiguous letters and digits. */
export function referenceCode(bytes: Uint8Array) {
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return [...bytes].slice(0, 10).map((b) => A[b % A.length]).join("").replace(/^(.{5})/, "$1-");
}
