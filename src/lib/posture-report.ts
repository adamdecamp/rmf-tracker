import "server-only";
import fs from "node:fs";
import { createPublicKey } from "node:crypto";
import { all, get, getSetting, run, setSetting, tx } from "./db";
import { audit, type User } from "./auth";
import { orgMetrics } from "./metrics";
import { portfolioRows, flags } from "./portfolio";
import { systemIdsUnder, unitPath } from "./orgs";
import { enabledModules } from "./modules";
import { allPrograms, activePrograms, standing } from "./accred";
import { systemStandings } from "./frameworks";
import { directiveSummary, type Directive, type DirResponse } from "./directives-core";
import { sealed, reportProblem, flattenIncludes, expectedProblem, expectedStatus, unexpectedReporters, targetsProblem, sealTargets, targetsFileProblem, signReport, signTargets, signingKeyInfo, signatureState, keyFingerprint, remarksProblem, dutyProblem, dutyStatus, type ReportingDuty, STATEMENT_MAX, REMARK_MAX, TARGETS_FORMAT, type PostureRemarks, type TargetsFile, type PostureTargets, type PostureMetric, type PostureReport, type PostureSystem, type PostureDirective, type DirectiveHead, type ExpectedReporter, type ExpectedInput, type Reported, PULL_ACTIONS, pullers, type PullRead, sealPassedOn, signPassedOn, type PassedOnFile } from "./posture-report-core";
export * from "./posture-report-core";

export type PostureOptions = { unit: number | null; fismaOnly: boolean; systems: boolean; directives?: boolean; includeReceived?: boolean };

/** Days a closed directive stays in reports, so the organization above sees how it ended. */
export const CLOSED_DIRECTIVE_DAYS = 365;

/**
 * Where the given systems stand on each security directive that applies to at least one of them: open directives, and
 * those closed within CLOSED_DIRECTIVE_DAYS. Empty when the directives module is off.
 */
export function postureDirectives(systemIds: Set<number>, now = new Date()): PostureDirective[] {
  if (!enabledModules().has("directives") || !systemIds.size) return [];
  const day = now.toISOString().slice(0, 10), since = new Date(now.getTime() - CLOSED_DIRECTIVE_DAYS * 86400_000).toISOString().slice(0, 10);
  const responses = new Map<number, DirResponse[]>(), onAny = new Set<number>();
  for (const r of all<DirResponse>("SELECT r.* FROM directive_systems r JOIN systems s ON s.id = r.system_id WHERE s.disposed_at IS NULL")) {
    onAny.add(r.directive_id);
    if (!systemIds.has(r.system_id)) continue;
    responses.set(r.directive_id, [...(responses.get(r.directive_id) ?? []), r]);
  }
  return all<Directive & { closed_at: string | null }>("SELECT * FROM directives WHERE status <> 'Closed' OR substr(COALESCE(closed_at, ''), 1, 10) >= ? ORDER BY COALESCE(comply_due, '9999'), number", since)
    .flatMap((d) => {
      const rs = responses.get(d.id);
      // Recorded and open, but not yet applied to any system: reported as such ("No systems"), so the organization above
      // doesn't take it for missing. One applied only to systems outside this report's selection is left out.
      if (!rs?.length) return d.status === "Closed" || onAny.has(d.id) ? [] : [{ number: d.number, kind: d.kind, title: d.title, issuer: d.issuer, issued_on: d.issued_on, comply_due: d.comply_due, closed: false,
        systems: 0, done: 0, not_met: 0, open: 0, overdue: 0, not_acknowledged: 0, reported_on: d.reported_on }];
      const s = directiveSummary(d, rs, day);
      return [{ number: d.number, kind: d.kind, title: d.title, issuer: d.issuer, issued_on: d.issued_on, comply_due: d.comply_due, closed: d.status === "Closed",
        systems: s.systems, done: s.done, not_met: s.notMet, open: s.open, overdue: s.overdue, not_acknowledged: s.notAcknowledged, reported_on: d.reported_on }];
    });
}

/** Accounts that pulled targets or directives from here through the API, from the audit log (as far back as it is kept). */
export function pullsFromHere(now = new Date()) {
  const acts = Object.keys(PULL_ACTIONS);
  return pullers(all<PullRead>(`SELECT a.user_id, a.username, u.display_name AS name, u.active, a.action, MAX(a.at) AS last, COUNT(*) AS n
    FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE a.action IN (${acts.map(() => "?").join(",")}) GROUP BY a.user_id, a.username, a.action`, ...acts), now);
}

/**
 * This organization's open directives that it passed on to the organizations below, which each of them that reports its
 * directives is expected to have recorded. Directives for this organization's own systems only are not expected.
 */
export function ourOpenDirectives(): DirectiveHead[] {
  if (!enabledModules().has("directives")) return [];
  return all<DirectiveHead>("SELECT number, title, kind, issuer, comply_due FROM directives WHERE status <> 'Closed' AND passed_on_at IS NOT NULL ORDER BY number");
}

/**
 * This organization's posture as a report for the organization it answers to: the security metrics for the systems the
 * user can see (in a unit, or FISMA-reportable only, if chosen), the needs-attention counts, and optionally a summary per
 * system. Only modules in use are included.
 */
export function buildPostureReport(u: User, o: PostureOptions, now = new Date()): PostureReport {
  const under = o.unit ? systemIdsUnder(o.unit) : null;
  const rows = portfolioRows(u).filter((r) => !r.disposed && (!under || under.has(r.id)) && (!o.fismaOnly || r.fisma !== false));
  const fl = new Map(rows.map((r) => [r.id, flags(r)]));
  const count = (lv: "red" | "amber") => rows.reduce((a, r) => a + fl.get(r.id)!.filter((f) => f.level === lv).length, 0);
  const programs = activePrograms();
  const systems: PostureSystem[] | undefined = o.systems ? rows.map((r) => ({
    name: r.name, acronym: r.acronym, impact: r.impact, ...(r.baselineName ? { baseline: r.baselineName } : {}), authorization: r.atoStatus, ato_expires: r.atoExpiration,
    poam_open: r.poamOpen, poam_late: r.poamLate,
    attention_red: fl.get(r.id)!.filter((f) => f.level === "red").length, attention_amber: fl.get(r.id)!.filter((f) => f.level === "amber").length,
    accreditation: allPrograms(r.id, undefined, programs).filter((x) => x.applies).map((x) => ({ program: x.program.name, standing: standing(x).text })),
    ...(r.controls ? { controls: { total: r.controls, implemented_pct: r.implPct, assessed_pct: r.assessPct, overdue: r.overdueAssessments } } : {}),
    ...(r.frameworks?.length ? { frameworks: (() => {
      const via = new Map(systemStandings(r.id).map((x) => [x.t.label, x.standing.via]));
      return r.frameworks!.map((f) => { const v = via.get(f.label); return { framework: f.label, state: f.state, ...(v?.score != null && v.max ? { score: v.score, max: v.max } : {}) }; });
    })() } : {}),
  })) : undefined;
  const metrics = orgMetrics(u, o.unit, o.fismaOnly).map((g) => ({ title: g.title, metrics: g.metrics.map((m) => ({ key: m.key, label: m.label, value: m.value, ...(m.of !== undefined ? { of: m.of } : {}), ...(m.better ? { better: m.better } : {}) })) }));
  const remarks = remarksFor(new Set(metrics.flatMap((g) => g.metrics.map((m) => m.key))));
  const directives = o.directives && enabledModules().has("directives") ? postureDirectives(new Set(rows.map((r) => r.id)), now) : undefined;
  return signIfKeyed(sealed({
    format: "ramp-posture-report", version: 1,
    organization: getSetting("org_name") || "Organization", unit: o.unit ? unitPath(o.unit) : null, fisma_only: o.fismaOnly,
    as_of: now.toISOString(), produced_by: u.display_name, classification: getSetting("classification_banner") || "",
    modules: [...enabledModules()].sort(), systems_count: rows.length,
    attention: { red: count("red"), amber: count("amber"), systems_red: rows.filter((r) => fl.get(r.id)!.some((f) => f.level === "red")).length },
    metrics, ...(systems ? { systems } : {}), ...(directives ? { directives } : {}), ...(remarks ? { remarks } : {}),
    // Pass on the latest report received directly from each organization below; each carries what it passed on in turn.
    ...(o.includeReceived ? { includes: latestPostureReports(true).map((x) => x.latest.report) } : {}),
  }));
}

/* ---------- The last report produced for the organization above ---------- */

export type LastSent = { as_of: string; unit_id: number | null; fisma_only: boolean; produced_by: string; via: "file" | "api"; metrics: PostureReport["metrics"] };
/**
 * Keep the figures of a report just produced (downloaded or pulled), so the next one can be compared with what was sent.
 * Only an administrator's: anyone else's covers just the systems they can see, so keeping it would compare the next
 * organization-wide report against a part of the organization (and show that person organization-wide figures).
 */
export function recordSent(u: User, r: PostureReport, unitId: number | null, via: "file" | "api") {
  if (!u.is_admin) return;
  const x: LastSent = { as_of: r.as_of, unit_id: unitId, fisma_only: r.fisma_only, produced_by: r.produced_by, via, metrics: r.metrics };
  setSetting("posture_last_sent", JSON.stringify(x));
}
/** The figures of the last report produced, when it was for the same selection (unit and FISMA), or null. */
export function lastSent(unitId: number | null, fismaOnly: boolean): LastSent | null {
  try {
    const x = JSON.parse(getSetting("posture_last_sent") || "null") as LastSent | null;
    return x && Array.isArray(x.metrics) && (x.unit_id ?? null) === unitId && !!x.fisma_only === fismaOnly ? x : null;
  } catch { return null; }
}

/* ---------- Signing this organization's reports, and the keys trusted to sign those received ---------- */

/** The private key file named by RMF_POSTURE_SIGNING_KEY (never stored), or null when none is set. */
function signingPem(): string | null {
  const f = process.env.RMF_POSTURE_SIGNING_KEY?.trim();
  if (!f) return null;
  try { return fs.readFileSync(f, "utf8"); } catch { throw new Error("The posture report signing key file named in RMF_POSTURE_SIGNING_KEY can't be read."); }
}
const signIfKeyed = (r: PostureReport) => { const pem = signingPem(); return pem ? signReport(r, pem) : r; };
/** Passed-on directives sealed, and signed with this installation's key when one is set. */
export const sealedPassedOn = (x: Omit<PassedOnFile, "sha256" | "signature">): PassedOnFile => { const f = sealPassedOn(x), pem = signingPem(); return pem ? signPassedOn(f, pem) : f; };

/** Whether this installation signs its posture reports, and with which key; or why it can't. */
export function signingStatus(): { state: "off" } | { state: "on"; fingerprint: string; alg: string } | { state: "error"; error: string } {
  try {
    const pem = signingPem();
    if (!pem) return { state: "off" };
    const i = signingKeyInfo(pem);
    return { state: "on", fingerprint: i.fingerprint, alg: i.alg.alg };
  } catch (e) { return { state: "error", error: e instanceof Error ? e.message : String(e) }; }
}

export type TrustedKey = { fingerprint: string; organization: string; public_key: string; note: string; added_at: string; added_by_name: string | null };
export const trustedKeys = () => all<TrustedKey>("SELECT k.*, u.display_name AS added_by_name FROM posture_keys k LEFT JOIN users u ON u.id = k.added_by ORDER BY k.organization, k.added_at");
export const trustedKeyMap = () => new Map(all<{ fingerprint: string; organization: string }>("SELECT fingerprint, organization FROM posture_keys").map((k) => [k.fingerprint, k.organization]));
export const requireSigned = () => getSetting("posture_require_signed") === "1";

/** Trust a public key (PEM) to sign the reports of one organization (administrators). Audited. */
export function trustKey(u: User, x: { organization: string; public_key: string; note: string }) {
  if (!u.is_admin) throw new Error("Only administrators trust signing keys.");
  const org = x.organization.trim();
  if (!org || org.length > 200) throw new Error("Name the organization whose reports this key signs.");
  let fp: string, pem: string;
  try { const k = createPublicKey(x.public_key.trim()); fp = keyFingerprint(k); pem = k.export({ type: "spki", format: "pem" }).toString(); } catch { throw new Error("That isn't a public key in PEM form."); }
  const was = get<{ organization: string }>("SELECT organization FROM posture_keys WHERE fingerprint = ?", fp);
  if (was) throw new Error(`That key is already trusted for ${was.organization}.`);
  run("INSERT INTO posture_keys(fingerprint, organization, public_key, note, added_by) VALUES (?,?,?,?,?)", fp, org, pem, x.note.trim().slice(0, 500), u.id);
  audit(u, `Trusted a posture report signing key for ${org}`, { entity: "posture_key", id: fp, details: { fingerprint: fp, note: x.note.trim() || undefined } });
  return fp;
}

/** Trust the key that signed the targets in use, for the organization above that set them. */
export function trustUpstreamKey(u: User) {
  const t = upstreamTargets();
  if (!t?.signature) throw new Error("The targets in use aren't signed.");
  return trustKey(u, { organization: t.organization, public_key: t.signature.public_key, note: `From their targets of ${t.issued_at.slice(0, 10)}; fingerprint confirmed with them.` });
}

/** Trust the key that signed a received report, for that report's organization. */
export function trustReportKey(u: User, reportId: number, note = "") {
  const r = postureReport(reportId);
  if (!r?.report.signature) throw new Error("That report isn't signed.");
  return trustKey(u, { organization: r.report.organization, public_key: r.report.signature.public_key, note: note || `From the report of ${r.report.as_of.slice(0, 10)}; fingerprint confirmed with them.` });
}

export function untrustKey(u: User, fingerprint: string) {
  if (!u.is_admin) throw new Error("Only administrators remove trusted signing keys.");
  const k = get<{ organization: string }>("SELECT organization FROM posture_keys WHERE fingerprint = ?", fingerprint);
  if (!k) throw new Error("That key isn't trusted.");
  run("DELETE FROM posture_keys WHERE fingerprint = ?", fingerprint);
  audit(u, `Stopped trusting a posture report signing key for ${k.organization}`, { entity: "posture_key", id: fingerprint });
}

/** Refuse reports not signed by a key trusted for their organization (administrators). Audited. */
export function setRequireSigned(u: User, on: boolean) {
  if (!u.is_admin) throw new Error("Only administrators change this.");
  if (requireSigned() === on) return;
  setSetting("posture_require_signed", on ? "1" : "");
  audit(u, on ? "Required posture reports and targets to be signed by a trusted key" : "Stopped requiring signed posture reports and targets");
}

type Row = { id: number; organization: string; unit: string | null; as_of: string; sha256: string; data: string; filename: string; received_at: string; received_by_name: string | null; came_through: string | null };
const SELECT = "SELECT p.*, u.display_name AS received_by_name FROM posture_reports p LEFT JOIN users u ON u.id = p.received_by";
export type Received = Omit<Row, "data"> & { report: PostureReport };
const toReceived = (r: Row): Received => ({ ...r, report: JSON.parse(r.data) as PostureReport });

/**
 * Check a posture report's text and keep it. Returns "duplicate" when the same report (by checksum) is already kept.
 * `actor` is the administrator importing it, or null for a scheduled pull; `via` says how it arrived, for the audit log.
 */
export function storePostureReport(actor: User | null, text: string, filename: string, via: string): { status: "imported" | "duplicate"; id: number; organization: string; unit: string | null; as_of: string } {
  let x: unknown;
  try { x = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { throw new Error("That file is not valid JSON."); }
  const prob = reportProblem(x);
  if (prob) throw new Error(prob);
  const r = x as PostureReport;
  if (requireSigned()) {
    const st = signatureState(r, trustedKeyMap());
    if (st.state !== "Trusted") throw new Error(st.state === "Unsigned" ? `The report from ${r.organization} isn't signed, and this installation requires signed reports.`
      : st.state === "Unregistered key" ? `The report from ${r.organization} is signed by a key that isn't trusted here (fingerprint ${st.fingerprint}). Confirm the fingerprint with them and trust the key first.`
      : `The report from ${r.organization} is signed by a key trusted for ${st.registeredTo}, not for ${r.organization}.`);
  }
  const have = get<{ id: number }>("SELECT id FROM posture_reports WHERE sha256 = ?", r.sha256);
  if (have) return { status: "duplicate", id: have.id, organization: r.organization, unit: r.unit, as_of: r.as_of };
  const keep = (x: PostureReport, name: string, through: string | null) => Number(run("INSERT INTO posture_reports(organization, unit, as_of, sha256, data, filename, received_by, came_through) VALUES (?,?,?,?,?,?,?,?)",
    x.organization.trim().slice(0, 200), x.unit?.slice(0, 300) ?? null, x.as_of, x.sha256, JSON.stringify(x), name.slice(0, 200), actor?.id ?? null, through?.slice(0, 200) ?? null).lastInsertRowid);
  // The report, then each report it passes on (at any depth) not already kept, marked with the organization it came through.
  const { id, passedOn } = tx(() => {
    const id = keep(r, filename, null);
    let passedOn = 0;
    for (const x of flattenIncludes(r)) if (!get("SELECT 1 AS x FROM posture_reports WHERE sha256 = ?", x.report.sha256)) { keep(x.report, `passed on by ${x.via}`, x.via); passedOn++; }
    return { id, passedOn };
  });
  audit(actor, `${via === "file" ? "Imported" : "Pulled"} posture report from ${r.organization}${r.unit ? ` (${r.unit})` : ""}`, { entity: "posture_report", id, details: { as_of: r.as_of, sha256: r.sha256, systems: r.systems_count, via, passed_on: passedOn || undefined } });
  return { status: "imported", id, organization: r.organization, unit: r.unit, as_of: r.as_of };
}

/** Import a posture report file from an overseen organization (administrators). The checksum must match; the same file twice is refused. */
export function importPostureReport(u: User, text: string, filename: string) {
  if (!u.is_admin) throw new Error("Only administrators import posture reports.");
  const r = storePostureReport(u, text, filename, "file");
  if (r.status === "duplicate") throw new Error("That report was already imported.");
  return { id: r.id, organization: r.organization, unit: r.unit, as_of: r.as_of };
}

/** Each reporting organization's (and unit's) latest report, and the one before it, newest organizations first. */
export function latestPostureReports(directOnly = false): { latest: Received; previous: Received | null; count: number }[] {
  const rows = all<Row>(`${SELECT}${directOnly ? " WHERE p.came_through IS NULL" : ""} ORDER BY p.as_of DESC, p.id DESC`).map(toReceived);
  const by = new Map<string, Received[]>();
  for (const r of rows) { const k = `${r.organization}\u0000${r.unit ?? ""}`; by.set(k, [...(by.get(k) ?? []), r]); }
  return [...by.values()].map((xs) => ({ latest: xs[0], previous: xs[1] ?? null, count: xs.length })).sort((a, b) => a.latest.organization.localeCompare(b.latest.organization) || (a.latest.unit ?? "").localeCompare(b.latest.unit ?? ""));
}

export function postureReport(id: number): Received | null { const r = get<Row>(`${SELECT} WHERE p.id = ?`, id); return r ? toReceived(r) : null; }
/** Every report from the same organization and unit, newest first. */
export function postureHistory(r: Pick<Received, "organization" | "unit">): Received[] {
  return all<Row>(`${SELECT} WHERE p.organization = ? AND COALESCE(p.unit, '') = ? ORDER BY p.as_of DESC, p.id DESC`, r.organization, r.unit ?? "").map(toReceived);
}

/** Remove one imported report (administrators), as when it was imported by mistake. */
export function deletePostureReport(u: User, id: number) {
  if (!u.is_admin) throw new Error("Only administrators remove posture reports.");
  const r = postureReport(id);
  if (!r) throw new Error("No such report.");
  run("DELETE FROM posture_reports WHERE id = ?", id);
  audit(u, `Removed posture report from ${r.organization}${r.unit ? ` (${r.unit})` : ""}`, { entity: "posture_report", id, details: { as_of: r.as_of, sha256: r.sha256 } });
}

/* ---------- Who may see reported posture ---------- */

/** People an administrator named as posture viewers (user IDs), beyond administrators. */
export function postureViewerIds(): number[] {
  try { const v = JSON.parse(getSetting("posture_viewers") || "[]"); return Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : []; } catch { return []; }
}
/** Administrators, and the active people named as posture viewers, see reported posture; only administrators change it. */
export const canViewPosture = (u: User) => !!u.is_admin || (!!u.active && postureViewerIds().includes(u.id));

/** Name a person as a posture viewer, or remove one (administrators). */
export function setPostureViewer(u: User, userId: number, on: boolean) {
  if (!u.is_admin) throw new Error("Only administrators choose who sees reported posture.");
  const who = get<{ id: number; display_name: string; active: number }>("SELECT id, display_name, active FROM users WHERE id = ?", userId);
  if (!who) throw new Error("No such account.");
  if (on && !who.active) throw new Error("That account is disabled.");
  const ids = new Set(postureViewerIds());
  if (on) ids.add(userId); else ids.delete(userId);
  setSetting("posture_viewers", JSON.stringify([...ids]));
  audit(u, `${on ? "Named" : "Removed"} ${who.display_name} as a posture viewer`, { entity: "user", id: userId });
}
export const postureViewers = () => { const ids = postureViewerIds(); return ids.length ? all<{ id: number; display_name: string; username: string; active: number }>(`SELECT id, display_name, username, active FROM users WHERE id IN (${ids.map(() => "?").join(",")}) ORDER BY display_name`, ...ids) : []; };

/* ---------- Organizations expected to report ---------- */

export const expectedReporters = () => all<ExpectedReporter>("SELECT id, organization, unit, every_days, note FROM posture_expected ORDER BY organization, unit");

/** Add an organization expected to report, or change one (administrators). */
export function saveExpectedReporter(u: User, x: ExpectedInput & { id?: number | undefined }) {
  if (!u.is_admin) throw new Error("Only administrators choose which organizations are expected to report.");
  const v = { ...x, organization: x.organization.trim(), unit: x.unit.trim(), note: x.note.trim() };
  const prob = expectedProblem(v);
  if (prob) throw new Error(prob);
  const who = `${v.organization}${v.unit ? ` (${v.unit})` : ""}`;
  const dup = get<{ id: number }>("SELECT id FROM posture_expected WHERE LOWER(organization) = LOWER(?) AND LOWER(COALESCE(unit, '')) = LOWER(?) AND id <> ?", v.organization, v.unit, x.id ?? 0);
  if (dup) throw new Error(`${who} is already expected to report.`);
  if (x.id) {
    if (!get("SELECT 1 x FROM posture_expected WHERE id = ?", x.id)) throw new Error("No such entry.");
    run("UPDATE posture_expected SET organization = ?, unit = ?, every_days = ?, note = ? WHERE id = ?", v.organization, v.unit || null, v.every_days, v.note, x.id);
  } else run("INSERT INTO posture_expected(organization, unit, every_days, note, created_by) VALUES (?,?,?,?,?)", v.organization, v.unit || null, v.every_days, v.note, u.id);
  audit(u, `${x.id ? "Changed" : "Added"} ${who} as expected to report posture every ${v.every_days} days`, { entity: "posture_expected", id: x.id });
}

export function deleteExpectedReporter(u: User, id: number) {
  if (!u.is_admin) throw new Error("Only administrators choose which organizations are expected to report.");
  const e = get<ExpectedReporter>("SELECT * FROM posture_expected WHERE id = ?", id);
  if (!e) throw new Error("No such entry.");
  run("DELETE FROM posture_expected WHERE id = ?", id);
  audit(u, `No longer expecting posture reports from ${e.organization}${e.unit ? ` (${e.unit})` : ""}`, { entity: "posture_expected", id });
}

/** Each expected organization's state, and the organizations reporting without being expected. */
export function expectedPicture(today = new Date().toISOString().slice(0, 10)) {
  const exp = expectedReporters(), reports = all<Reported>("SELECT id, organization, unit, as_of FROM posture_reports");
  return { rows: expectedStatus(exp, reports, today), unexpected: unexpectedReporters(exp, reports) };
}

/* ---------- Targets ---------- */

/** The targets set for received posture, by figure key. */
export function postureTargets(): PostureTargets {
  try {
    const v = JSON.parse(getSetting("posture_targets") || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, n]) => typeof n === "number" && Number.isFinite(n))) as PostureTargets : {};
  } catch { return {}; }
}

/** Every figure the latest reports carry that can take a target (it has a direction), in the order first seen, with its group. */
export function targetableFigures() {
  const out = new Map<string, PostureMetric & { group: string }>();
  for (const o of latestPostureReports()) for (const g of o.latest.report.metrics) for (const m of g.metrics) if (m.better && !out.has(m.key)) out.set(m.key, { ...m, group: g.title });
  return [...out.values()];
}

/** Replace the targets (administrators); figures left blank have none. Audited with what changed. */
export function setPostureTargets(u: User, t: PostureTargets, shares: Set<string>) {
  if (!u.is_admin) throw new Error("Only administrators set posture targets.");
  const prob = targetsProblem(t, shares);
  if (prob) throw new Error(prob);
  const was = postureTargets();
  const changed = [...new Set([...Object.keys(was), ...Object.keys(t)])].filter((k) => was[k] !== t[k]);
  if (!changed.length) return 0;
  setSetting("posture_targets", JSON.stringify(t));
  audit(u, `Changed posture targets (${changed.length})`, { details: Object.fromEntries(changed.map((k) => [k, { from: was[k] ?? null, to: t[k] ?? null }])) });
  return changed.length;
}

/* ---------- This organization's own duty to report upward ---------- */

/** How often this organization reports to the organization above, or null when no schedule is set. */
export function reportingDuty(): ReportingDuty | null {
  try {
    const v = JSON.parse(getSetting("posture_duty") || "null") as ReportingDuty | null;
    return v && Number.isInteger(v.every_days) && v.every_days > 0 ? { every_days: v.every_days, to: String(v.to ?? ""), note: String(v.note ?? "") } : null;
  } catch { return null; }
}

/** Set the reporting schedule (administrators); null stops tracking it. Audited. */
export function setReportingDuty(u: User, x: ReportingDuty | null) {
  if (!u.is_admin) throw new Error("Only administrators set the posture reporting schedule.");
  const was = reportingDuty();
  if (!x) { if (!was) return; setSetting("posture_duty", ""); audit(u, "Stopped tracking the posture reporting schedule", { details: { was } }); return; }
  const v = { every_days: x.every_days, to: x.to.trim(), note: x.note.trim() };
  const prob = dutyProblem(v);
  if (prob) throw new Error(prob);
  setSetting("posture_duty", JSON.stringify(v));
  audit(u, "Set the posture reporting schedule", { details: { from: was, to: v } });
}

/**
 * The last time this organization's posture report was produced for the organization above: downloaded from Security
 * metrics, or read through the API (as when the organization above pulls it). Viewing the figures doesn't count.
 */
export function lastPostureSent(): { at: string; how: "downloaded" | "pulled through the API"; by: string | null } | null {
  const r = get<{ at: string; action: string; username: string | null }>("SELECT at, action, username FROM audit_log WHERE action IN ('Exported posture report', 'API: read posture report') ORDER BY id DESC LIMIT 1");
  return r ? { at: r.at, how: r.action === "Exported posture report" ? "downloaded" : "pulled through the API", by: r.username } : null;
}

/** The schedule, the last report produced, and when the next is due; null when no schedule is set. */
export function dutyPicture(today = new Date().toISOString().slice(0, 10)) {
  const duty = reportingDuty();
  if (!duty) return null;
  const last = lastPostureSent();
  return { duty, last, ...dutyStatus(duty, last?.at.slice(0, 10) ?? null, today) };
}

/* ---------- Remarks sent with this organization's posture report ---------- */

/** The statement and remarks on figures kept for this organization's posture reports. */
export function postureRemarks(): { statement: string; figures: Record<string, string> } {
  try {
    const v = JSON.parse(getSetting("posture_remarks") || "{}") as PostureRemarks;
    const figures = v.figures && typeof v.figures === "object" ? Object.fromEntries(Object.entries(v.figures).filter(([k, t]) => /^[a-z0-9_]{1,60}$/.test(k) && typeof t === "string" && t.trim())) : {};
    return { statement: typeof v.statement === "string" ? v.statement : "", figures };
  } catch { return { statement: "", figures: {} }; }
}

/** The remarks a report carries: the statement, and the remarks on figures it has (others stay kept for later), or nothing. */
function remarksFor(keys: Set<string>): PostureRemarks | null {
  const r = postureRemarks(), figures = Object.fromEntries(Object.entries(r.figures).filter(([k]) => keys.has(k)));
  const out: PostureRemarks = { ...(r.statement.trim() ? { statement: r.statement.trim() } : {}), ...(Object.keys(figures).length ? { figures } : {}) };
  return Object.keys(out).length ? out : null;
}

const saveRemarks = (r: { statement: string; figures: Record<string, string> }) => {
  const v: PostureRemarks = { ...(r.statement ? { statement: r.statement } : {}), ...(Object.keys(r.figures).length ? { figures: r.figures } : {}) };
  const prob = remarksProblem(v);
  if (prob) throw new Error(prob);
  setSetting("posture_remarks", JSON.stringify(v));
};

/** Set the statement sent with posture reports (administrators); blank removes it. */
export function setPostureStatement(u: User, text: string) {
  if (!u.is_admin) throw new Error("Only administrators write the posture report statement.");
  const t = text.trim();
  if (t.length > STATEMENT_MAX) throw new Error(`The statement can be at most ${STATEMENT_MAX} characters.`);
  const r = postureRemarks();
  if (r.statement === t) return false;
  saveRemarks({ ...r, statement: t });
  audit(u, t ? "Set the posture report statement" : "Removed the posture report statement", { details: { from: r.statement || null, to: t || null } });
  return true;
}

/** Set the remark on one figure sent with posture reports (administrators); blank removes it. */
export function setPostureRemark(u: User, key: string, text: string) {
  if (!u.is_admin) throw new Error("Only administrators write remarks on posture figures.");
  if (!/^[a-z0-9_]{1,60}$/.test(key)) throw new Error("Choose a figure.");
  const t = text.trim();
  if (t.length > REMARK_MAX) throw new Error(`A remark can be at most ${REMARK_MAX} characters.`);
  const r = postureRemarks(), was = r.figures[key] ?? "";
  if (was === t) return false;
  const figures = { ...r.figures };
  if (t) figures[key] = t; else delete figures[key];
  saveRemarks({ ...r, figures });
  audit(u, t ? `Set the posture remark on ${key}` : `Removed the posture remark on ${key}`, { details: { from: was || null, to: t || null } });
  return true;
}

/* ---------- Targets passed down, and targets received from above ---------- */

/** This organization's targets as a file for the organizations it oversees to import (administrators and posture viewers). */
export function buildTargetsFile(u: User, now = new Date(), viaApi = false): TargetsFile {
  if (!canViewPosture(u)) throw new Error("Only administrators and posture viewers download posture targets.");
  const t = postureTargets();
  if (!Object.keys(t).length) throw new Error("No targets are set.");
  // Pulled through the API, the token's account is the organization below's own: name who set the targets here, and date
  // the file when they were set, so an unchanged set pulls again with the same checksum (and the pull says "unchanged").
  const setBy = viaApi ? get<{ name: string | null; username: string | null; at: string }>("SELECT u.display_name AS name, a.username, a.at FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE a.action LIKE 'Changed posture targets%' ORDER BY a.id DESC LIMIT 1") : null;
  const f = sealTargets({ format: TARGETS_FORMAT, version: 1, organization: getSetting("org_name") || "Unnamed organization", issued_at: setBy?.at ? `${setBy.at.replace(" ", "T")}.000Z` : now.toISOString(), issued_by: viaApi ? (setBy?.name || setBy?.username || getSetting("org_name") || "Unnamed organization") : u.display_name, targets: t });
  const pem = signingPem();
  return pem ? signTargets(f, pem) : f;
}

/** The targets the organization above set for this one, as last imported, or null. */
export function upstreamTargets(): (TargetsFile & { imported_at: string; imported_by: string }) | null {
  try {
    const v = JSON.parse(getSetting("upstream_targets") || "null");
    if (!v) return null;
    // The file is checked as received; when and by whom it was imported are kept beside it.
    const { imported_at, imported_by, ...file } = v;
    return !targetsFileProblem(file) ? { ...(file as TargetsFile), imported_at, imported_by } : null;
  } catch { return null; }
}

/** Import the targets file from the organization above, replacing any before it (administrators). */
export function importUpstreamTargets(u: User, text: string, now = new Date()) {
  if (!u.is_admin) throw new Error("Only administrators import targets from the organization above.");
  return storeUpstreamTargets(u, text, "file", now).file;
}

/**
 * Check and keep a targets file from the organization above: by an administrator's import, or the daily pull (`actor` null).
 * Older targets from the same organization are refused; the same file again changes nothing.
 */
export function storeUpstreamTargets(actor: User | null, text: string, via: string, now = new Date()): { status: "imported" | "unchanged"; file: TargetsFile } {
  let x: unknown;
  try { x = JSON.parse(text.replace(/^﻿/, "")); } catch { throw new Error("That file is not valid JSON."); }
  const prob = targetsFileProblem(x);
  if (prob) throw new Error(prob);
  const t = x as TargetsFile, was = upstreamTargets();
  if (requireSigned()) {
    const st = signatureState(t, trustedKeyMap());
    if (st.state !== "Trusted") throw new Error(st.state === "Unsigned" ? `The targets from ${t.organization} aren't signed, and this installation requires signed files.`
      : st.state === "Unregistered key" ? `The targets from ${t.organization} are signed by a key that isn't trusted here (fingerprint ${st.fingerprint}). Confirm the fingerprint with them and trust the key first.`
      : `The targets from ${t.organization} are signed by a key trusted for ${st.registeredTo}, not for ${t.organization}.`);
  }
  // The same targets from the same organization, signed the same way, are unchanged whatever the file's date (older
  // installations dated each pull). A file newly signed, or signed with another key, is kept, so its signature counts.
  const same = (p: PostureTargets, q: PostureTargets) => Object.keys(p).length === Object.keys(q).length && Object.entries(p).every(([k, v]) => q[k] === v);
  if (was && (was.sha256 === t.sha256 || (was.organization === t.organization && same(was.targets, t.targets) && (was.signature?.fingerprint ?? null) === (t.signature?.fingerprint ?? null)))) return { status: "unchanged", file: t };
  if (was && was.issued_at > t.issued_at && was.organization === t.organization) throw new Error(`These targets (${t.issued_at.slice(0, 10)}) are older than the ones in use (${was.issued_at.slice(0, 10)}).`);
  setSetting("upstream_targets", JSON.stringify({ ...t, imported_at: now.toISOString(), imported_by: actor?.display_name ?? `RAMP (${via})` }));
  audit(actor, `Imported posture targets from ${t.organization}`, { details: { via, issued_at: t.issued_at, targets: Object.keys(t.targets).length, sha256: t.sha256 } });
  return { status: "imported", file: t };
}

export function clearUpstreamTargets(u: User) {
  if (!u.is_admin) throw new Error("Only administrators remove targets from the organization above.");
  const was = upstreamTargets();
  if (!was) return;
  setSetting("upstream_targets", "");
  audit(u, `Removed posture targets from ${was.organization}`, { details: { issued_at: was.issued_at, sha256: was.sha256 } });
}
