import "server-only";
import { all, getSetting } from "./db";
import { type User } from "./auth";
import { sealedPassedOn, requireSigned, trustedKeyMap, signatureState } from "./posture-report";
import { passedOnProblem, PASSED_ON_FORMAT, type PassedOnFile, type PostureSignature } from "./posture-report-core";
import { applyPassedOnDirectives, canManageDirectives, directiveManagerIds, passOnRow, PASS_ON_HEAD, type Directive } from "./directives";
import { receivedNotice } from "./directives-core";
import { notifyUsers } from "./notify";

/**
 * Directives passed on to the organizations below, as their RAMP reads them: through the API on connected networks, or
 * as a file carried across on air-gapped ones. Sealed with a checksum and signed with this installation's key when one is
 * set; with the whole list, those passed on and closed here in the last year go too, so the closure reaches below.
 */
export function passedOnFile(list: Directive[], withClosed: boolean): PassedOnFile {
  const closed = withClosed ? all<{ number: string; closed_at: string | null; closed_note: string }>("SELECT number, closed_at, closed_note FROM directives WHERE status = 'Closed' AND passed_on_at IS NOT NULL AND COALESCE(closed_at, updated_at, created_at) >= datetime('now', '-365 days') ORDER BY number LIMIT 2000") : [];
  return sealedPassedOn({ format: PASSED_ON_FORMAT, version: 1, organization: getSetting("org_name") || "Unnamed organization", as_of: new Date().toISOString(),
    classification: getSetting("classification_banner") || "", head: PASS_ON_HEAD, rows: list.map(passOnRow),
    closed: closed.map((d) => ({ number: d.number, closed_at: d.closed_at, note: d.closed_note.slice(0, 500) })) });
}

export type PassedOnBody = { head: string[]; rows: string[][]; organization?: unknown; signature?: PostureSignature; closed?: { number: string; closed_at?: string | null; note?: string }[] };
/** The organization that passed the directives on, as it names itself. */
export const passedOnOrg = (b: PassedOnBody, fallback: string) => (typeof b.organization === "string" && b.organization.trim() ? b.organization.trim() : fallback);

/** Why passed-on directives aren't taken here (signed files required, and these aren't signed by a key trusted for their organization), or null. */
export function passedOnRefusal(b: PassedOnBody, org: string): string | null {
  if (!requireSigned()) return null;
  const st = signatureState({ organization: org, signature: b.signature }, trustedKeyMap());
  return st.state === "Trusted" ? null : st.state === "Unsigned" ? "not signed, and this installation requires signed files"
    : st.state === "Unregistered key" ? `signed by a key that isn't trusted here (fingerprint ${st.fingerprint})` : `signed by a key trusted for ${st.registeredTo}, not for ${org}`;
}

/** Whether an uploaded file is passed-on directives from another RAMP rather than a spreadsheet. */
export function isPassedOnFile(name: string, data: Buffer): boolean {
  if (!/\.json$/i.test(name)) return false;
  try { return (JSON.parse(data.toString("utf8").replace(/^\uFEFF/, "")) as { format?: unknown }).format === PASSED_ON_FORMAT; } catch { return false; }
}

/**
 * A passed-on directives file carried across from the organization above (air-gapped): checked like a pull (checksum,
 * signature, and a key trusted here when signed files are required), then new directives recorded, open ones brought up
 * to date and those closed above flagged, each change audited, and the other administrators and ISSMs e-mailed as after a
 * pull. Nothing is applied when the file is refused.
 */
export function importPassedOnFile(u: User, file: { name: string; data: Buffer }) {
  if (!canManageDirectives(u)) throw new Error("Only administrators and ISSMs record directives.");
  let x: unknown;
  try { x = JSON.parse(file.data.toString("utf8").replace(/^\uFEFF/, "")); } catch { throw new Error("That file is not valid JSON."); }
  if ((x as { format?: unknown })?.format !== PASSED_ON_FORMAT) throw new Error("That file isn't directives passed on from another RAMP.");
  const prob = passedOnProblem(x);
  if (prob) throw new Error(`That file can't be used: ${prob}.`);
  const b = x as PassedOnBody, org = passedOnOrg(b, "the organization above");
  const no = passedOnRefusal(b, org);
  if (no) throw new Error(`The directives from ${org} are ${no}.`);
  const res = applyPassedOnDirectives(u, [b.head, ...b.rows], file.name, org, b.closed ?? []);
  if (res.added || res.updated || res.closed) {
    const m = receivedNotice(res.org, res.addedNumbers, res.changes, res.closedList, `${u.display_name}'s import of their file`);
    notifyUsers(directiveManagerIds().filter((id) => id !== u.id), m.subject, m.body, "/directives");
  }
  return res;
}
