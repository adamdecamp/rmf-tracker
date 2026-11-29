// Written appointments of the people who hold security roles on a system (RMF Task P-1): who signed each appointment,
// when, the letter itself, and whether every role the organization requires in writing has one. Pure.
import type { Reminder } from "./reminder-core.ts";

/** Roles that need a written appointment when the organization has not chosen: those DoD Components most often require. */
export const DEFAULT_APPOINTMENT_ROLES = ["AO", "ISSM", "ISSO", "SCA"] as const;
/** An appointment with an end date is flagged this many days before it ends. */
export const APPOINTMENT_LEAD_DAYS = 60;

export type Appointment = { user_id: number; role: string; signed_on: string; appointed_by: string; reference: string; artifact_id: number | null; expires_on: string | null };
export type Holder = { user_id: number; role: string; name: string };
export type AppointmentState = "None" | "Current" | "Ending soon" | "Ended";

export const appointmentKey = (userId: number, role: string) => `${userId}|${role}`;

/** The organization's setting: unset means the defaults; an empty string means no role needs one. */
export function appointmentRoles(setting: string | null | undefined, known: readonly string[]): string[] {
  if (setting == null) return [...DEFAULT_APPOINTMENT_ROLES];
  return [...new Set(setting.split(",").map((r) => r.trim()).filter((r) => known.includes(r)))];
}

const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export function appointmentState(a: Appointment | undefined, today: string): AppointmentState {
  if (!a) return "None";
  if (a.expires_on && a.expires_on < today) return "Ended";
  if (a.expires_on && days(today, a.expires_on) <= APPOINTMENT_LEAD_DAYS) return "Ending soon";
  return "Current";
}

/** Holders of roles that need a written appointment, and which of them have none or one that has ended. */
export function appointmentCheck(holders: Holder[], appts: Map<string, Appointment>, roles: string[], today: string) {
  const need = holders.filter((h) => roles.includes(h.role));
  const label = (h: Holder) => `${h.role} ${h.name}`;
  const state = (h: Holder) => appointmentState(appts.get(appointmentKey(h.user_id, h.role)), today);
  return {
    required: need.length,
    missing: need.filter((h) => state(h) === "None").map(label),
    ended: need.filter((h) => state(h) === "Ended").map(label),
    ending: need.filter((h) => state(h) === "Ending soon").map(label),
  };
}

/** Digest items for appointments that have ended or end soon, sent to the ISSM and system owner. */
export function appointmentReminders(s: { id: number; name: string }, holders: Holder[], appts: Map<string, Appointment>, today: string): Reminder[] {
  const out: Reminder[] = [];
  for (const h of holders) {
    const a = appts.get(appointmentKey(h.user_id, h.role));
    const st = appointmentState(a, today);
    if (st !== "Ended" && st !== "Ending soon") continue;
    out.push({
      system_id: s.id, system: s.name, kind: "Appointment", urgency: st === "Ended" ? "Overdue" : "Due soon", due: a!.expires_on, path: `/systems/${s.id}/prepare#roles`, roles: ["ISSM", "SO"],
      title: st === "Ended" ? `${h.name}'s appointment as ${h.role} ended ${a!.expires_on}; renew it or reassign the role.` : `${h.name}'s appointment as ${h.role} ends ${a!.expires_on}.`,
    });
  }
  return out;
}
