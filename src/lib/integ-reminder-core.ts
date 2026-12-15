// Security tool reminders for the email digests (CA-7, SI-4, CM-8(3), IR-4). Pure: the server gathers the inputs.
import { ORG, type Reminder } from "./reminder-core.ts";

export type ConnectorState = { enabled: number; last_attempt_at: string | null; last_success_at: string | null; last_error: string | null; schedule_minutes: number | null };

/** Connector health from its last attempt and last success, shared by the Integrations page and the digests. */
export function connectorHealth(c: ConnectorState, now = Date.now()): { label: "Disabled" | "Never run" | "Failing" | "Partial" | "Stale" | "Healthy"; tone: string } {
  if (!c.enabled) return { label: "Disabled", tone: "" };
  if (!c.last_attempt_at) return { label: "Never run", tone: "warn" };
  if (c.last_error && (!c.last_success_at || c.last_attempt_at > c.last_success_at)) return { label: "Failing", tone: "bad" };
  if (c.last_error) return { label: "Partial", tone: "warn" };
  if (c.schedule_minutes && c.last_success_at && now - Date.parse(c.last_success_at.replace(" ", "T") + "Z") > c.schedule_minutes * 3 * 60000) return { label: "Stale", tone: "warn" };
  return { label: "Healthy", tone: "ok" };
}

/** KEV findings due within this many days are flagged as due soon. */
export const KEV_LEAD_DAYS = 7;

export type IntegSystemInput = {
  system_id: number; system: string;
  connectors: (ConnectorState & { id: number; name: string })[];
  findings: { id: number; type: string; title: string; severity: string | null; status: string; kev: number; due_date: string | null; created_at: string; first_seen: string; owner_id: number | null; incident_id: number | null }[];
  unmanaged: number;
  /** Findings under an exception, for expiry reminders. */
  exceptions?: { id: number; title: string; exception_until: string | null; owner_id: number | null }[];
};

/** Exceptions expiring within this many days are flagged as due soon. */
export const EXCEPTION_LEAD_DAYS = 14;

const days = (a: string, b: string) => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/**
 * Reminders for one system (or the organization, system_id 0, for connectors not tied to a system). `since` is the start
 * of the digest window: CAT I findings RAMP first recorded after it are reported as new.
 */
export function integReminders(x: IntegSystemInput, today: string, since: string, now = Date.now()): Reminder[] {
  const base = { system_id: x.system_id, system: x.system, kind: "Security tools" as const };
  const org = x.system_id === ORG.system_id;
  const staff = org ? ["ADMIN"] : ["ISSO", "ISSM"];
  const out: Reminder[] = [];
  for (const c of x.connectors) {
    const h = connectorHealth(c, now);
    if (h.label === "Failing") out.push({ ...base, urgency: "Overdue", due: null, path: `/integrations/connectors/${c.id}`, roles: staff,
      title: `Connector "${c.name}" is failing${c.last_success_at ? ` (last success ${c.last_success_at.slice(0, 10)})` : " and has never succeeded"}: ${(c.last_error ?? "").slice(0, 160)}` });
    else if (h.label === "Stale") out.push({ ...base, urgency: "Overdue", due: null, path: `/integrations/connectors/${c.id}`, roles: staff,
      title: `Connector "${c.name}" has not synced since ${c.last_success_at!.slice(0, 10)}, more than three scheduled intervals.` });
  }
  if (org) return out;
  const open = x.findings.filter((f) => f.status === "Open");
  const vulns = open.filter((f) => f.type === "vulnerability" || f.type === "configuration");
  const kevLate = vulns.filter((f) => f.kev && f.due_date && f.due_date < today);
  const kevSoon = vulns.filter((f) => f.kev && f.due_date && f.due_date >= today && days(today, f.due_date) <= KEV_LEAD_DAYS);
  const listPath = `/integrations/findings?system=${x.system_id}`;
  const earliest = (fs: typeof vulns) => fs.map((f) => f.due_date!).sort()[0] ?? null; // only called with a non-empty list
  if (kevLate.length) out.push({ ...base, urgency: "Overdue", due: earliest(kevLate), path: listPath, roles: ["ISSO", "ISSM", "SO"], title: `${n(kevLate.length, "known exploited vulnerability", "known exploited vulnerabilities")} past the BOD 22-01 due date (earliest ${earliest(kevLate)}).` });
  if (kevSoon.length) out.push({ ...base, urgency: "Due soon", due: earliest(kevSoon), path: listPath, roles: ["ISSO", "ISSM", "SO"], title: `${n(kevSoon.length, "known exploited vulnerability", "known exploited vulnerabilities")} due by ${earliest(kevSoon)} (BOD 22-01).` });
  // Each owner hears about their own KEV findings too.
  const owners = new Map<number, typeof vulns>();
  for (const f of [...kevLate, ...kevSoon]) if (f.owner_id) owners.set(f.owner_id, [...(owners.get(f.owner_id) ?? []), f]);
  for (const [uid, fs] of owners) {
    const late = fs.some((f) => f.due_date! < today);
    out.push({ ...base, urgency: late ? "Overdue" : "Due soon", due: earliest(fs), path: `/integrations/findings?system=${x.system_id}&owner=me`, roles: [], users: [uid],
      title: `Assigned to you: ${n(fs.length, "known exploited vulnerability", "known exploited vulnerabilities")}${late ? ", some past due" : ""} (earliest ${earliest(fs)}).` });
  }
  const sinceT = since.slice(0, 19).replace("T", " ");
  const newCatI = vulns.filter((f) => (f.severity === "critical" || f.severity === "high") && f.created_at.slice(0, 19).replace("T", " ") >= sinceT);
  if (newCatI.length) out.push({ ...base, urgency: "Waiting", due: null, path: listPath, roles: ["ISSO", "ISSM"],
    title: `${n(newCatI.length, "new CAT I finding")} since ${since.slice(0, 10)}: ${newCatI.slice(0, 3).map((f) => f.title.slice(0, 60)).join("; ")}${newCatI.length > 3 ? "; ..." : ""}` });
  const stuck = open.filter((f) => (f.type === "alert" || f.type === "incident") && (f.severity === "critical" || f.severity === "high") && !f.incident_id && days(f.created_at, today) >= 1);
  if (stuck.length) out.push({ ...base, urgency: "Waiting", due: null, path: `/integrations/findings?type=alert&system=${x.system_id}`, roles: ["ISSO", "ISSM"],
    title: `${n(stuck.length, "high or critical alert")} open for more than a day, neither escalated to an incident nor closed.` });
  // Exceptions: soon to expire, or past expiry (they lapse at the next daily maintenance run).
  const exc = (x.exceptions ?? []).filter((f) => f.exception_until);
  const excLate = exc.filter((f) => f.exception_until! < today), excSoon = exc.filter((f) => f.exception_until! >= today && days(today, f.exception_until!) <= EXCEPTION_LEAD_DAYS);
  const soonest = (fs: typeof exc) => fs.map((f) => f.exception_until!).sort()[0] ?? null; // only called with a non-empty list
  if (excLate.length) out.push({ ...base, urgency: "Overdue", due: soonest(excLate), path: `${listPath}&status=Exception`, roles: ["ISSO", "ISSM", "SO"], title: `${n(excLate.length, "finding exception")} expired (earliest ${soonest(excLate)}); the findings open again at the next daily run.` });
  if (excSoon.length) out.push({ ...base, urgency: "Due soon", due: soonest(excSoon), path: `${listPath}&status=Exception`, roles: ["ISSO", "ISSM", "SO"], title: `${n(excSoon.length, "finding exception")} expire${excSoon.length === 1 ? "s" : ""} by ${soonest(excSoon)}: remediate, or renew with a fresh justification.` });
  const excOwners = new Map<number, typeof exc>();
  for (const f of [...excLate, ...excSoon]) if (f.owner_id) excOwners.set(f.owner_id, [...(excOwners.get(f.owner_id) ?? []), f]);
  for (const [uid, fs] of excOwners) out.push({ ...base, urgency: fs.some((f) => f.exception_until! < today) ? "Overdue" : "Due soon", due: soonest(fs), path: `${listPath}&status=Exception`, roles: [], users: [uid],
    title: `Assigned to you: ${n(fs.length, "finding exception")} expiring or expired (earliest ${soonest(fs)}).` });
  if (x.unmanaged) out.push({ ...base, urgency: "Waiting", due: null, path: `/systems/${x.system_id}/inventory`, roles: ["ISSO", "ISSM"],
    title: `${n(x.unmanaged, "host")} seen by scans or security tools ${x.unmanaged === 1 ? "is" : "are"} not in the inventory (CM-8(3)).` });
  return out;
}
