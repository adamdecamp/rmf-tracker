import "server-only";
import { all, getSetting } from "./db";
import { audit } from "./auth";
import { sendMail } from "./smtp";
import { smtpConfig, reminderSettings } from "./reminders";

/**
 * E-mail an event notice to users who have an address and haven't opted out of e-mail, when SMTP is set up.
 * The classification banner frames the message. Sending happens in the background; failures are audited, never thrown.
 */
export function notifyUsers(userIds: number[], subject: string, body: string, path: string) {
  const ids = [...new Set(userIds)].filter((x) => Number.isInteger(x) && x > 0);
  if (!ids.length) return;
  const cfg = smtpConfig();
  if (!cfg.host || !cfg.from) return;
  const to = all<{ id: number; username: string; email: string }>(`SELECT id, username, email FROM users WHERE active = 1 AND email_reminders = 1 AND email IS NOT NULL AND TRIM(email) <> '' AND id IN (${ids.map(() => "?").join(",")})`, ...ids);
  if (!to.length) return;
  const b = getSetting("classification_banner") || "";
  const base = reminderSettings().baseUrl.replace(/\/$/, "");
  const text = `${b ? `${b}\n\n` : ""}${body}\n\n${base ? `Open it: ${base}${path}` : "Open the RMF Tracker to act on it."}\n${b ? `\n${b}` : ""}`;
  void (async () => {
    for (const m of to) {
      try { await sendMail(cfg, { to: [m.email], subject: `${b ? `${b} // ` : ""}${subject}`, text }); }
      catch (e) { audit(null, "Notice email failed", { details: { to: m.username, subject, error: e instanceof Error ? e.message : String(e) } }); }
    }
  })();
}
