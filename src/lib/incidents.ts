import "server-only";
import { all, get, getSetting, run, tx } from "./db";
import { systemRows } from "./org-batch";
import { audit, hasRole, visibleSystemIds, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { parseHours, reportStatus, closeProblem, catName, incidentOrder, CATEGORIES, STAGES, IMPACTS, CLOSED_LOOKBACK_DAYS, type ReportStatus } from "./incident-core";
export * from "./incident-core";
import { parseIec, iecProblem, ratePain, buildIecReport, IEC_REPORTS, type Iec, type IecReport } from "./fedramp-iec-core";
import { registration } from "./registration";

export const INCIDENT_ROLES = [...EDITOR_ROLES, "SCA"] as const;
export const reportHours = () => parseHours(getSetting("incident_report_hours"));

export type Incident = {
  id: number; system_id: number; title: string; category: number; impact: string; pii: number; stage: string;
  detected_at: string; reported_at: string | null; report_to: string; report_ref: string;
  description: string; affected: string; root_cause: string; lessons: string; affected_controls: string;
  fr: string; poam_id: number | null; created_by: number | null; creator: string | null; created_at: string; closed_by: number | null; closer: string | null; closed_at: string | null;
};
export type Event = { id: number; at: string; kind: string; text: string; username: string | null };

const SELECT = `SELECT i.*, cu.username AS creator, xu.username AS closer FROM incidents i LEFT JOIN users cu ON cu.id = i.created_by LEFT JOIN users xu ON xu.id = i.closed_by`;
export const incidentsFor = (systemId: number) => systemRows<Incident>("incidentsFor", systemId, "i.system_id", (where, by) => `${SELECT} WHERE ${where} ORDER BY ${by}i.stage = 'Closed', i.detected_at DESC`);
export const incident = (systemId: number, id: number) => get<Incident>(`${SELECT} WHERE i.system_id = ? AND i.id = ?`, systemId, id) ?? null;
export const incidentEvents = (id: number) => all<Event>("SELECT e.id, e.at, e.kind, e.text, u.username FROM incident_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.incident_id = ? ORDER BY e.id", id);
export const statusOf = (i: Pick<Incident, "category" | "pii" | "detected_at" | "reported_at">, now = Date.now()): ReportStatus => reportStatus(i, reportHours(), now);

const event = (id: number, u: User, kind: string, text: string) => run("INSERT INTO incident_events(incident_id, user_id, kind, text) VALUES (?,?,?,?)", id, u.id, kind, text);
const assertCan = (u: User, systemId: number, what: string) => { if (!hasRole(u, systemId, [...INCIDENT_ROLES])) throw new Error(`You need a system role (SO, ISSM, ISSO, CCP, PO or SCA) to ${what}.`); };

/** A date-time from a form (datetime-local, read as UTC) or now. Never in the future. */
export function formTime(v: string, now = new Date()) {
  if (!v) return now.toISOString();
  const t = Date.parse(/Z$|[+-]\d\d:\d\d$/.test(v) ? v : `${v}Z`);
  if (!Number.isFinite(t)) throw new Error("Enter a valid date and time (UTC).");
  if (t > now.getTime() + 60_000) throw new Error("That time is in the future.");
  return new Date(t).toISOString();
}

export type IncidentInput = { title: string; category: number; impact: string; pii: boolean; detected_at: string; description: string; affected: string; affected_controls: string };
function check(x: IncidentInput) {
  if (!x.title.trim()) throw new Error("Give the incident a short title.");
  if (!CATEGORIES.some((c) => c.cat === x.category)) throw new Error("Choose a category.");
  if (!(IMPACTS as readonly string[]).includes(x.impact)) throw new Error("Choose an impact.");
}

export function createIncident(u: User, systemId: number, x: IncidentInput) {
  assertCan(u, systemId, "record an incident"); check(x);
  const id = tx(() => {
    const id = Number(run("INSERT INTO incidents(system_id, title, category, impact, pii, detected_at, description, affected, affected_controls, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)",
      systemId, x.title.trim(), x.category, x.impact, x.pii ? 1 : 0, x.detected_at, x.description, x.affected, x.affected_controls, u.id).lastInsertRowid);
    event(id, u, "Stage", `Detected: ${catName(x.category)}, ${x.impact} impact${x.pii ? ", PII involved" : ""}.`);
    return id;
  });
  audit(u, "Recorded incident", { system: systemId, entity: "incident", id, details: { category: x.category, impact: x.impact, pii: x.pii } });
  return id;
}

export function updateIncident(u: User, systemId: number, id: number, x: IncidentInput & { root_cause: string; lessons: string }) {
  assertCan(u, systemId, "update an incident"); check(x);
  const cur = incident(systemId, id);
  if (!cur) throw new Error("Incident not found.");
  if (cur.stage === "Closed") throw new Error("This incident is closed. Reopen it to change it.");
  const changed = [cur.category !== x.category && `category ${cur.category} → ${x.category}`, cur.impact !== x.impact && `impact ${cur.impact} → ${x.impact}`, !!cur.pii !== x.pii && `PII ${x.pii ? "involved" : "not involved"}`, cur.detected_at !== x.detected_at && "detection time"].filter(Boolean);
  tx(() => {
    run("UPDATE incidents SET title = ?, category = ?, impact = ?, pii = ?, detected_at = ?, description = ?, affected = ?, affected_controls = ?, root_cause = ?, lessons = ? WHERE id = ? AND system_id = ?",
      x.title.trim(), x.category, x.impact, x.pii ? 1 : 0, x.detected_at, x.description, x.affected, x.affected_controls, x.root_cause, x.lessons, id, systemId);
    event(id, u, "Update", changed.length ? `Updated: ${changed.join(", ")}.` : "Details updated.");
  });
  audit(u, "Updated incident", { system: systemId, entity: "incident", id, details: { changed } });
}

/** Move to a handling stage (IR-4: detection and analysis, containment, eradication, recovery). Closing needs root cause, lessons learned and the report. */
export function setStage(u: User, systemId: number, id: number, stage: string, note: string) {
  assertCan(u, systemId, "change an incident's stage");
  if (!(STAGES as readonly string[]).includes(stage)) throw new Error("Unknown stage.");
  const cur = incident(systemId, id);
  if (!cur) throw new Error("Incident not found.");
  if (cur.stage === stage) return;
  if (stage === "Closed") {
    if (!hasRole(u, systemId, ["ISSM"])) throw new Error("Only the ISSM can close an incident.");
    const p = closeProblem(cur, statusOf(cur));
    if (p) throw new Error(p);
  }
  tx(() => {
    run("UPDATE incidents SET stage = ?, closed_by = ?, closed_at = ? WHERE id = ?", stage, stage === "Closed" ? u.id : null, stage === "Closed" ? new Date().toISOString() : null, id);
    event(id, u, "Stage", `${cur.stage === "Closed" ? "Reopened: " : ""}${stage}${note.trim() ? `: ${note.trim()}` : ""}`);
  });
  audit(u, stage === "Closed" ? "Closed incident" : cur.stage === "Closed" ? "Reopened incident" : "Changed incident stage", { system: systemId, entity: "incident", id, details: { from: cur.stage, to: stage } });
}

/** Record the initial external report (IR-6): when, to whom, and the reference number. */
export function recordReport(u: User, systemId: number, id: number, at: string, to: string, ref: string) {
  assertCan(u, systemId, "record an incident report");
  const cur = incident(systemId, id);
  if (!cur) throw new Error("Incident not found.");
  // The report time decides whether it was on time; once closed, changing it needs a reopen, like any other detail.
  if (cur.stage === "Closed") throw new Error("This incident is closed. Reopen it to change the report.");
  if (!to.trim()) throw new Error("Say who it was reported to (for example the CSSP, CISA or the component SOC).");
  if (Date.parse(at) < Date.parse(cur.detected_at)) throw new Error("The report time is before the detection time.");
  const st = reportStatus({ ...cur, reported_at: at }, reportHours(), Date.now());
  tx(() => {
    run("UPDATE incidents SET reported_at = ?, report_to = ?, report_ref = ? WHERE id = ?", at, to.trim().slice(0, 200), ref.trim().slice(0, 100), id);
    event(id, u, "Report", `Reported to ${to.trim()}${ref.trim() ? ` (ref ${ref.trim()})` : ""} at ${at.slice(0, 16).replace("T", " ")} UTC: ${st.state.toLowerCase()}.`);
  });
  audit(u, "Recorded incident report", { system: systemId, entity: "incident", id, details: { to, ref, at, state: st.state } });
}

export function addNote(u: User, systemId: number, id: number, text: string) {
  assertCan(u, systemId, "add to an incident");
  if (!incident(systemId, id)) throw new Error("Incident not found.");
  if (!text.trim()) throw new Error("Write the note.");
  event(id, u, "Note", text.trim().slice(0, 4000));
  audit(u, "Added incident note", { system: systemId, entity: "incident", id });
}

/** Turn lessons learned into a POA&M item, linked both ways. */
export function poamFromIncident(u: User, systemId: number, id: number) {
  assertCan(u, systemId, "create a POA&M item");
  const cur = incident(systemId, id);
  if (!cur) throw new Error("Incident not found.");
  if (cur.poam_id) throw new Error(`POA&M item #${cur.poam_id} already tracks this incident.`);
  if (!cur.lessons.trim() && !cur.root_cause.trim()) throw new Error("Record the root cause or lessons learned first; they become the POA&M weakness.");
  const severity = cur.impact === "High" ? "High" : cur.impact === "Low" ? "Low" : "Moderate";
  const pid = tx(() => {
    const pid = Number(run("INSERT INTO poam_items(system_id, weakness, description, source, severity, status, remediation_plan) VALUES (?,?,?,?,?,?,?)",
      systemId, `Incident #${cur.id}: ${cur.title}`.slice(0, 300), [cur.root_cause && `Root cause: ${cur.root_cause}`, cur.affected && `Affected: ${cur.affected}`].filter(Boolean).join("\n"), "Incident Response", severity, "Open", cur.lessons).lastInsertRowid);
    run("UPDATE incidents SET poam_id = ? WHERE id = ?", pid, id);
    event(id, u, "Update", `POA&M item #${pid} created from the lessons learned.`);
    return pid;
  });
  audit(u, "Created POA&M item from incident", { system: systemId, entity: "poam", id: pid, details: { incident: id } });
  return pid;
}

/** Open incidents and overdue reports, for the ConMon report. */
export function incidentPicture(systemId: number, now = Date.now()) {
  const open = systemRows<Incident>("incidentsOpen", systemId, "i.system_id", (where, by) => `${SELECT} WHERE ${where} AND i.stage <> 'Closed'${by ? ` ORDER BY ${by}i.id` : ""}`);
  return { open: open.length, overdueReports: open.filter((i) => statusOf(i, now).state === "Overdue").length, openIncidents: open.filter((i) => CATEGORIES.find((c) => c.cat === i.category)?.kind === "Incident").length };
}

/* ---------- FedRAMP incident communication (IEC) ---------- */

type IecForm = Omit<Iec, "painHistory" | "sent" | "pain"> & { pain: number | null };
/** Record the FedRAMP evaluation and report details. A changed rating keeps the earlier one in the history; sent reports stay. */
export function saveIec(u: User, systemId: number, id: number, f: IecForm) {
  assertCan(u, systemId, "record the FedRAMP incident evaluation");
  const i = incident(systemId, id);
  if (!i) throw new Error("Incident not found.");
  const prior = parseIec(i.fr);
  const t = (v: string, n = 4000) => (v ?? "").trim().slice(0, n);
  const at = new Date().toISOString();
  let x: Iec = { ...prior, reportable: f.reportable, evaluatedAt: f.evaluatedAt, evaluation: t(f.evaluation), painNotes: t(f.painNotes), coordinator: t(f.coordinator, 500),
    startedAt: f.startedAt, detectionSource: t(f.detectionSource, 300), functionalImpact: t(f.functionalImpact), recoveryPlan: t(f.recoveryPlan),
    agencies: f.agencies.map((a) => a.slice(0, 200)).slice(0, 200), observedActivity: t(f.observedActivity), iocs: f.iocs.map((a) => a.slice(0, 500)).slice(0, 500),
    cves: f.cves.map((c) => c.toUpperCase()), responseActivities: t(f.responseActivities), resolvedAt: f.resolvedAt };
  x = ratePain(x, f.pain, at);
  const p = iecProblem(x);
  if (p) throw new Error(p);
  run("UPDATE incidents SET fr = ? WHERE id = ?", JSON.stringify(x), id);
  if (prior.pain !== x.pain) event(id, u, "Update", `FedRAMP Potential Agency Impact N-rating: ${x.pain == null ? "not rated (N5 by default)" : `N${x.pain}`}`);
  audit(u, "Recorded FedRAMP incident evaluation (IEC)", { system: systemId, entity: "incident", id, details: { reportable: x.reportable || undefined, pain: x.pain ?? undefined } });
}

/** Record that a FedRAMP incident report was sent to the affected parties. */
export function markIecSent(u: User, systemId: number, id: number, type: IecReport, at: string) {
  assertCan(u, systemId, "record a FedRAMP incident report");
  const i = incident(systemId, id);
  if (!i) throw new Error("Incident not found.");
  if (!(IEC_REPORTS as readonly string[]).includes(type)) throw new Error("Unknown report type.");
  const x = parseIec(i.fr);
  if (x.reportable !== "yes") throw new Error("Only a FedRAMP Reportable Incident is reported.");
  x.sent = [...x.sent, { type, at }];
  run("UPDATE incidents SET fr = ? WHERE id = ?", JSON.stringify(x), id);
  event(id, u, "Report", `FedRAMP ${type} Incident Report sent`);
  audit(u, "Recorded a FedRAMP incident report as sent", { system: systemId, entity: "incident", id, details: { type, at } });
}

/** An incident's FedRAMP report of a type, or why it can't be built yet. */
export function iecReportFor(systemId: number, id: number, type: IecReport) {
  const i = incident(systemId, id);
  if (!i) return null;
  const x = parseIec(i.fr);
  try {
    return { i, x, report: buildIecReport(type, { ...i, events: incidentEvents(id) }, x, registration(systemId).fr_cpo_uri), error: null as string | null };
  } catch (e) { return { i, x, report: null, error: (e as Error).message }; }
}

/** Incidents on every live system the user can see: all open ones, and those closed within the lookback. One query; most urgent first. */
export function incidentsAcross(u: User, now = Date.now()) {
  const ids = visibleSystemIds(u);
  const since = new Date(now - CLOSED_LOOKBACK_DAYS * 86_400_000).toISOString();
  const hours = reportHours();
  return all<Incident & { system: string; acronym: string | null }>(
    `SELECT i.*, s.name AS system, s.acronym, NULL AS creator, NULL AS closer FROM incidents i JOIN systems s ON s.id = i.system_id
     WHERE s.disposed_at IS NULL AND (i.stage <> 'Closed' OR i.closed_at >= ?)`, since)
    .filter((i) => ids === "all" || ids.includes(i.system_id))
    .map((i) => ({ ...i, report: reportStatus(i, hours, now) }))
    .sort(incidentOrder);
}
