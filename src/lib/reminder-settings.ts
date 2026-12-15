import "server-only";
import { getSetting } from "./db";
import type { SmtpConfig, SmtpSecurity } from "./smtp";
import { DEFAULT_POLICY, FREQUENCIES, type Frequency } from "./reminder-core";

/* Reminder and SMTP settings. Kept apart from reminders.ts so modules that send mail (notify, comments, syslog) don't import the reminder digest and everything it reads. */

const num = (k: string, d: number, lo: number, hi: number) => { const v = Number(getSetting(k)); return Number.isInteger(v) && v >= lo && v <= hi ? v : d; };

export function reminderSettings() {
  const f = getSetting("reminders_frequency") as Frequency;
  return {
    frequency: FREQUENCIES.includes(f) ? f : ("Off" as Frequency),
    hour: num("reminders_hour", 7, 0, 23),
    atoLeadDays: num("reminders_ato_days", DEFAULT_POLICY.atoLeadDays, 1, 730),
    poamLeadDays: num("reminders_poam_days", DEFAULT_POLICY.poamLeadDays, 0, 180),
    baseUrl: getSetting("app_base_url") ?? "",
    lastRun: getSetting("reminders_last_run") || null,
  };
}

/** SMTP settings. The password is never stored in the database; it comes from RMF_SMTP_PASSWORD. */
export function smtpConfig(): SmtpConfig {
  const sec = getSetting("smtp_security");
  return {
    host: getSetting("smtp_host") ?? "", port: num("smtp_port", 587, 1, 65535),
    security: (["starttls", "tls", "none"].includes(sec ?? "") ? sec : "starttls") as SmtpSecurity,
    from: getSetting("smtp_from") ?? "", user: getSetting("smtp_user") || undefined, pass: process.env.RMF_SMTP_PASSWORD || undefined,
    verifyTls: getSetting("smtp_verify") !== "0",
  };
}
export const smtpPasswordSet = () => !!process.env.RMF_SMTP_PASSWORD;
