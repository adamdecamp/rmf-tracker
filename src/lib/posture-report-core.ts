// Posture reports: how an organization gives its compliance posture to the larger organization it answers to. The
// subordinate organization exports a file from its security metrics (and, if it chooses, a summary per system); the
// headquarters installation imports the files and shows every organization's latest report side by side, combined, with
// its age and its change since the previous one. Files move by hand where networks are air-gapped. The SHA-256 checksum
// shows a file was not changed or damaged after it was produced; it is not a signature and proves nothing about who
// produced it. Pure.

import { createHash, createPrivateKey, createPublicKey, sign as cryptoSign, verify as cryptoVerify, type KeyObject } from "node:crypto";
import { isDate } from "./accred-core.ts";

export const POSTURE_FORMAT = "ramp-posture-report";
export const POSTURE_VERSION = 1;
/** Days after which a report is old (amber) and stale (red). */
export const POSTURE_OLD_DAYS = 45, POSTURE_STALE_DAYS = 90;

export type PostureMetric = { key: string; label: string; value: number; of?: number; better?: "up" | "down" };
export type PostureGroup = { title: string; metrics: PostureMetric[] };
export type PostureSystem = {
  name: string; acronym: string | null; impact: string | null; authorization: string; ato_expires: string | null;
  /** The control baseline's name (reports from before it was added have none). */
  baseline?: string;
  poam_open: number; poam_late: number; attention_red: number; attention_amber: number;
  accreditation: { program: string; standing: string }[];
  /** Controls in the baseline, the share implemented and the share assessed Satisfied (each counting not applicable), and those overdue for reassessment. */
  controls?: { total: number; implemented_pct: number; assessed_pct: number; overdue: number };
  /** Frameworks the system must meet besides its baseline (SP 800-171, CMMC), where each stands, and the latest score where scored. */
  frameworks?: { framework: string; state: string; score?: number; max?: number }[];
};
/**
 * Where an organization's systems stand on one security directive (a TASKORD, a CISA directive), counted over the systems
 * the report covers: done (compliant, mitigated or not applicable), reported not met, and still open, of which overdue or
 * not acknowledged past the acknowledge-by date.
 */
export type PostureDirective = {
  number: string; kind: string; title: string; issuer: string; issued_on: string | null; comply_due: string | null;
  closed: boolean; systems: number; done: number; not_met: number; open: number; overdue: number; not_acknowledged: number;
  /** When the organization sent its compliance report to the issuer, if it recorded one. */
  reported_on: string | null;
};
export const MAX_DIRECTIVES = 2000;

export type PostureReport = {
  format: typeof POSTURE_FORMAT; version: number;
  organization: string; unit: string | null; fisma_only: boolean;
  as_of: string; produced_by: string; classification: string;
  modules: string[];
  systems_count: number;
  attention: { red: number; amber: number; systems_red: number };
  metrics: PostureGroup[];
  /** Present only when the producer chose to include a summary per system. */
  systems?: PostureSystem[];
  /** Present only when the producer chose to include where its systems stand on each security directive (SI-5). */
  directives?: PostureDirective[];
  /**
   * The latest report this organization received from each organization below it, as received (each with its own
   * checksum), when the producer chose to pass them on; nested in turn up to MAX_DEPTH levels. Their figures cover their
   * own systems only, so a receiver keeps each as a report of its own and totals never count a system twice.
   */
  includes?: PostureReport[];
  /** The producer's own words: a statement on the report as a whole, and remarks on figures (for example why a target is missed, and the plan). */
  remarks?: PostureRemarks | undefined;
  sha256: string;
  /**
   * The producing installation's signature over the checksum, with its public key, when it has a signing key. Unlike the
   * checksum, it shows which key produced the report; who holds that key is confirmed out of band, by its fingerprint.
   */
  signature?: PostureSignature;
};

export type PostureSignature = { alg: "ES384" | "RS384" | "Ed25519"; public_key: string; fingerprint: string; value: string };

export type PostureRemarks = { statement?: string; figures?: Record<string, string> };
export const STATEMENT_MAX = 4000, REMARK_MAX = 1000;
/** Why remarks are malformed, or null. */
export function remarksProblem(x: unknown): string | null {
  const r = x as PostureRemarks | null;
  if (!r || typeof r !== "object" || Array.isArray(r)) return "The report's remarks are malformed.";
  if (r.statement !== undefined && (typeof r.statement !== "string" || r.statement.length > STATEMENT_MAX)) return `The report's statement is not text of at most ${STATEMENT_MAX} characters.`;
  if (r.figures !== undefined) {
    if (!r.figures || typeof r.figures !== "object" || Array.isArray(r.figures)) return "The report's remarks on figures are malformed.";
    for (const [k, v] of Object.entries(r.figures)) {
      if (!/^[a-z0-9_]{1,60}$/.test(k)) return `"${k.slice(0, 60)}" is not a figure key.`;
      if (typeof v !== "string" || !v.trim() || v.length > REMARK_MAX) return `The remark on ${k} is not text of 1 to ${REMARK_MAX} characters.`;
    }
  }
  return null;
}
/** The remark on one figure, or null. */
export const remarkOn = (r: Pick<PostureReport, "remarks">, key: string) => r.remarks?.figures?.[key] ?? null;

/** JSON with object keys sorted at every level, so the checksum doesn't depend on key order. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v);
}
/** The checksum over everything in the report except the checksum itself and the signature (which covers the checksum). */
export const checksum = (r: Omit<PostureReport, "sha256"> | PostureReport) => {
  const { sha256: _omit, signature: _sig, ...rest } = r as PostureReport;
  void _omit; void _sig;
  return createHash("sha256").update(canonical(rest)).digest("hex");
};
export const sealed = (r: Omit<PostureReport, "sha256">): PostureReport => ({ ...r, sha256: checksum(r) });

/** Why a file is not a usable posture report, or null. */
export const MAX_DEPTH = 4, MAX_INCLUDED = 500;

/** Every report a report carries, at any depth, with the organization it came through. */
export function flattenIncludes(r: PostureReport, via: string = r.organization): { report: PostureReport; via: string }[] {
  return (r.includes ?? []).flatMap((x) => [{ report: x, via }, ...flattenIncludes(x, x.organization)]);
}

export function reportProblem(x: unknown, depth = 0): string | null {
  const r = x as Partial<PostureReport> | null;
  if (!r || typeof r !== "object") return "That file is not a posture report.";
  if (r.format !== POSTURE_FORMAT) return "That file is not a RAMP posture report.";
  if (r.version !== POSTURE_VERSION) return `Posture report version ${String(r.version)} is not one this installation reads (it reads version ${POSTURE_VERSION}).`;
  if (typeof r.organization !== "string" || !r.organization.trim()) return "The report names no organization.";
  if (typeof r.as_of !== "string" || Number.isNaN(Date.parse(r.as_of))) return "The report has no valid date.";
  if (!Array.isArray(r.metrics) || r.metrics.some((g) => !g || typeof g.title !== "string" || !Array.isArray(g.metrics) || g.metrics.some((m) => typeof m?.key !== "string" || typeof m.value !== "number"))) return "The report's figures are malformed.";
  if (r.remarks !== undefined) { const p = remarksProblem(r.remarks); if (p) return p; }
  if (r.directives !== undefined && (!Array.isArray(r.directives) || r.directives.length > MAX_DIRECTIVES)) return `The report's directives are not a list of at most ${MAX_DIRECTIVES}.`;
  if (r.signature !== undefined) { const p = signatureProblem(r as PostureReport); if (p) return p; }
  if (typeof r.sha256 !== "string" || r.sha256 !== checksum(r as PostureReport)) return "The checksum doesn't match: the file was changed or damaged after it was produced.";
  if (r.includes !== undefined) {
    if (!Array.isArray(r.includes)) return "The reports it passes on are malformed.";
    if (depth >= MAX_DEPTH && r.includes.length) return `Reports are passed on through more than ${MAX_DEPTH} levels.`;
    if (flattenIncludes(r as PostureReport).length > MAX_INCLUDED) return `It passes on more than ${MAX_INCLUDED} reports.`;
    for (const inc of r.includes) { const p = reportProblem(inc, depth + 1); if (p) return `A report it passes on, from ${(inc as Partial<PostureReport>)?.organization ?? "an organization"}: ${p}`; }
  }
  return null;
}

export const ageDays = (asOf: string, today: string) => Math.floor((Date.parse(today.slice(0, 10)) - Date.parse(asOf.slice(0, 10))) / 86400_000);
export function freshness(asOf: string, today: string): { days: number; state: "Current" | "Old" | "Stale"; tone: "ok" | "warn" | "bad" } {
  const days = ageDays(asOf, today);
  return days > POSTURE_STALE_DAYS ? { days, state: "Stale", tone: "bad" } : days > POSTURE_OLD_DAYS ? { days, state: "Old", tone: "warn" } : { days, state: "Current", tone: "ok" };
}

/** One figure from a report by key (null when that report doesn't have it, as when its module is off there). */
export const figure = (r: Pick<PostureReport, "metrics">, key: string) => r.metrics.flatMap((g) => g.metrics).find((m) => m.key === key) ?? null;

/**
 * Every organization's figures added together, group by group in the order first seen. A figure counts only the reports
 * that have it, and says how many did, since organizations may use different modules.
 */
export type CombinedGroup = { title: string; metrics: (PostureMetric & { reports: number })[] };
export function combine(reports: Pick<PostureReport, "metrics">[]): CombinedGroup[] {
  const out = new Map<string, Map<string, PostureMetric & { reports: number }>>();
  for (const r of reports) for (const g of r.metrics) {
    const grp = out.get(g.title) ?? new Map();
    out.set(g.title, grp);
    for (const m of g.metrics) {
      const c = grp.get(m.key);
      if (!c) grp.set(m.key, { ...m, reports: 1 });
      else { c.value += m.value; if (m.of !== undefined) c.of = (c.of ?? 0) + m.of; c.reports++; }
    }
  }
  return [...out].map(([title, ms]) => ({ title, metrics: [...ms.values()] }));
}

/** A figure's change against the previous report (in points for shares), and whether that is better or worse. */
export function change(m: PostureMetric, prev: PostureMetric | null): { text: string; tone: "ok" | "bad" | "" } | null {
  if (!prev) return null;
  const share = m.of !== undefined && prev.of !== undefined;
  const now = share ? (m.of ? (m.value / m.of) * 100 : 0) : m.value, was = share ? (prev.of ? (prev.value / prev.of) * 100 : 0) : prev.value;
  const d = Math.round((now - was) * 10) / 10;
  if (!d) return { text: "no change", tone: "" };
  const good = m.better === "up" ? d > 0 : m.better === "down" ? d < 0 : null;
  return { text: `${d > 0 ? "+" : ""}${d}${share ? " pts" : ""}`, tone: good === null ? "" : good ? "ok" : "bad" };
}

/**
 * For each organization with an earlier report, the figures that got worse since it (by each figure's direction), the
 * largest change first, and how many got better; organizations with the most worse first. Organizations where nothing got
 * worse are left out.
 */
export type Mover = { key: string; label: string; group: string; text: string; size: number };
/** The figures that got worse and better from one set of figures to another (by each figure's direction), largest change first. */
export function compareFigures(now: PostureGroup[], before: Pick<PostureReport, "metrics">): { worse: Mover[]; better: Mover[] } {
  const worse: Mover[] = [], better: Mover[] = [];
  for (const g of now) for (const m of g.metrics) {
    const c = change(m, figure(before, m.key));
    if (c?.tone !== "bad" && c?.tone !== "ok") continue;
    (c.tone === "bad" ? worse : better).push({ key: m.key, label: m.label, group: g.title, text: c.text, size: Math.abs(parseFloat(c.text)) });
  }
  const by = (a: Mover, b: Mover) => b.size - a.size || a.label.localeCompare(b.label);
  return { worse: worse.sort(by), better: better.sort(by) };
}
export function worseSince(orgs: { latest: { id: number; organization: string; unit: string | null; as_of: string; report: Pick<PostureReport, "metrics"> }; previous: { as_of: string; report: Pick<PostureReport, "metrics"> } | null }[]) {
  const out: { report_id: number; organization: string; unit: string | null; as_of: string; since: string; worse: Mover[]; better: number }[] = [];
  for (const o of orgs) {
    if (!o.previous) continue;
    const c = compareFigures(o.latest.report.metrics, o.previous.report);
    if (!c.worse.length) continue;
    out.push({ report_id: o.latest.id, organization: o.latest.organization, unit: o.latest.unit, as_of: o.latest.as_of, since: o.previous.as_of, worse: c.worse, better: c.better.length });
  }
  return out.sort((a, b) => b.worse.length - a.worse.length || a.organization.localeCompare(b.organization));
}

/**
 * Each organization's latest report as one CSV row: who, when, how fresh, the attention counts, then every figure any of
 * them reports (a share as "value of of"); blank where an organization doesn't report a figure.
 */
export function postureCsvRows(latest: (Pick<PostureReport, "organization" | "unit" | "as_of" | "systems_count" | "attention" | "metrics" | "sha256" | "remarks"> & { came_through?: string | null })[], today: string, targets: PostureTargets = {}): string[][] {
  const cols: { key: string; label: string }[] = [];
  for (const r of latest) for (const g of r.metrics) for (const m of g.metrics) if (!cols.some((c) => c.key === m.key)) cols.push({ key: m.key, label: `${g.title}: ${m.label}` });
  const head = ["Organization", "Unit", "As of", "Days old", "Freshness", "Systems", "Red items", "Systems with red items", "Amber items", ...cols.map((c) => c.label), "Targets missed", "Statement", "Remarks", "Came through", "SHA-256"];
  return [head, ...latest.map((r) => {
    const f = freshness(r.as_of, today);
    return [r.organization, r.unit ?? "", r.as_of.slice(0, 10), String(f.days), f.state, String(r.systems_count), String(r.attention.red), String(r.attention.systems_red), String(r.attention.amber),
      ...cols.map((c) => { const m = figure(r, c.key); return !m ? "" : m.of !== undefined ? `${m.value} of ${m.of}` : String(m.value); }),
      targetChecks(r, targets).missed.map((c) => `${c.label} (${c.actual}${c.share ? "%" : ""}, target ${c.text})`).join("; "),
      r.remarks?.statement ?? "", Object.entries(r.remarks?.figures ?? {}).map(([k, t]) => `${cols.find((c) => c.key === k)?.label ?? k}: ${t}`).join("; "), r.came_through ?? "", r.sha256];
  })];
}

/* ---------- Targets the larger organization sets ---------- */

/**
 * Targets for figures, by key: a percentage for a share ("at least 95% authorized"), a count otherwise ("at most 0 KEV past
 * due"). Whether a target is a floor or a ceiling follows the figure's own direction (better up or down); figures with
 * no direction take no target.
 */
export type PostureTargets = Record<string, number>;
export type TargetCheck = { key: string; label: string; target: number; actual: number; share: boolean; met: boolean; text: string };

/** "at least 95%" or "at most 0", for a figure's target. */
export const targetText = (m: Pick<PostureMetric, "of" | "better">, target: number) => `${m.better === "down" ? "at most" : "at least"} ${target}${m.of !== undefined ? "%" : ""}`;

/** A figure against its target; null when there's no target, the figure has no direction, or a share has nothing to count. */
export function checkTarget(m: PostureMetric, targets: PostureTargets): TargetCheck | null {
  const target = targets[m.key];
  if (target === undefined || !m.better) return null;
  const share = m.of !== undefined;
  if (share && !m.of) return null;
  const actual = share ? Math.round((m.value / m.of!) * 1000) / 10 : m.value;
  const met = m.better === "down" ? actual <= target : actual >= target;
  return { key: m.key, label: m.label, target, actual, share, met, text: targetText(m, target) };
}

/** Every target a report can be judged on, and which it misses. */
export function targetChecks(r: Pick<PostureReport, "metrics">, targets: PostureTargets): { checks: TargetCheck[]; missed: TargetCheck[] } {
  const checks = r.metrics.flatMap((g) => g.metrics).map((m) => checkTarget(m, targets)).filter((c): c is TargetCheck => !!c);
  return { checks, missed: checks.filter((c) => !c.met) };
}

/** What's wrong with a set of targets, if anything: keys as figures use them, numbers not negative, shares at most 100. */
export function targetsProblem(t: PostureTargets, shares: Set<string>): string | null {
  for (const [k, v] of Object.entries(t)) {
    if (!/^[a-z0-9_]{1,60}$/.test(k)) return `"${k}" isn't a figure.`;
    if (!Number.isFinite(v) || v < 0) return "Targets are numbers, zero or more.";
    if (shares.has(k) && v > 100) return "A target for a share is a percentage, at most 100.";
  }
  return null;
}

/* ---------- Targets passed down to the organizations below ---------- */

export const TARGETS_FORMAT = "ramp-posture-targets";
/** The targets an organization sets for those it oversees, as a file they import, with a SHA-256 checksum and, when its RAMP has a signing key, a signature. */
export type TargetsFile = { format: typeof TARGETS_FORMAT; version: 1; organization: string; issued_at: string; issued_by: string; targets: PostureTargets; sha256: string; signature?: PostureSignature };
const targetsChecksum = (t: Omit<TargetsFile, "sha256"> | TargetsFile) => {
  const { sha256: _omit, signature: _sig, ...rest } = t as TargetsFile;
  void _omit; void _sig;
  return createHash("sha256").update(canonical(rest)).digest("hex");
};
export const sealTargets = (t: Omit<TargetsFile, "sha256">): TargetsFile => ({ ...t, sha256: targetsChecksum(t) });

/** Why a file is not a usable targets file, or null. */
export function targetsFileProblem(x: unknown): string | null {
  const t = x as Partial<TargetsFile> | null;
  if (!t || typeof t !== "object" || t.format !== TARGETS_FORMAT) return "That file is not a RAMP posture targets file.";
  if (t.version !== 1) return `Targets file version ${String(t.version)} is not one this installation reads (it reads version 1).`;
  if (typeof t.organization !== "string" || !t.organization.trim()) return "The file names no organization.";
  if (typeof t.issued_at !== "string" || Number.isNaN(Date.parse(t.issued_at))) return "The file has no valid date.";
  if (!t.targets || typeof t.targets !== "object" || Array.isArray(t.targets) || Object.values(t.targets).some((v) => typeof v !== "number")) return "The file's targets are malformed.";
  const prob = targetsProblem(t.targets, new Set());
  if (prob) return prob;
  if (typeof t.sha256 !== "string" || t.sha256 !== targetsChecksum(t as TargetsFile)) return "The checksum doesn't match: the file was changed or damaged after it was produced.";
  if (t.signature !== undefined) return checkSignature("ramp-posture-targets", t.sha256, t.signature, "targets file");
  return null;
}

/* ---------- Pulling reports from overseen installations (connected mode) ---------- */

export type PostureSourceInput = { name: string; url: string; token_env: string; unit: string; fisma: boolean; systems: boolean; include?: boolean; directives?: boolean };
const TOKEN_ENV = /^RMF_INTEG_[A-Z0-9_]{1,60}$/;

/** Why a reporting source can't be saved, or null. */
export function sourceProblem(x: PostureSourceInput): string | null {
  if (!x.name.trim() || x.name.length > 120) return "Name the organization (up to 120 characters).";
  let u: URL;
  try { u = new URL(x.url); } catch { return "Enter the organization's RAMP address, such as https://ramp.example.mil."; }
  if (u.protocol !== "https:") return "The address must use https.";
  if (u.username || u.password || u.search || u.hash) return "Enter only the address, without a user name, query or fragment.";
  if (!TOKEN_ENV.test(x.token_env)) return "Name the environment variable that holds their API token; it must start with RMF_INTEG_ (tokens are never stored in the database).";
  if (x.unit && !/^\d+$/.test(x.unit)) return "The unit is the number of an organization unit in their RAMP, or blank for the whole organization.";
  return null;
}

/** The posture report address at a source: its RAMP address plus the API path and the chosen selection. */
export function sourceReportUrl(x: Pick<PostureSourceInput, "url" | "unit" | "fisma" | "systems" | "include" | "directives">): string {
  const base = x.url.replace(/\/+$/, "");
  const q = new URLSearchParams(Object.entries({ unit: x.unit, fisma: x.fisma ? "1" : "", systems: x.systems ? "1" : "", directives: x.directives ? "1" : "", include: x.include ? "1" : "" }).filter(([, v]) => v));
  return `${base}/api/v1/posture-report${q.size ? `?${q}` : ""}`;
}

/* ---------- Expected reporters ---------- */

/** Days before a report falls due when it is marked "Due soon". */
export const EXPECT_SOON_DAYS = 7;
export type ExpectedReporter = { id: number; organization: string; unit: string | null; every_days: number; note: string };
export type ExpectedInput = { organization: string; unit: string; every_days: number; note: string };
export type ExpectedState = "Never reported" | "Overdue" | "Due soon" | "On time";
export type Reported = { id: number; organization: string; unit: string | null; as_of: string };
export type ExpectedRow = { expected: ExpectedReporter; state: ExpectedState; last: Reported | null; due: string | null; tone: "ok" | "warn" | "bad" };

const nameKey = (x: string | null | undefined) => (x ?? "").trim().toLowerCase().replace(/ +/g, " ");
const plusDays = (d: string, n: number) => new Date(Date.parse(d.slice(0, 10)) + n * 86400_000).toISOString().slice(0, 10);
const matches = (e: Pick<ExpectedReporter, "organization" | "unit">, r: Pick<Reported, "organization" | "unit">) =>
  nameKey(r.organization) === nameKey(e.organization) && (!nameKey(e.unit) || nameKey(r.unit) === nameKey(e.unit));

export function expectedProblem(x: ExpectedInput): string | null {
  if (!x.organization.trim()) return "Name the organization expected to report.";
  if (x.organization.length > 120 || x.unit.length > 120) return "Keep the organization and unit to 120 characters.";
  if (!Number.isInteger(x.every_days) || x.every_days < 1 || x.every_days > 400) return "Expect a report every 1 to 400 days.";
  if (x.note.length > 500) return "Keep the note to 500 characters.";
  return null;
}

const ORDER: Record<ExpectedState, number> = { "Never reported": 0, Overdue: 1, "Due soon": 2, "On time": 3 };
/**
 * Whether each organization expected to report has sent its latest report in time: the next is due `every_days` after the
 * newest one received (directly or passed on). An entry without a unit takes the organization's newest report under any unit.
 */
export function expectedStatus(exp: ExpectedReporter[], reports: Reported[], today: string): ExpectedRow[] {
  return exp.map((e): ExpectedRow => {
    const last = reports.filter((r) => matches(e, r)).sort((a, b) => b.as_of.localeCompare(a.as_of))[0] ?? null;
    if (!last) return { expected: e, state: "Never reported", last: null, due: null, tone: "bad" };
    const due = plusDays(last.as_of, e.every_days), left = ageDays(today, due);
    const state: ExpectedState = left < 0 ? "Overdue" : left <= EXPECT_SOON_DAYS ? "Due soon" : "On time";
    return { expected: e, state, last, due, tone: state === "Overdue" ? "bad" : state === "Due soon" ? "warn" : "ok" };
  }).sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.expected.organization.localeCompare(b.expected.organization) || (a.expected.unit ?? "").localeCompare(b.expected.unit ?? ""));
}

/** Organizations (and units) that report but aren't on the expected list, newest report of each; none while the list is empty. */
export function unexpectedReporters(exp: Pick<ExpectedReporter, "organization" | "unit">[], reports: Reported[]): Reported[] {
  if (!exp.length) return [];
  const by = new Map<string, Reported>();
  for (const r of reports) {
    if (exp.some((e) => matches(e, r))) continue;
    const k = `${nameKey(r.organization)}|${nameKey(r.unit)}`, had = by.get(k);
    if (!had || r.as_of > had.as_of) by.set(k, r);
  }
  return [...by.values()].sort((a, b) => a.organization.localeCompare(b.organization));
}

/* ---------- This organization's own duty to report upward ---------- */

/** How often this organization sends its posture report to the organization above, as that organization asked. */
export type ReportingDuty = { every_days: number; to: string; note: string };
export type DutyState = "Never sent" | "Overdue" | "Due soon" | "On time";

export function dutyProblem(x: ReportingDuty): string | null {
  if (!Number.isInteger(x.every_days) || x.every_days < 1 || x.every_days > 400) return "Report every 1 to 400 days.";
  if (x.to.length > 120) return "Keep the organization's name to 120 characters.";
  if (x.note.length > 500) return "Keep the note to 500 characters.";
  return null;
}

/** When the next report is due: `every_days` after the last one was produced for the organization above (downloaded or pulled). */
export function dutyStatus(d: Pick<ReportingDuty, "every_days">, lastSent: string | null, today: string): { state: DutyState; due: string | null; tone: "ok" | "warn" | "bad" } {
  if (!lastSent) return { state: "Never sent", due: null, tone: "bad" };
  const due = plusDays(lastSent, d.every_days), left = ageDays(today, due);
  const state: DutyState = left < 0 ? "Overdue" : left <= EXPECT_SOON_DAYS ? "Due soon" : "On time";
  return { state, due, tone: state === "Overdue" ? "bad" : state === "Due soon" ? "warn" : "ok" };
}

/* ---------- Every system the organizations below reported ---------- */

export type SystemFlagKind = "authorization" | "attention" | "frameworks" | "controls";
export type SystemFlag = { kind: SystemFlagKind; text: string; tone: "bad" | "warn" };
export type ReportedSystemRow = {
  report_id: number; organization: string; unit: string | null; as_of: string; came_through: string | null;
  system: PostureSystem; flags: SystemFlag[];
};
export const SYSTEM_SHOWS = [["all", "All systems"], ["flagged", "Anything flagged"], ["authorization", "Authorization"], ["attention", "Red items or late POA&M"], ["frameworks", "Frameworks not met"], ["controls", "Controls overdue"]] as const;
export type SystemShow = (typeof SYSTEM_SHOWS)[number][0];
const AUTHORIZED = ["ATO", "ATO with Conditions", "IATT"];
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const day = (v: unknown) => (/^\d{4}-\d{2}-\d{2}/.test(str(v)) && isDate(str(v).slice(0, 10)) ? str(v).slice(0, 10) : null);

/** One system from a received report, with anything missing or of the wrong type made safe to show (reports come from elsewhere). */
export function safeSystem(x: unknown): PostureSystem | null {
  const s = x as Partial<PostureSystem> | null;
  if (!s || typeof s !== "object" || typeof s.name !== "string" || !s.name.trim()) return null;
  const c = s.controls;
  return {
    name: s.name, acronym: str(s.acronym) || null, impact: str(s.impact) || null, authorization: str(s.authorization) || "Unknown",
    ...(str(s.baseline) ? { baseline: str(s.baseline).slice(0, 200) } : {}),
    ato_expires: day(s.ato_expires),
    poam_open: num(s.poam_open), poam_late: num(s.poam_late), attention_red: num(s.attention_red), attention_amber: num(s.attention_amber),
    accreditation: Array.isArray(s.accreditation) ? s.accreditation.filter((a) => a && typeof a === "object").map((a) => ({ program: str(a.program), standing: str(a.standing) })) : [],
    ...(c && typeof c === "object" ? { controls: { total: num(c.total), implemented_pct: num(c.implemented_pct), assessed_pct: num(c.assessed_pct), overdue: num(c.overdue) } } : {}),
    ...(Array.isArray(s.frameworks) ? { frameworks: s.frameworks.filter((f) => f && typeof f === "object").map((f) => ({ framework: str(f.framework), state: str(f.state), ...(typeof f.score === "number" && typeof f.max === "number" ? { score: f.score, max: f.max } : {}) })) } : {}),
  };
}

/** What needs attention on one reported system, as of today. */
export function systemFlags(s: PostureSystem, today: string): SystemFlag[] {
  const out: SystemFlag[] = [];
  if (AUTHORIZED.includes(s.authorization)) {
    if (s.ato_expires && s.ato_expires < today) out.push({ kind: "authorization", text: `Authorization expired ${s.ato_expires}`, tone: "bad" });
    else if (s.ato_expires && ageDays(today, s.ato_expires) <= 90) out.push({ kind: "authorization", text: `Authorization expires ${s.ato_expires}`, tone: "warn" });
  } else out.push({ kind: "authorization", text: s.authorization === "Unknown" ? "Authorization not reported" : s.authorization, tone: "bad" });
  if (s.attention_red) out.push({ kind: "attention", text: `${s.attention_red} red item${s.attention_red === 1 ? "" : "s"}`, tone: "bad" });
  if (s.poam_late) out.push({ kind: "attention", text: `${s.poam_late} late POA&M item${s.poam_late === 1 ? "" : "s"}`, tone: "warn" });
  for (const f of s.frameworks ?? []) if (f.state !== "Met" && f.state !== "Conditional" && f.state !== "Assessed") out.push({ kind: "frameworks", text: `${f.framework}: ${f.state}`, tone: "bad" });
  if (s.controls?.overdue) out.push({ kind: "controls", text: `${s.controls.overdue} control${s.controls.overdue === 1 ? "" : "s"} overdue for reassessment`, tone: "warn" });
  return out;
}

/**
 * Every system in the latest report of each organization that included a summary per system, most flagged first.
 * `without` names the organizations whose latest report has no summary.
 */
export function reportedSystems(latest: { id: number; organization: string; unit: string | null; as_of: string; came_through: string | null; report: Pick<PostureReport, "systems"> }[], today: string) {
  const rows: ReportedSystemRow[] = [], without: string[] = [];
  for (const r of latest) {
    if (!Array.isArray(r.report.systems)) { without.push(`${r.organization}${r.unit ? ` (${r.unit})` : ""}`); continue; }
    for (const x of r.report.systems) { const s = safeSystem(x); if (s) rows.push({ report_id: r.id, organization: r.organization, unit: r.unit, as_of: r.as_of, came_through: r.came_through, system: s, flags: systemFlags(s, today) }); }
  }
  const bad = (x: ReportedSystemRow) => x.flags.filter((f) => f.tone === "bad").length;
  rows.sort((a, b) => bad(b) - bad(a) || b.flags.length - a.flags.length || a.organization.localeCompare(b.organization) || a.system.name.localeCompare(b.system.name));
  return { rows, without };
}

/** The rows a filter and a search (system, acronym or organization) leave. */
export function filterSystems(rows: ReportedSystemRow[], show: SystemShow, q = ""): ReportedSystemRow[] {
  const k = q.trim().toLowerCase();
  return rows.filter((r) => (show === "all" || (show === "flagged" ? r.flags.length > 0 : r.flags.some((f) => f.kind === show)))
    && (!k || [r.system.name, r.system.acronym ?? "", r.organization, r.unit ?? ""].some((v) => v.toLowerCase().includes(k))));
}

export function systemsCsvRows(rows: ReportedSystemRow[]): string[][] {
  return [["Organization", "Unit", "Report as of", "Came through", "System", "Acronym", "Impact", "Baseline", "Authorization", "Authorization expires", "POA&M open", "POA&M late", "Red items", "Amber items",
    "Controls", "Implemented %", "Assessed %", "Controls overdue", "Frameworks", "Accreditation", "Flags"],
  ...rows.map((r) => { const s = r.system; return [r.organization, r.unit ?? "", r.as_of.slice(0, 10), r.came_through ?? "", s.name, s.acronym ?? "", s.impact ?? "", s.baseline ?? "", s.authorization, s.ato_expires ?? "",
    String(s.poam_open), String(s.poam_late), String(s.attention_red), String(s.attention_amber),
    s.controls ? String(s.controls.total) : "", s.controls ? String(s.controls.implemented_pct) : "", s.controls ? String(s.controls.assessed_pct) : "", s.controls ? String(s.controls.overdue) : "",
    (s.frameworks ?? []).map((f) => `${f.framework}: ${f.state}${f.score != null && f.max ? ` (${f.score} of ${f.max})` : ""}`).join("; "),
    s.accreditation.map((a) => `${a.program}: ${a.standing}`).join("; "), r.flags.map((f) => f.text).join("; ")]; })];
}

/* ---------- Security directives across every organization ---------- */

const count = (v: unknown) => Math.max(0, Math.floor(num(v)));

/** One directive from a received report, made safe to show; null without a number. */
export function safeDirective(x: unknown): PostureDirective | null {
  const d = x as Partial<PostureDirective> | null;
  if (!d || typeof d !== "object" || typeof d.number !== "string" || !d.number.trim()) return null;
  return {
    number: d.number.trim().slice(0, 100), kind: str(d.kind).slice(0, 60), title: str(d.title).slice(0, 300), issuer: str(d.issuer).slice(0, 200),
    issued_on: day(d.issued_on), comply_due: day(d.comply_due), closed: d.closed === true,
    systems: count(d.systems), done: count(d.done), not_met: count(d.not_met), open: count(d.open), overdue: count(d.overdue), not_acknowledged: count(d.not_acknowledged),
    reported_on: day(d.reported_on),
  };
}

/** The same directive recorded by different organizations: its number, case and spacing aside. */
export const directiveKey = (number: string) => number.trim().toLowerCase().replace(/\s+/g, " ");

export type DirOrgState = { state: "Not met" | "Overdue" | "Not acknowledged" | "Open" | "Done" | "Closed" | "Not recorded" | "No systems"; tone: "ok" | "warn" | "bad" | "" };
/** Where one organization stands on a directive (null: its report has directives, but not this one). */
export function dirOrgState(d: PostureDirective | null): DirOrgState {
  if (!d) return { state: "Not recorded", tone: "warn" };
  if (!d.systems) return { state: "No systems", tone: "" };
  if (d.not_met) return { state: "Not met", tone: "bad" };
  if (d.closed) return { state: d.open ? "Closed" : "Done", tone: d.open ? "" : "ok" };
  if (d.overdue) return { state: "Overdue", tone: "bad" };
  if (d.not_acknowledged) return { state: "Not acknowledged", tone: "bad" };
  if (d.open) return { state: "Open", tone: "" };
  return { state: "Done", tone: "ok" };
}
const RANK: Record<DirOrgState["state"], number> = { "Not met": 0, Overdue: 1, "Not acknowledged": 2, "Not recorded": 3, Open: 4, Closed: 5, "No systems": 6, Done: 7 };

export type DirOrgRow = { report_id: number; organization: string; unit: string | null; as_of: string; came_through: string | null; d: PostureDirective | null; st: DirOrgState };
export type DirectiveHead = Pick<PostureDirective, "number" | "title" | "kind" | "issuer" | "comply_due">;
export type ReportedDirective = DirectiveHead & {
  key: string;
  /** Open here and passed on from here, so each organization reporting directives is expected to have it. */
  ours: boolean;
  orgs: DirOrgRow[];
  totals: { systems: number; done: number; not_met: number; open: number; overdue: number };
  /** Organizations not done: not met, overdue, not acknowledged, or not recorded. */
  behind: number;
};

/**
 * Every directive in the latest report of each organization that included its directives, with each organization's
 * standing, worst first. An open directive passed on from here (`ours`) also lists the reporting organizations that
 * never recorded it. `without` names the organizations whose latest report has no directives.
 */
export function reportedDirectives(
  latest: { id: number; organization: string; unit: string | null; as_of: string; came_through: string | null; report: Pick<PostureReport, "directives"> }[],
  ours: DirectiveHead[] = [],
): { directives: ReportedDirective[]; without: string[] } {
  const by = new Map<string, ReportedDirective>(), without: string[] = [], reporting: typeof latest = [];
  const entry = (d: DirectiveHead) => {
    const k = directiveKey(d.number);
    let e = by.get(k);
    if (!e) { e = { key: k, number: d.number, title: d.title, kind: d.kind, issuer: d.issuer, comply_due: d.comply_due, ours: false, orgs: [], totals: { systems: 0, done: 0, not_met: 0, open: 0, overdue: 0 }, behind: 0 }; by.set(k, e); }
    return e;
  };
  for (const r of latest) {
    if (!Array.isArray(r.report.directives)) { without.push(`${r.organization}${r.unit ? ` (${r.unit})` : ""}`); continue; }
    reporting.push(r);
    const seen = new Set<string>();
    for (const x of r.report.directives) {
      const d = safeDirective(x);
      if (!d || seen.has(directiveKey(d.number))) continue;
      seen.add(directiveKey(d.number));
      const e = entry(d);
      if (!e.title && d.title) e.title = d.title;
      e.orgs.push({ report_id: r.id, organization: r.organization, unit: r.unit, as_of: r.as_of, came_through: r.came_through, d, st: dirOrgState(d) });
    }
  }
  for (const o of ours) {
    const e = entry(o);
    // This organization's own record names it best.
    Object.assign(e, { ours: true, number: o.number, title: o.title || e.title, kind: o.kind || e.kind, issuer: o.issuer || e.issuer, comply_due: o.comply_due ?? e.comply_due });
    const have = new Set(e.orgs.map((x) => x.report_id));
    for (const r of reporting) if (!have.has(r.id)) e.orgs.push({ report_id: r.id, organization: r.organization, unit: r.unit, as_of: r.as_of, came_through: r.came_through, d: null, st: dirOrgState(null) });
  }
  const out = [...by.values()];
  for (const e of out) {
    e.orgs.sort((a, b) => RANK[a.st.state] - RANK[b.st.state] || a.organization.localeCompare(b.organization));
    for (const o of e.orgs) if (o.d) for (const k of ["systems", "done", "not_met", "open", "overdue"] as const) e.totals[k] += o.d[k];
    e.behind = e.orgs.filter((o) => RANK[o.st.state] <= RANK["Not recorded"]).length;
  }
  out.sort((a, b) => b.behind - a.behind || (a.comply_due ?? "9999").localeCompare(b.comply_due ?? "9999") || a.number.localeCompare(b.number));
  return { directives: out, without };
}

/* ---------- Who pulls from here (the organizations below, through the API) ---------- */

/** The API reads an organization below makes when it pulls from here, by audit action. */
export const PULL_ACTIONS = { "API: read posture targets": "targets", "API: read passed-on directives": "directives" } as const;
/** A daily pull is late after this many hours without one (a day, plus slack for the half-hourly schedule and retries). */
export const PULL_LATE_HOURS = 48;
export type PullRead = { user_id: number | null; username: string | null; name: string | null; active: number | null; action: string; last: string; n: number };
export type Puller = { user_id: number | null; name: string; active: boolean; targets: string | null; directives: string | null; reads: number; last: string; late: boolean };

/** One row per account that pulled from here, latest first: when it last read the targets and the directives, and whether it is late. */
export function pullers(rows: PullRead[], now: Date): Puller[] {
  const by = new Map<string, Puller>();
  for (const r of rows) {
    const kind = PULL_ACTIONS[r.action as keyof typeof PULL_ACTIONS];
    if (!kind) continue;
    const k = String(r.user_id ?? r.username ?? "?");
    const p = by.get(k) ?? { user_id: r.user_id, name: r.name || r.username || "Unknown account", active: r.active !== 0, targets: null, directives: null, reads: 0, last: "", late: false };
    if (!p[kind] || r.last > p[kind]!) p[kind] = r.last;
    p.reads += r.n;
    if (r.last > p.last) p.last = r.last;
    by.set(k, p);
  }
  const cut = new Date(now.getTime() - PULL_LATE_HOURS * 3_600_000).toISOString().slice(0, 19).replace("T", " ");
  return [...by.values()].map((p) => ({ ...p, late: p.last < cut })).sort((a, b) => b.last.localeCompare(a.last));
}

/** Why a passed-on directives answer from the organization above can't be used, or null. */
/** The passed-on directives as served to the organizations below: sealed with a checksum, and signed when a key is set. */
export const PASSED_ON_FORMAT = "ramp-passed-on-directives";
export type PassedOnFile = { format: typeof PASSED_ON_FORMAT; version: 1; organization: string; as_of: string; classification?: string; head: string[]; rows: string[][];
  closed: { number: string; closed_at: string | null; note: string }[]; sha256: string; signature?: PostureSignature };
const passedOnChecksum = (x: object) => {
  const { sha256: _s, signature: _g, ...rest } = x as { sha256?: unknown; signature?: unknown };
  void _s; void _g;
  return createHash("sha256").update(canonical(rest)).digest("hex");
};
export const sealPassedOn = (x: Omit<PassedOnFile, "sha256" | "signature">): PassedOnFile => ({ ...x, sha256: passedOnChecksum(x) });
/** The passed-on directives with their signature added (they must already be sealed). */
export const signPassedOn = (x: PassedOnFile, privatePem: string): PassedOnFile => ({ ...x, signature: makeSignature("ramp-passed-on-directives", x.sha256, privatePem) });

/** Why an answer of passed-on directives can't be used; an older RAMP above sends it unsealed and unsigned. */
export function passedOnProblem(b: unknown): string | null {
  if (!b || typeof b !== "object") return "the answer isn't an object";
  const x = b as { head?: unknown; rows?: unknown };
  const strs = (a: unknown) => Array.isArray(a) && a.every((v) => typeof v === "string");
  if (!strs(x.head) || !(x.head as string[]).length) return "the answer has no column names";
  if (!Array.isArray(x.rows) || !x.rows.every(strs)) return "the answer's rows aren't lists of text";
  if (x.rows.length > MAX_DIRECTIVES) return `more than ${MAX_DIRECTIVES} directives`;
  const cl = (b as { closed?: unknown }).closed;
  if (cl !== undefined) {
    if (!Array.isArray(cl) || cl.length > MAX_DIRECTIVES) return "the closed directives aren't a list";
    if (!cl.every((c) => c && typeof c === "object" && typeof (c as { number?: unknown }).number === "string" && ["string", "undefined"].includes(typeof (c as { note?: unknown }).note) && ["string", "object", "undefined"].includes(typeof (c as { closed_at?: unknown }).closed_at))) return "a closed directive has no number";
  }
  const s = b as { sha256?: unknown; signature?: unknown };
  if (s.sha256 === undefined) return s.signature === undefined ? null : "the answer is signed but has no checksum";
  if (typeof s.sha256 !== "string" || s.sha256 !== passedOnChecksum(b)) return "the checksum doesn't match: the directives were changed or damaged on the way";
  if (s.signature !== undefined) { const p = checkSignature("ramp-passed-on-directives", s.sha256, s.signature, "directives"); if (p) return p.replace(/^The /, "the ").replace(/\.$/, ""); }
  return null;
}

export const DIRECTIVE_SHOWS = [["all", "All directives"], ["behind", "An organization behind"], ["ours", "Passed on from here"]] as const;
export type DirectiveShow = (typeof DIRECTIVE_SHOWS)[number][0];
/** The directives a filter and a search (number, title, issuer or organization) leave. */
export function filterDirectives(xs: ReportedDirective[], show: DirectiveShow, q = ""): ReportedDirective[] {
  const k = q.trim().toLowerCase();
  return xs.filter((x) => (show === "all" || (show === "behind" ? x.behind > 0 : x.ours))
    && (!k || [x.number, x.title, x.issuer, ...x.orgs.map((o) => o.organization)].some((v) => v.toLowerCase().includes(k))));
}

export function directivesCsvRows(xs: ReportedDirective[]): string[][] {
  return [["Directive", "Kind", "Title", "Issuer", "Compliance date", "Passed on from here", "Organization", "Unit", "Report as of", "Came through", "Standing", "Systems", "Done", "Not met", "Open", "Overdue", "Not acknowledged", "Reported to issuer"],
    ...xs.flatMap((x) => x.orgs.map((o) => [x.number, x.kind, x.title, x.issuer, x.comply_due ?? "", x.ours ? "Yes" : "No", o.organization, o.unit ?? "", o.as_of.slice(0, 10), o.came_through ?? "", o.st.state,
      ...(o.d ? [o.d.systems, o.d.done, o.d.not_met, o.d.open, o.d.overdue, o.d.not_acknowledged].map(String) : ["", "", "", "", "", ""]), o.d?.reported_on ?? ""]))];
}

/* ---------- One figure across every organization ---------- */

export type RankRow = {
  report_id: number; organization: string; unit: string | null; as_of: string;
  m: PostureMetric | null; level: number | null; change: ReturnType<typeof change>; check: TargetCheck | null; remark: string | null;
};
/** Where a figure stands for one report: its share as a percentage (one decimal), or its count; null when there's nothing to compare. */
export const levelOf = (m: PostureMetric | null) => (!m ? null : m.of !== undefined ? (m.of ? Math.round((m.value / m.of) * 1000) / 10 : null) : m.value);

/**
 * One figure from each organization's latest report, worst first (by its direction: the highest where lower is better, the
 * lowest where higher is better), with its change since that organization's previous report, its target and any remark.
 * Organizations whose report doesn't carry it (a module off there) come last.
 */
export function figureRanking(orgs: { latest: { id: number; organization: string; unit: string | null; as_of: string; report: Pick<PostureReport, "metrics" | "remarks"> }; previous: { report: Pick<PostureReport, "metrics"> } | null }[], key: string, targets: PostureTargets = {}) {
  let label = key, group = "", better: PostureMetric["better"], share = false;
  for (const o of orgs) for (const g of o.latest.report.metrics) for (const m of g.metrics) if (m.key === key && !group) { label = m.label; group = g.title; better = m.better; share = m.of !== undefined; }
  const rows: RankRow[] = orgs.map((o) => {
    const m = figure(o.latest.report, key);
    return { report_id: o.latest.id, organization: o.latest.organization, unit: o.latest.unit, as_of: o.latest.as_of, m, level: levelOf(m),
      change: m && o.previous ? change(m, figure(o.previous.report, key)) : null, check: m ? checkTarget(m, targets) : null, remark: remarkOn(o.latest.report, key) };
  });
  const dir = better === "up" ? 1 : -1;
  rows.sort((a, b) => (a.level === null ? 1 : 0) - (b.level === null ? 1 : 0) || (a.level !== null && b.level !== null ? dir * (a.level - b.level) : 0) || a.organization.localeCompare(b.organization));
  return { key, label, group, better, share, found: !!group, rows };
}

/** How many of an organization's reports a trend covers. */
export const TREND_POINTS = 6;
export type TrendPoint = { as_of: string; level: number };
/**
 * One figure over an organization's latest reports (given newest first), oldest first, skipping reports without it, and
 * whether it got better or worse from the first point to the last, by the figure's direction.
 */
export function figureTrend(history: { as_of: string; report: Pick<PostureReport, "metrics"> }[], key: string, better?: PostureMetric["better"], n = TREND_POINTS) {
  const points: TrendPoint[] = [];
  for (const h of history) {
    if (points.length >= n) break;
    const l = levelOf(figure(h.report, key));
    if (l !== null) points.push({ as_of: h.as_of.slice(0, 10), level: l });
  }
  points.reverse();
  const d = points.length > 1 ? (points.at(-1)?.level ?? 0) - (points[0]?.level ?? 0) : 0;
  const word = points.length < 2 ? null : !d ? "Steady" : !better ? (d > 0 ? "Rising" : "Falling") : (d > 0) === (better === "up") ? "Improving" : "Worsening";
  return { points, word, tone: word === "Improving" ? "ok" as const : word === "Worsening" ? "bad" as const : "" as const };
}

/** Every figure the latest reports carry, by group in the order first seen, for choosing one to compare. */
export function figureChoices(reports: Pick<PostureReport, "metrics">[]) {
  const groups: { title: string; metrics: { key: string; label: string }[] }[] = [];
  const seen = new Set<string>();
  for (const r of reports) for (const g of r.metrics) for (const m of g.metrics) {
    if (seen.has(m.key)) continue;
    seen.add(m.key);
    let grp = groups.find((x) => x.title === g.title);
    if (!grp) groups.push(grp = { title: g.title, metrics: [] });
    grp.metrics.push({ key: m.key, label: m.label });
  }
  return groups;
}


/* ---------- Signatures ---------- */

/** What is signed: the checksum, with a prefix naming the kind of file, so a signature can't be taken for one over anything else. */
type SignedKind = "ramp-posture-report" | "ramp-posture-targets" | "ramp-passed-on-directives";
const signedText = (kind: SignedKind, sha256: string) => Buffer.from(`${kind}:${sha256}`, "utf8");
const ALG: Record<string, { alg: PostureSignature["alg"]; hash: string | null }> = { ec: { alg: "ES384", hash: "sha384" }, rsa: { alg: "RS384", hash: "sha384" }, ed25519: { alg: "Ed25519", hash: null } };

/** SHA-256 of the public key (its DER SubjectPublicKeyInfo), in hex: what is compared when a key is trusted. */
export const keyFingerprint = (k: KeyObject) => createHash("sha256").update(k.export({ type: "spki", format: "der" })).digest("hex");
/** A fingerprint for reading aloud or comparing by eye: groups of four. */
export const fingerprintText = (fp: string) => fp.toUpperCase().match(/.{1,4}/g)?.join(" ") ?? fp;

/** The public key, its fingerprint and the algorithm for a private key given as PEM; throws when the key won't do. */
export function signingKeyInfo(privatePem: string) {
  let k: KeyObject;
  try { k = createPrivateKey(privatePem); } catch { throw new Error("The signing key file isn't a private key in PEM form (an encrypted key isn't supported)."); }
  const a = ALG[k.asymmetricKeyType ?? ""];
  if (!a) throw new Error(`A ${k.asymmetricKeyType} key can't sign posture reports; use an ECDSA (P-256, P-384 or P-521), RSA (3072 bits or more) or Ed25519 key.`);
  if (k.asymmetricKeyType === "rsa" && (k.asymmetricKeyDetails?.modulusLength ?? 0) < 3072) throw new Error("An RSA signing key must be 3072 bits or more.");
  const pub = createPublicKey(k);
  return { key: k, pub, alg: a, fingerprint: keyFingerprint(pub), public_key: pub.export({ type: "spki", format: "pem" }).toString() };
}

function makeSignature(kind: SignedKind, sha256: string, privatePem: string): PostureSignature {
  const i = signingKeyInfo(privatePem);
  return { alg: i.alg.alg, public_key: i.public_key, fingerprint: i.fingerprint, value: cryptoSign(i.alg.hash, signedText(kind, sha256), i.key).toString("base64") };
}

/** The report with its signature added (it must already be sealed). */
export const signReport = (r: PostureReport, privatePem: string): PostureReport => ({ ...r, signature: makeSignature("ramp-posture-report", r.sha256, privatePem) });
/** The targets file with its signature added (it must already be sealed). */
export const signTargets = (t: TargetsFile, privatePem: string): TargetsFile => ({ ...t, signature: makeSignature("ramp-posture-targets", t.sha256, privatePem) });

function checkSignature(kind: SignedKind, sha256: string, sig: unknown, what: string): string | null {
  const g = sig as Partial<PostureSignature> | null;
  if (!g || typeof g !== "object" || typeof g.public_key !== "string" || typeof g.value !== "string" || typeof g.fingerprint !== "string" || typeof g.alg !== "string") return `The ${what}'s signature is malformed.`;
  let pub: KeyObject;
  try { pub = createPublicKey(g.public_key); } catch { return `The ${what}'s signature carries no usable public key.`; }
  const a = ALG[pub.asymmetricKeyType ?? ""];
  if (!a || a.alg !== g.alg) return `The ${what}'s signature names an algorithm that doesn't fit its key.`;
  if (keyFingerprint(pub) !== g.fingerprint.toLowerCase()) return `The ${what}'s signature names a fingerprint that isn't its key's.`;
  let ok = false;
  try { ok = cryptoVerify(a.hash, signedText(kind, sha256), pub, Buffer.from(g.value, "base64")); } catch { ok = false; }
  return ok ? null : `The signature doesn't verify: the ${what} was changed after it was signed, or wasn't signed with that key.`;
}

/** Why a report's signature is unusable, or null when it verifies against the public key it carries. */
export const signatureProblem = (r: PostureReport): string | null => checkSignature("ramp-posture-report", String(r.sha256), r.signature, "report");

/** How far a report's signature can be relied on, given the keys this installation trusts (fingerprint to organization). */
export type SignatureState = { state: "Trusted" | "Other organization's key" | "Unregistered key" | "Unsigned"; tone: "ok" | "warn" | "bad"; fingerprint: string | null; registeredTo: string | null };
export function signatureState(r: { organization: string; signature?: PostureSignature | undefined }, trusted: Map<string, string>): SignatureState {
  const fp = r.signature?.fingerprint?.toLowerCase() ?? null;
  if (!fp) return { state: "Unsigned", tone: "warn", fingerprint: null, registeredTo: null };
  const org = trusted.get(fp) ?? null;
  if (!org) return { state: "Unregistered key", tone: "warn", fingerprint: fp, registeredTo: null };
  return nameKey(org) === nameKey(r.organization) ? { state: "Trusted", tone: "ok", fingerprint: fp, registeredTo: org } : { state: "Other organization's key", tone: "bad", fingerprint: fp, registeredTo: org };
}
