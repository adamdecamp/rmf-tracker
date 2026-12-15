// Reminder digests: which deadlines are near or past, who should hear about them, and the email text.
// Pure logic: the server module gathers the inputs from the database.
import { reviewState, type ReviewRow } from "./reviews-core.ts";

export type Urgency = "Overdue" | "Due soon" | "Waiting";
export type ReminderKind = "Authorization" | "POA&M" | "Privacy" | "Agreement" | "Approval" | "Review" | "Policy" | "Schedule" | "Artifact" | "Security tools" | "CMMC" | "Cryptography" | "Appointment" | "Directive" | "IA product" | "Facility" | "Personnel" | "Training" | "Evidence" | "Assessment" | "CAC/PIV" | "FedRAMP" | "Accreditation" | "Posture" | "Penetration test" | "Contingency plan" | "Supplier" | "Vulnerability scan" | "STIG" | "PPSM" | "Incident";
/** `roles` reach everyone holding one of them on the system; `users`, when set, reach those people instead (named owners). */
export type Reminder = { system_id: number; system: string; kind: ReminderKind; urgency: Urgency; title: string; due: string | null; path: string; roles: string[]; users?: number[] | undefined };

export const FREQUENCIES = ["Daily", "Weekly", "Off"] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export type ReminderPolicy = { atoLeadDays: number; poamLeadDays: number };
export const DEFAULT_POLICY: ReminderPolicy = { atoLeadDays: 180, poamLeadDays: 14 };

const days = (a: string, b: string) => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86_400_000);

export function atoReminder(s: { id: number; name: string; ato_status: string; ato_expiration: string | null }, today: string, p: ReminderPolicy): Reminder | null {
  if (!s.ato_expiration || !["ATO", "ATO with Conditions", "IATT"].includes(s.ato_status)) return null;
  const d = days(today, s.ato_expiration);
  if (d > p.atoLeadDays) return null;
  return {
    system_id: s.id, system: s.name, kind: "Authorization", urgency: d < 0 ? "Overdue" : "Due soon", due: s.ato_expiration, path: `/systems/${s.id}/authorize`, roles: ["SO", "ISSM", "AO", "AODR"],
    title: d < 0 ? `${s.ato_status} expired ${s.ato_expiration} (${-d} days ago). The system is operating without authorization.` : `${s.ato_status} expires ${s.ato_expiration}, in ${d} days. Start reauthorization.`,
  };
}

export type PoamRow = { id: number; system_id: number; system: string; weakness: string; control_id: string | null; severity: string; status: string; scheduled_completion: string | null };
export function poamReminders(rows: PoamRow[], today: string, p: ReminderPolicy): Reminder[] {
  return rows.filter((r) => (r.status === "Open" || r.status === "Ongoing") && r.scheduled_completion && days(today, r.scheduled_completion) <= p.poamLeadDays).map((r) => {
    const d = days(today, r.scheduled_completion!);
    return {
      system_id: r.system_id, system: r.system, kind: "POA&M", urgency: d < 0 ? "Overdue" : "Due soon", due: r.scheduled_completion, path: `/systems/${r.system_id}/poam/${r.id}`, roles: ["ISSO", "ISSM", "SO"],
      title: `#${r.id} ${r.severity}${r.control_id ? ` ${r.control_id.replace(/^r4_/, "").toUpperCase()}` : ""}: ${r.weakness.slice(0, 140)} (${d < 0 ? `${-d} days late` : d === 0 ? "due today" : `due in ${d} days`})`,
    };
  });
}

export function privacyReminder(s: { id: number; name: string }, pr: { status: string; review: string; nextReview: string | null; required: boolean | null; started: boolean }): Reminder | null {
  const base = { system_id: s.id, system: s.name, kind: "Privacy" as const, path: `/systems/${s.id}/privacy` };
  if (pr.status === "Submitted") return { ...base, urgency: "Waiting", due: null, roles: ["PO"], title: "PTA/PIA submitted and waiting for privacy officer approval." };
  if (pr.review === "Overdue") return { ...base, urgency: "Overdue", due: pr.nextReview, roles: ["PO", "SO", "ISSM"], title: `PIA review was due ${pr.nextReview}.` };
  if (pr.review === "Due soon") return { ...base, urgency: "Due soon", due: pr.nextReview, roles: ["PO", "SO"], title: `PIA review due ${pr.nextReview}.` };
  return null;
}

/**
 * The next penetration test overdue or due soon (CA-8), counted from the latest completed one; and open findings not on the
 * POA&M. A system never tested isn't reminded about here: the ConMon report raises it.
 */
export function pentestReminders(s: { id: number; name: string }, p: { state: string; due: string | null; untracked: number }): Reminder[] {
  const base = { system_id: s.id, system: s.name, kind: "Penetration test" as const, path: `/systems/${s.id}/pentest` };
  const out: Reminder[] = [];
  if (p.state === "Overdue") out.push({ ...base, urgency: "Overdue", due: p.due, roles: ["ISSM", "SO"], title: `Penetration test was due ${p.due}.` });
  else if (p.state === "Due soon") out.push({ ...base, urgency: "Due soon", due: p.due, roles: ["ISSM", "SO"], title: `Penetration test due ${p.due}. Arrange the testing team and rules of engagement.` });
  if (p.untracked) out.push({ ...base, urgency: "Overdue", due: null, roles: ["ISSM", "ISSO"], title: `${p.untracked} open penetration test finding${p.untracked === 1 ? "" : "s"} not on the POA&M.` });
  return out;
}

/** The contingency plan's annual test (CP-4): overdue, due soon, or never tested though a plan is linked. */
export function contingencyReminders(s: { id: number; name: string }, c: { state: string; due: string | null; plan: boolean }): Reminder[] {
  const base = { system_id: s.id, system: s.name, kind: "Contingency plan" as const, path: `/systems/${s.id}/contingency`, roles: ["ISSM", "SO"] };
  if (c.state === "Overdue") return [{ ...base, urgency: "Overdue", due: c.due, title: `Contingency plan test (CP-4) was due ${c.due}.` }];
  if (c.state === "Due soon") return [{ ...base, urgency: "Due soon", due: c.due, title: `Contingency plan test (CP-4) due ${c.due}. Plan the exercise and who takes part.` }];
  if (c.state === "Never tested" && c.plan) return [{ ...base, urgency: "Overdue", due: null, title: "The contingency plan has never been tested (CP-4)." }];
  return [];
}

/**
 * Supplier reassessments (SR-6) for suppliers of High or Moderate criticality, as the supply chain tab counts them:
 * never assessed, past the reassessment date, or due within 30 days. `due` is the reassessment date (null when never assessed).
 */
export function supplierReminders(s: { id: number; name: string }, rows: { name: string; criticality: string; due: string | null }[], today: string): Reminder[] {
  const base = { system_id: s.id, system: s.name, kind: "Supplier" as const, path: `/systems/${s.id}/supply-chain`, roles: ["ISSM", "SO"] };
  const out: Reminder[] = [];
  for (const r of rows) {
    if (r.criticality === "Low") continue;
    if (!r.due) { out.push({ ...base, urgency: "Overdue", due: null, title: `${r.name} (${r.criticality} criticality) has never been assessed (SR-6).` }); continue; }
    const d = days(today, r.due);
    if (d < 0) out.push({ ...base, urgency: "Overdue", due: r.due, title: `Reassessment of ${r.name} (${r.criticality} criticality, SR-6) was due ${r.due}.` });
    else if (d <= 30) out.push({ ...base, urgency: "Due soon", due: r.due, title: `Reassessment of ${r.name} (${r.criticality} criticality, SR-6) due ${r.due}. Request its current attestation.` });
  }
  return out;
}

/**
 * A system's current scans, as its Scans tab counts them: vulnerabilities (one per plugin) past their remediation date
 * (SI-2), and hosts not scanned within `maxAge` days (RA-5).
 */
export function scanReminders(s: { id: number; name: string }, a: { overdue: number; stale: number }, maxAge: number): Reminder[] {
  const base = { system_id: s.id, system: s.name, kind: "Vulnerability scan" as const, urgency: "Overdue" as const, due: null, path: `/systems/${s.id}/scans`, roles: ["ISSO", "ISSM"] };
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const out: Reminder[] = [];
  if (a.overdue) out.push({ ...base, title: `${n(a.overdue, "vulnerability is", "vulnerabilities are")} past the remediation date on the current scans (SI-2). Remediate, or open a POA&M item.` });
  if (a.stale) out.push({ ...base, title: `${n(a.stale, "host has", "hosts have")} not been scanned in ${maxAge} days (RA-5).` });
  return out;
}

/** A system's current STIG checklists, as its STIGs tab counts them: open CAT I findings, and rules not yet reviewed. */
export function stigReminders(s: { id: number; name: string }, a: { cat1: number; notReviewed: number }): Reminder[] {
  const base = { system_id: s.id, system: s.name, kind: "STIG" as const, urgency: "Overdue" as const, due: null, path: `/systems/${s.id}/stigs`, roles: ["ISSO", "ISSM"] };
  const out: Reminder[] = [];
  if (a.cat1) out.push({ ...base, title: `${a.cat1} CAT I ${a.cat1 === 1 ? "finding is" : "findings are"} open on the current STIG checklists. Fix, or open a POA&M item.` });
  if (a.notReviewed) out.push({ ...base, title: `${a.notReviewed} STIG ${a.notReviewed === 1 ? "rule has" : "rules have"} not been reviewed on the current checklists.` });
  return out;
}

/** A system's PPSM registry against its current scans (CM-7), as its PPSM tab counts them: CAL Red entries in use, listening ports not registered, and entries pending review. */
export function ppsmReminders(s: { id: number; name: string }, a: { red: number; undeclared: number; undeclaredHosts: number; pending: number }): Reminder[] {
  const base = { system_id: s.id, system: s.name, kind: "PPSM" as const, due: null, path: `/systems/${s.id}/ppsm`, roles: ["ISSO", "ISSM"] };
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const out: Reminder[] = [];
  if (a.red) out.push({ ...base, urgency: "Overdue", title: `${n(a.red, "port, protocol or service in use is", "ports, protocols or services in use are")} CAL Red (CM-7). Remove, or record the mitigation and approval.` });
  if (a.undeclared) out.push({ ...base, urgency: "Overdue", title: `${n(a.undeclared, "listening port", "listening ports")} on ${n(a.undeclaredHosts, "host", "hosts")} not in the PPSM registry (CM-7). Register, or disable the service.` });
  if (a.pending) out.push({ ...base, urgency: "Waiting", title: `${n(a.pending, "PPSM registry entry is", "PPSM registry entries are")} pending review.` });
  return out;
}

/**
 * Open incidents whose external report (IR-6) is overdue or still due, from each incident's report status. `due` is the
 * report deadline as an ISO time; the title gives it to the minute in UTC.
 */
export function incidentReminders(s: { id: number; name: string }, rows: { id: number; title: string; category: number; stage: string; report: { state: string; due: string | null } }[]): Reminder[] {
  const base = { system_id: s.id, system: s.name, kind: "Incident" as const, roles: ["ISSM", "ISSO"] };
  const at = (t: string) => `${t.slice(0, 10)} ${t.slice(11, 16)} UTC`;
  return rows.filter((r) => r.stage !== "Closed" && r.report.due && (r.report.state === "Overdue" || r.report.state === "Due")).map((r) => ({
    ...base, path: `/systems/${s.id}/incidents/${r.id}`, due: r.report.due!.slice(0, 10),
    urgency: r.report.state === "Overdue" ? "Overdue" as const : "Due soon" as const,
    title: r.report.state === "Overdue"
      ? `The external report on incident "${r.title}" (CAT ${r.category}) was due ${at(r.report.due!)} (IR-6). Make it and record it.`
      : `The external report on incident "${r.title}" (CAT ${r.category}) is due ${at(r.report.due!)} (IR-6).`,
  }));
}

export type AgreementRow = { system_id: number; system: string; name: string; state: string; due: string | null; expiration: string | null };
export function agreementReminders(rows: AgreementRow[]): Reminder[] {
  return rows.filter((r) => ["Expired", "Expiring", "Review due", "No agreement", "Unsigned"].includes(r.state)).map((r) => ({
    system_id: r.system_id, system: r.system, kind: "Agreement", path: `/systems/${r.system_id}/interconnections`, roles: ["ISSM", "SO"],
    urgency: r.state === "Expiring" ? "Due soon" : "Overdue", due: r.state === "Expiring" ? r.expiration : r.due,
    title: r.state === "Expired" ? `${r.name}: agreement expired ${r.expiration}.` : r.state === "Expiring" ? `${r.name}: agreement expires ${r.expiration}.` : r.state === "Review due" ? `${r.name}: annual agreement review is overdue.` : `${r.name}: active connection with ${r.state === "Unsigned" ? "an unsigned" : "no"} agreement.`,
  }));
}

/** CSSP alignment agreement (DoDI 8530.01) that has expired or expires within 90 days. */
export function csspReminder(x: { system_id: number; system: string; provider: string; status: string; expires: string | null }): Reminder | null {
  if (x.status !== "Expired" && x.status !== "Expiring") return null;
  return {
    system_id: x.system_id, system: x.system, kind: "Agreement", path: `/systems/${x.system_id}/prepare#registration`, roles: ["ISSM", "SO"],
    urgency: x.status === "Expired" ? "Overdue" : "Due soon", due: x.expires,
    title: `CSSP agreement with ${x.provider} ${x.status === "Expired" ? "expired" : "expires"} ${x.expires}.`,
  };
}

/** A DISN connection approval (ATC or IATC) that has expired or expires within 90 days, to the ISSM and system owner. */
export function connectionReminder(x: { system_id: number; system: string; approval: string; status: string; expires: string | null }): Reminder | null {
  if (x.status !== "Expired" && x.status !== "Expiring") return null;
  return {
    system_id: x.system_id, system: x.system, kind: "Authorization", path: `/systems/${x.system_id}/prepare#registration`, roles: ["ISSM", "SO"],
    urgency: x.status === "Expired" ? "Overdue" : "Due soon", due: x.expires,
    title: `DISN connection approval (${x.approval}) ${x.status === "Expired" ? "expired" : "expires"} ${x.expires}.`,
  };
}

/**
 * CAC/PIV sign-in health for administrators, while certificate sign-in is on: a trusted CA certificate expired or expiring
 * within 60 days, and, when revocation checking is required, a loaded CRL past its next update or within 24 hours of it.
 * A lapsed CRL makes sign-in with that CA's certificates fail closed unless OCSP answers.
 */
export function pkiReminders(p: { enabled: boolean; revocationRequired: boolean; cas: { cn: string; validTo: string; crlNextUpdate: string | null }[] }, now = new Date()): Reminder[] {
  if (!p.enabled) return [];
  const base = { ...ORG, kind: "CAC/PIV" as const, roles: ["ADMIN"], path: "/admin/settings#pki" };
  const out: Reminder[] = [];
  const hrs = (iso: string) => (Date.parse(iso) - now.getTime()) / 3_600_000;
  const at = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;
  for (const c of p.cas) {
    const left = hrs(c.validTo);
    if (left < 0) out.push({ ...base, urgency: "Overdue", due: c.validTo.slice(0, 10), title: `Trusted CA "${c.cn}" expired ${c.validTo.slice(0, 10)}; certificates chaining through it no longer sign in. Import its replacement.` });
    else if (left <= 60 * 24) out.push({ ...base, urgency: "Due soon", due: c.validTo.slice(0, 10), title: `Trusted CA "${c.cn}" expires ${c.validTo.slice(0, 10)}; import its replacement before then.` });
    if (!p.revocationRequired || !c.crlNextUpdate) continue;
    const crl = hrs(c.crlNextUpdate);
    if (crl < 0) out.push({ ...base, urgency: "Overdue", due: c.crlNextUpdate.slice(0, 10), title: `The CRL for "${c.cn}" passed its next update (${at(c.crlNextUpdate)}); sign-in with its certificates fails unless OCSP answers. Load a current CRL.` });
    else if (crl <= 24) out.push({ ...base, urgency: "Due soon", due: c.crlNextUpdate.slice(0, 10), title: `The CRL for "${c.cn}" reaches its next update ${at(c.crlNextUpdate)}; load a newer one before then.` });
  }
  return out;
}

/** Organization policy documents whose periodic review is overdue or due within 60 days; they go to administrators (system 0). */
export const ORG = { system_id: 0, system: "Organization" } as const;
export function policyReminders(docs: { id: number; family: string; title: string; state: string; next: string | null }[]): Reminder[] {
  return docs.filter((d) => d.state === "Review overdue" || d.state === "Review due soon").map((d) => ({
    ...ORG, kind: "Policy", roles: ["ADMIN"], path: `/organization/policies?d=${d.id}`,
    urgency: d.state === "Review overdue" ? "Overdue" : "Due soon", due: d.next,
    title: `${d.family.toUpperCase()}-1 ${d.title}: review ${d.state === "Review overdue" ? "was due" : "due"} ${d.next}.`,
  }));
}

/** RMF schedule milestones that are late or due within 14 days. */
export function milestoneReminders(rows: { system_id: number; system: string; title: string; planned: string | null; state: string }[]): Reminder[] {
  return rows.filter((m) => m.state === "Late" || m.state === "Due soon").map((m) => ({
    system_id: m.system_id, system: m.system, kind: "Schedule", path: `/systems/${m.system_id}/schedule`, roles: ["ISSM", "SO"],
    urgency: m.state === "Late" ? "Overdue" : "Due soon", due: m.planned,
    title: `${m.title} ${m.state === "Late" ? "was planned for" : "is planned for"} ${m.planned}.`,
  }));
}

/** Artifacts (plans, diagrams, evidence) whose review date has passed or is within 30 days. */
export function artifactReminders(rows: { system_id: number; system: string; title: string; category: string; expires_at: string | null; state: string }[]): Reminder[] {
  return rows.filter((a) => a.state === "Review overdue" || a.state === "Review due soon").map((a) => ({
    system_id: a.system_id, system: a.system, kind: "Artifact", path: `/systems/${a.system_id}/artifacts`, roles: ["ISSO", "ISSM"],
    urgency: a.state === "Review overdue" ? "Overdue" : "Due soon", due: a.expires_at,
    title: `${a.category}: ${a.title} ${a.state === "Review overdue" ? "was due for review" : "is due for review"} ${a.expires_at}.`,
  }));
}

/** POA&M items with a named owner that are late or due within 14 days, sent to the owner. */
export function ownerReminders(rows: { id: number; system_id: number; system: string; weakness: string; scheduled_completion: string | null; owner_id: number; state: string }[]): Reminder[] {
  return rows.filter((p) => p.state === "Late" || p.state === "Due soon").map((p) => ({
    system_id: p.system_id, system: p.system, kind: "POA&M", path: `/systems/${p.system_id}/poam/${p.id}`, roles: [], users: [p.owner_id],
    urgency: p.state === "Late" ? "Overdue" : "Due soon", due: p.scheduled_completion,
    title: `Assigned to you: #${p.id} ${p.weakness.slice(0, 120)} (${p.state === "Late" ? "was due" : "due"} ${p.scheduled_completion}).`,
  }));
}

export function approvalReminder(w: { system_id: number; system: string; name: string; role: string; submitted_at: string }, today: string): Reminder {
  const d = days(w.submitted_at, today);
  return { system_id: w.system_id, system: w.system, kind: "Approval", urgency: "Waiting", due: null, path: "/inbox", roles: [w.role], title: `${w.name} waiting for ${w.role} review${d > 0 ? ` (submitted ${d} day${d === 1 ? "" : "s"} ago)` : ""}.` };
}

export type RosterEntry = { user_id: number; email: string; name: string; system_id: number; role: string };
export type Digest = { user_id: number; email: string; name: string; items: Reminder[] };

const overdueIn = (d: Pick<Digest, "items">) => d.items.filter((i) => i.urgency === "Overdue").length;
/** Digests with the most overdue items first, then the most items, then by name. */
export const digestOrder = (a: Pick<Digest, "items" | "name">, b: Pick<Digest, "items" | "name">) => overdueIn(b) - overdueIn(a) || b.items.length - a.items.length || a.name.localeCompare(b.name);

/** A digest's items as one line each (system, urgency, title), the first max of them, then how many more. */
export const digestTip = (items: Pick<Reminder, "system" | "urgency" | "title">[], max = 10) =>
  items.slice(0, max).map((i) => `${i.system}: [${i.urgency}] ${i.title}`).join("\n") + (items.length > max ? `\n…and ${items.length - max} more` : "");

/** One digest per user: every reminder on a system where the user holds one of the reminder's roles, without duplicates. */
export function buildDigests(items: Reminder[], roster: RosterEntry[]): Digest[] {
  const by = new Map<number, Digest>();
  for (const r of roster) {
    for (const it of items) {
      if (it.system_id !== r.system_id || (it.users ? !it.users.includes(r.user_id) : !it.roles.includes(r.role))) continue;
      const d = by.get(r.user_id) ?? { user_id: r.user_id, email: r.email, name: r.name, items: [] };
      if (!d.items.includes(it)) d.items.push(it);
      by.set(r.user_id, d);
    }
  }
  const order: Record<Urgency, number> = { Overdue: 0, Waiting: 1, "Due soon": 2 };
  for (const d of by.values()) d.items.sort((a, b) => a.system.localeCompare(b.system) || order[a.urgency] - order[b.urgency] || (a.due ?? "").localeCompare(b.due ?? ""));
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const PER_SECTION = 25;

/** Plain-text email for one digest. */
/** The order of sections in a digest email. */
export const KIND_ORDER = [
  "Authorization", "Incident", "Accreditation", "FedRAMP", "Approval", "CMMC", "Security tools", "Vulnerability scan", "STIG", "PPSM", "Directive", "Cryptography", "CAC/PIV",
  "IA product", "Supplier", "Facility", "Personnel", "Training", "Appointment", "Review", "Penetration test", "Contingency plan", "Privacy", "Schedule", "Agreement", "Artifact", "Evidence",
  "Assessment", "POA&M", "Policy", "Posture",
] as const satisfies readonly ReminderKind[];
// Every kind has its place in the order: a kind added to ReminderKind but not here fails to compile.
const kindsInOrder: [Exclude<ReminderKind, (typeof KIND_ORDER)[number]>] extends [never] ? true : never = true;
void kindsInOrder;

export function renderDigest(d: Digest, o: { org: string; baseUrl: string; today: string; banner?: string | undefined }) {
  const overdue = d.items.filter((i) => i.urgency === "Overdue").length;
  const subject = `${o.banner ? `${o.banner} // ` : ""}RAMP: ${d.items.length} item(s) need attention${overdue ? `, ${overdue} overdue` : ""}`;
  const url = (p: string) => (o.baseUrl ? o.baseUrl.replace(/\/+$/, "") + p : p);
  const lines = [...(o.banner ? [o.banner, ""] : []), `${d.name},`, "", `These items on systems where you hold a role${d.items.some((i) => i.system_id === ORG.system_id) ? ", and organization records you administer," : ""} need attention as of ${o.today}.`, ""];
  const systems = [...new Set(d.items.map((i) => i.system_id))];
  for (const sid of systems) {
    const mine = d.items.filter((i) => i.system_id === sid);
    lines.push(`== ${mine[0]?.system ?? ""} ==`, `   ${url(sid === ORG.system_id ? "/organization" : `/systems/${sid}`)}`);
    // Every kind present is written, in KIND_ORDER first; a kind missing from the order still comes last rather than vanishing.
    for (const k of [...KIND_ORDER, ...new Set(mine.map((i) => i.kind).filter((x) => !KIND_ORDER.includes(x)))]) {
      const ks = mine.filter((i) => i.kind === k);
      if (!ks.length) continue;
      lines.push("", `${k}${ks.length > 1 ? ` (${ks.length})` : ""}`);
      for (const i of ks.slice(0, PER_SECTION)) lines.push(`  [${i.urgency}] ${i.title}`);
      if (ks.length > PER_SECTION) lines.push(`  ...and ${ks.length - PER_SECTION} more: ${url((ks[0]?.path ?? "").replace(/\/\d+$/, ""))}`);
    }
    lines.push("");
  }
  lines.push("--", `${o.org} RAMP. You get this because you hold a role on these systems or administer RAMP.`, `To stop these emails, clear "Email me reminders" on your account page: ${url("/account")}`);
  if (o.banner) lines.push("", o.banner);
  return { subject, text: lines.join("\n") };
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Whether a scheduled run is due now: at or after the send hour, and not yet run today (daily) or since this week's Monday
 * (weekly). A weekly run missed on Monday, because the server was down or restarted then, runs later that week instead of
 * waiting a whole week more.
 */
export function runDue(freq: Frequency, hour: number, now: Date, lastRun: string | null) {
  if (freq === "Off") return false;
  const today = ymd(now);
  if (lastRun === today || now.getHours() < hour) return false;
  if (freq === "Weekly") {
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    if (lastRun && lastRun >= ymd(monday)) return false;
  }
  return true;
}


/** Recurring activities (annual tests, reviews, training checks) that are overdue or due within 30 days. */
export function reviewReminders(rows: (ReviewRow & { system_id: number; system: string })[], today: string): Reminder[] {
  const out: Reminder[] = [];
  for (const r of rows) {
    const s = reviewState(r, today);
    if (s.state !== "Overdue" && s.state !== "Due soon") continue;
    const ctl = r.control_id ? ` (${r.control_id.replace(/^r4_/, "").toUpperCase().replace(/\.(\d+)/, "($1)")})` : "";
    out.push({
      system_id: r.system_id, system: r.system, kind: "Review", urgency: s.state, due: s.due, path: `/systems/${r.system_id}/reviews`,
      roles: [...new Set([r.owner_role, "ISSM"])],
      title: s.state === "Overdue" ? `${r.title}${ctl} ${r.last_done || r.first_due ? `was due ${s.due}` : "has no record of being done"}.` : `${r.title}${ctl} is due ${s.due}.`,
    });
  }
  return out;
}

/** Organizations expected to send a posture report that never have, or whose next report is late or due within a week. */
export function postureReminders(rows: { organization: string; unit: string | null; state: string; due: string | null; last: string | null; every_days: number }[], users: number[]): Reminder[] {
  if (!users.length) return [];
  return rows.filter((r) => r.state !== "On time").map((r) => {
    const who = `${r.organization}${r.unit ? ` (${r.unit})` : ""}`;
    return {
      ...ORG, kind: "Posture" as const, roles: [] as string[], users, path: "/posture-reports#expected", due: r.due,
      urgency: r.state === "Due soon" ? "Due soon" as const : "Overdue" as const,
      title: r.state === "Never reported" ? `${who} is expected to send a posture report every ${r.every_days} days and hasn't sent one yet.`
        : r.state === "Overdue" ? `${who}'s posture report was due ${r.due} (the last was as of ${r.last}).` : `${who}'s next posture report is due ${r.due}.`,
    };
  });
}

/**
 * Security directives on which an organization below is behind, from their posture reports (administrators and posture
 * viewers): overdue when one has it not met, overdue or unacknowledged; due soon when one only hasn't recorded it.
 */
export function directivesBehindReminders(dirs: { number: string; title: string; comply_due: string | null; behind: { who: string; state: string }[] }[], users: number[]): Reminder[] {
  if (!users.length) return [];
  return dirs.filter((d) => d.behind.length).map((d) => ({
    ...ORG, kind: "Posture" as const, roles: [] as string[], users, due: d.comply_due,
    path: `/posture-reports/directives?q=${encodeURIComponent(d.number)}`,
    urgency: d.behind.some((b) => b.state !== "Not recorded") ? "Overdue" as const : "Due soon" as const,
    title: `${d.number}${d.title ? ` (${d.title})` : ""}: ${d.behind.slice(0, 3).map((b) => `${b.who} ${b.state.toLowerCase()}`).join("; ")}${d.behind.length > 3 ? `; and ${d.behind.length - 3} more` : ""}.`,
  }));
}

/**
 * Administrators: an organization below whose RAMP stopped pulling the targets and directives from here (no read for
 * two days on an active account). Disabling an account that no longer pulls ends it.
 */
export function stoppedPullReminders(ps: { name: string; last: string; late: boolean; active: boolean }[], users: number[]): Reminder[] {
  const late = ps.filter((p) => p.late && p.active);
  if (!users.length || !late.length) return [];
  return [{
    ...ORG, kind: "Posture" as const, roles: [] as string[], users, path: "/posture-reports#pulls", due: null, urgency: "Overdue" as const,
    title: `${late.length === 1 ? "An organization below has" : `${late.length} organizations below have`} stopped pulling targets and directives from here: ${late.slice(0, 3).map((p) => `${p.name} (last ${p.last.slice(0, 10)})`).join("; ")}${late.length > 3 ? "; …" : ""}. Check their token and connection, or disable the account if it no longer pulls.`,
  }];
}

/** This organization's own posture report to the organization above, when it is due soon, overdue or was never sent (administrators). */
export function dutyReminder(d: { every_days: number; to: string }, st: { state: string; due: string | null }, users: number[]): Reminder[] {
  if (!users.length || st.state === "On time") return [];
  const to = d.to.trim() || "the organization above";
  return [{
    ...ORG, kind: "Posture" as const, roles: [] as string[], users, path: "/metrics#duty", due: st.due,
    urgency: st.state === "Due soon" ? "Due soon" as const : "Overdue" as const,
    title: st.state === "Never sent" ? `A posture report to ${to} is expected every ${d.every_days} days and none has been produced yet.`
      : st.state === "Overdue" ? `The posture report to ${to} was due ${st.due}.` : `The next posture report to ${to} is due ${st.due}.`,
  }];
}
