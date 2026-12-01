import "server-only";
import { all, get, run } from "./db";
import { audit, hasRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { registration } from "./registration";
import { changesFor } from "./changes";
import { incidentsFor } from "./incidents";
import { parseScn } from "./fedramp-scn-core";
import { parseIec } from "./fedramp-iec-core";
import { buildOcr, nextOcrPeriod, nextOcrDue, ocrProblem, type OcrEntries } from "./fedramp-ocr-core";

export type OcrRow = { id: number; system_id: number; period_from: string; period_to: string; entries: string; sent_at: string | null; created_at: string; updated_at: string | null };
const EMPTY: OcrEntries = { dataChanges: [], recommendations: [], agencies: [], acceptedSummary: "", feedbackSummary: "" };
export const ocrEntries = (r: Pick<OcrRow, "entries">): OcrEntries => { try { return { ...EMPTY, ...JSON.parse(r.entries || "{}") }; } catch { return { ...EMPTY }; } };

export const ocrReports = (systemId: number) => all<OcrRow>("SELECT * FROM fr_ocr_reports WHERE system_id = ? ORDER BY period_to DESC", systemId);
const one = (systemId: number, id: number) => get<OcrRow>("SELECT * FROM fr_ocr_reports WHERE system_id = ? AND id = ?", systemId, id) ?? null;
const must = (u: User, systemId: number) => { if (!hasRole(u, systemId, EDITOR_ROLES)) throw new Error("You need the SO, ISSM, ISSO, CCP or PO role on this system to edit Ongoing Certification Reports."); };

/** Where the reports stand: the last period reported and when the next is due (3 months after it ended). */
export function ocrPicture(systemId: number, today = new Date().toISOString().slice(0, 10)) {
  const list = ocrReports(systemId);
  const last = list.find((r) => r.sent_at) ?? null;
  const due = nextOcrDue(last?.period_to ?? null);
  return { list, last, due, overdue: !!due && today > due };
}

/** Start the next report: its period follows the last one, and agencies carry over from it. */
export function createOcr(u: User, systemId: number, today = new Date().toISOString().slice(0, 10)) {
  must(u, systemId);
  const prev = ocrReports(systemId)[0];
  const p = nextOcrPeriod(prev?.period_to ?? null, today);
  const entries: OcrEntries = { ...EMPTY, agencies: prev ? ocrEntries(prev).agencies : [] };
  const id = Number(run("INSERT INTO fr_ocr_reports(system_id, period_from, period_to, entries, created_by) VALUES (?,?,?,?,?)", systemId, p.from, p.to, JSON.stringify(entries), u.id).lastInsertRowid);
  audit(u, "Started a FedRAMP Ongoing Certification Report", { system: systemId, details: { id, from: p.from, to: p.to } });
  return id;
}

export function saveOcr(u: User, systemId: number, id: number, x: { from: string; to: string; entries: OcrEntries }) {
  must(u, systemId);
  if (!one(systemId, id)) throw new Error("Report not found.");
  const p = ocrProblem(x.from, x.to);
  if (p) throw new Error(p);
  const lines = (a: string[]) => a.map((s) => s.trim().slice(0, 1000)).filter(Boolean).slice(0, 200);
  const e: OcrEntries = { dataChanges: lines(x.entries.dataChanges), recommendations: lines(x.entries.recommendations), agencies: lines(x.entries.agencies),
    acceptedSummary: x.entries.acceptedSummary.trim().slice(0, 4000), feedbackSummary: x.entries.feedbackSummary.trim().slice(0, 8000) };
  run("UPDATE fr_ocr_reports SET period_from = ?, period_to = ?, entries = ?, updated_at = datetime('now') WHERE id = ?", x.from, x.to, JSON.stringify(e), id);
  audit(u, "Updated a FedRAMP Ongoing Certification Report", { system: systemId, details: { id } });
}

export function markOcrSent(u: User, systemId: number, id: number, at: string | null) {
  must(u, systemId);
  if (!one(systemId, id)) throw new Error("Report not found.");
  run("UPDATE fr_ocr_reports SET sent_at = ?, updated_at = datetime('now') WHERE id = ?", at, id);
  audit(u, at ? "Recorded a FedRAMP Ongoing Certification Report as sent" : "Cleared a FedRAMP Ongoing Certification Report's sent date", { system: systemId, details: { id, at: at ?? undefined } });
}

/** The report as FedRAMP's draft schema shapes it, drawn from the period's changes, incidents and accepted POA&M items. */
export function ocrFor(systemId: number, id: number) {
  const r = one(systemId, id);
  if (!r) return null;
  const entries = ocrEntries(r);
  const changes = changesFor(systemId).map((c) => { const s = parseScn(c.scn); return { id: c.id, title: c.title, type: s.type, plannedStart: s.plannedStart, implementedAt: c.implemented_at, status: c.status }; });
  const incidents = incidentsFor(systemId).map((i) => ({ i, x: parseIec(i.fr) })).filter(({ x }) => x.reportable === "yes")
    .map(({ i, x }) => ({ id: i.id, title: i.title, occurredAt: x.startedAt ?? i.detected_at, resolvedAt: x.resolvedAt ?? i.closed_at, lessons: i.lessons }));
  const accepted = all<{ severity: string }>("SELECT severity FROM poam_items WHERE system_id = ? AND status = 'Risk Accepted'", systemId);
  return { row: r, entries, json: buildOcr({ cpoUri: registration(systemId).fr_cpo_uri, from: r.period_from, to: r.period_to, entries, changes, incidents, accepted }) };
}
