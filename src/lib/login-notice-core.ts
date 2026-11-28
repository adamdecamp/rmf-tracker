// System use notification (AC-8) and previous logon notification (AC-9). Pure.
import crypto from "node:crypto";

export const BANNER_MODES = ["generic", "dod", "custom"] as const;
export type BannerMode = (typeof BANNER_MODES)[number];

export const GENERIC_BANNER =
  "You are accessing an information system that may contain security-sensitive information. Use is limited to authorized users and is subject to monitoring and audit. Unauthorized use may result in disciplinary action and civil or criminal penalties.";

/** The standard mandatory DoD Notice and Consent Banner (U.S. Government work). */
export const DOD_BANNER = [
  "You are accessing a U.S. Government (USG) Information System (IS) that is provided for USG-authorized use only.",
  "By using this IS (which includes any device attached to this IS), you consent to the following conditions:",
  "-The USG routinely intercepts and monitors communications on this IS for purposes including, but not limited to, penetration testing, COMSEC monitoring, network operations and defense, personnel misconduct (PM), law enforcement (LE), and counterintelligence (CI) investigations.",
  "-At any time, the USG may inspect and seize data stored on this IS.",
  "-Communications using, or data stored on, this IS are not private, are subject to routine monitoring, interception, and search, and may be disclosed or used for any USG-authorized purpose.",
  "-This IS includes security measures (e.g., authentication and access controls) to protect USG interests--not for your personal benefit or privacy.",
  "-Notwithstanding the above, using this IS does not constitute consent to PM, LE or CI investigative searching or monitoring of the content of privileged communications, or work product, related to personal representation or services by attorneys, psychotherapists, or clergy, and their assistants. Such communications and work product are private and confidential. See User Agreement for details.",
].join("\n");

export const BANNER_MAX = 4000;

export function bannerText(mode: string | undefined, custom: string | undefined) {
  if (mode === "dod") return DOD_BANNER;
  if (mode === "custom" && custom?.trim()) return custom.trim().slice(0, BANNER_MAX);
  return GENERIC_BANNER;
}

/** Short fingerprint of the banner the user agreed to, recorded with each sign-in (AC-8 b). */
export const bannerId = (text: string) => crypto.createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex").slice(0, 16);

export type LoginHistory = { prevAt: string | null; prevIp: string | null; prevMethod: string | null; failed: number; lastFailedAt: string | null };
export type Notice = { first: boolean; text: string; warn: boolean };

const when = (t: string) => `${t.slice(0, 16).replace("T", " ")} UTC`;

/** AC-9: what to tell the user at sign-in about the previous sign-in and failed attempts since. */
export function loginNotice(h: LoginHistory): Notice {
  const fails = h.failed > 0
    ? ` ${h.failed} failed sign-in attempt${h.failed === 1 ? "" : "s"} since then${h.lastFailedAt ? `, the last at ${when(h.lastFailedAt)}` : ""}. If ${h.failed === 1 ? "that was" : "those were"} not you, tell your ISSO.`
    : " No failed sign-in attempts since then.";
  if (!h.prevAt) {
    return { first: true, warn: h.failed > 0, text: `This is your first sign-in.${h.failed > 0 ? ` There ${h.failed === 1 ? "was 1 failed attempt" : `were ${h.failed} failed attempts`} on your account before it${h.lastFailedAt ? `, the last at ${when(h.lastFailedAt)}` : ""}. If that was not you, tell your ISSO.` : ""}` };
  }
  return { first: false, warn: h.failed > 0, text: `Your previous sign-in was ${when(h.prevAt)}${h.prevIp ? ` from ${h.prevIp}` : ""}${h.prevMethod ? ` (${h.prevMethod})` : ""}.${fails}` };
}
