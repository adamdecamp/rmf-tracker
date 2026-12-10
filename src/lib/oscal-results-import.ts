import "server-only";
import crypto from "node:crypto";
import { all, get, run, tx } from "./db";
import { audit, assertRole, hasRole, type User } from "./auth";
import { getSystem } from "./systems";
import { bareId, withRev } from "./rev";
import { uuidFor } from "./oscal";
import { needsValidation, downgradeNeedsApproval, DOWNGRADE_ROLES, pendingClosure, requestClosure } from "./sod";
import { poamOwner } from "./poam-owner";
import { parsePoam, parseAr, poamPlan, arPlan, type ParsedPoam, type ParsedAr, type LocalPoam } from "./oscal-results-import-core";
export * from "./oscal-results-import-core";

// OSCAL POA&M and assessment results import (docs/GRC-SYNC-DESIGN.md). Decided 2026-11-30: the system's ISSO or an admin
// applies an import; connectors stay read-only; closures still go through RAMP's closure validation.

export type ImportKind = "poam" | "ar";
const KIND = { poam: "oscal-poam", ar: "oscal-ar" } as const;
export type StoredPoam = { id: number; filename: string; sha256: string; source: string; data: ParsedPoam };
export type StoredAr = { id: number; filename: string; sha256: string; source: string; data: ParsedAr };

/** Who may apply an OSCAL POA&M or assessment results import: the system's ISSO, or an admin. */
export const assertImporter = (u: User, systemId: number) => assertRole(u, systemId, ["ISSO"], "import OSCAL POA&M or assessment results");

export function readResultsUpload(systemId: number, u: User, kind: ImportKind, name: string, data: Buffer, source: string) {
  assertImporter(u, systemId);
  let json: unknown;
  try { json = JSON.parse(data.toString("utf8").replace(/^﻿/, "")); } catch { throw new Error("The file is not JSON. Export it from the other tool as OSCAL JSON."); }
  const parsed = kind === "poam" ? parsePoam(json) : parseAr(json);
  const sha = crypto.createHash("sha256").update(data).digest("hex");
  run("DELETE FROM emass_file_imports WHERE created_at < datetime('now', '-1 day')");
  const label = source.trim().slice(0, 80) || "OSCAL import";
  const id = Number(run("INSERT INTO emass_file_imports(system_id, user_id, kind, filename, sha256, data) VALUES (?,?,?,?,?,?)", systemId, u.id, KIND[kind], name.slice(0, 200), sha, JSON.stringify({ source: label, parsed })).lastInsertRowid);
  audit(u, kind === "poam" ? "Uploaded OSCAL POA&M for import" : "Uploaded OSCAL assessment results for import", { system: systemId, details: { file: name, sha256: sha, source: label, ...(kind === "poam" ? { items: (parsed as ParsedPoam).items.length } : { results: (parsed as ParsedAr).results.length }) } });
  return id;
}

function stored<T>(systemId: number, id: number, userId: number, kind: ImportKind): { id: number; filename: string; sha256: string; source: string; data: T } | null {
  const r = get<{ id: number; filename: string; sha256: string; data: string }>("SELECT id, filename, sha256, data FROM emass_file_imports WHERE id = ? AND system_id = ? AND user_id = ? AND kind = ? AND created_at >= datetime('now', '-1 day')", id, systemId, userId, KIND[kind]);
  if (!r) return null;
  const d = JSON.parse(r.data) as { source: string; parsed: T };
  return { id: r.id, filename: r.filename, sha256: r.sha256, source: d.source, data: d.parsed };
}
export const storedPoam = (systemId: number, id: number, userId: number) => stored<ParsedPoam>(systemId, id, userId, "poam") as StoredPoam | null;
export const storedAr = (systemId: number, id: number, userId: number) => stored<ParsedAr>(systemId, id, userId, "ar") as StoredAr | null;

/* ---------- POA&M ---------- */

const localPoams = (systemId: number) => all<LocalPoam>("SELECT id, weakness, description, control_id, severity, likelihood, impact, status, scheduled_completion, remediation_plan, ext_id FROM poam_items WHERE system_id = ?", systemId)
  .map((p) => ({ ...p, control_id: p.control_id ? bareId(p.control_id) : null }));
const CLOSED = new Set(["Completed", "Closed"]);

export function poamPreview(systemId: number, imp: StoredPoam, mode: "fill" | "overwrite") {
  // When the importing tool owns this system's POA&M, its file is the record: its values replace RAMP's, and its
  // closures and risk acceptances apply as reported.
  const owned = poamOwner(systemId) === imp.source;
  const plan = poamPlan(imp.data.items, localPoams(systemId), owned ? "overwrite" : mode, (id) => uuidFor("poam-item", id));
  // How each planned status change would be applied: closures RAMP requires validation for become requests.
  const sevOf = new Map(localPoams(systemId).map((p) => [p.id, p.severity]));
  const statusRoute = (r: (typeof plan)[number]) => !r.status ? null
    : owned ? `applied: ${imp.source} owns this POA&M`
    : r.status.to === "Risk Accepted" ? "not applied: risk acceptance is decided in RAMP"
    : CLOSED.has(r.status.to) ? (pendingClosure(r.localId!) ? "a closure request is already pending" : needsValidation(sevOf.get(r.localId!)) ? "closure request for validation" : "applied")
    : "applied";
  const closedNew = plan.filter((r) => r.action === "Import" && r.item.status && CLOSED.has(r.item.status)).length;
  return { plan: plan.map((r) => ({ ...r, route: statusRoute(r) })), closedNew, owned };
}

export function applyPoam(systemId: number, imp: StoredPoam, u: User, mode: "fill" | "overwrite", opts: { includeClosed: boolean }) {
  assertImporter(u, systemId);
  const s = getSystem(systemId)!;
  const { plan, owned } = poamPreview(systemId, imp, mode);
  const counts = { imported: 0, updated: 0, closures: 0, statusSet: 0, skippedClosed: 0, notApplied: 0, severityKept: 0 };
  // Lowering an item out of the closure scope is the ISSM's call (or the AO's), as in the POA&M editor; a file the importer
  // brings can't do it for them. A tool that owns the POA&M is the record, so its values still apply.
  const mayLower = owned || hasRole(u, systemId, [...DOWNGRADE_ROLES]);
  const sevNow = new Map(all<{ id: number; severity: string }>("SELECT id, severity FROM poam_items WHERE system_id = ?", systemId).map((p) => [p.id, p.severity]));
  tx(() => {
    for (const r of plan) {
      const it = r.item;
      if (r.action === "Import") {
        if (it.status && CLOSED.has(it.status) && !opts.includeClosed) { counts.skippedClosed++; continue; }
        const status = it.status === "Risk Accepted" && !owned ? "Ongoing" : it.status ?? "Open";
        if (it.status === "Risk Accepted" && !owned) counts.notApplied++;
        const id = Number(run(`INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, likelihood, impact, status, scheduled_completion, remediation_plan, completed_at, ext_source, ext_id, ext_synced_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, datetime('now'))`,
          systemId, it.control ? withRev(s.control_rev, it.control) : null, it.title, [it.description, it.remarks ? `Remarks from ${imp.source}: ${it.remarks}` : ""].filter(Boolean).join("\n\n").slice(0, 8000),
          imp.source.slice(0, 300), it.severity ?? "Moderate", it.likelihood ?? null, it.impact ?? null, status, it.deadline, it.remediation, CLOSED.has(status) ? new Date().toISOString().slice(0, 10) : null, imp.source, it.uuid).lastInsertRowid);
        for (const m of it.milestones) run("INSERT INTO poam_milestones(poam_id, description, due_date) VALUES (?,?,?)", id, m.title, m.date);
        counts.imported++;
        continue;
      }
      if (r.action !== "Update" || r.localId == null) continue;
      const changes = r.changes.filter((c) => mayLower || c.field !== "severity" || !downgradeNeedsApproval(sevNow.get(r.localId!), c.to));
      if (changes.length < r.changes.length) counts.severityKept++;
      const sets = changes.map((c) => `${c.field} = ?`), vals: string[] = changes.map((c) => (c.field === "control_id" ? withRev(s.control_rev, c.to) : c.to));
      if (r.status && !CLOSED.has(r.status.to) && (owned || r.status.to !== "Risk Accepted")) { sets.push("status = ?"); vals.push(r.status.to); counts.statusSet++; }
      if (sets.length) { run(`UPDATE poam_items SET ${sets.join(", ")}, ext_synced_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND system_id = ?`, ...vals, r.localId, systemId); counts.updated++; }
      else run("UPDATE poam_items SET ext_synced_at = datetime('now') WHERE id = ?", r.localId);
      if (r.status && r.status.to === "Risk Accepted" && !owned) counts.notApplied++;
      if (r.status && CLOSED.has(r.status.to) && r.route !== "a closure request is already pending") {
        const p = get<{ id: number; system_id: number; severity: string }>("SELECT id, system_id, severity FROM poam_items WHERE id = ?", r.localId)!;
        if (r.route === "closure request for validation") { requestClosure(u, p, r.status.to, `Reported ${r.item.statusOrig || "closed"} in ${imp.source} (${imp.filename}).${it.remarks ? ` ${it.remarks}` : ""}`); counts.closures++; }
        else {
          run("UPDATE poam_items SET status = ?, completed_at = COALESCE(completed_at, date('now')), updated_at = datetime('now') WHERE id = ?", r.status.to, r.localId); counts.statusSet++;
          // The owner closed it: a request still waiting here is moot, and is withdrawn with the reason.
          if (owned) run("UPDATE poam_closures SET status = 'Withdrawn', decided_by = ?, decided_at = datetime('now'), decision_note = ? WHERE poam_id = ? AND status = 'Pending'", u.id, `Superseded: closed by ${imp.source}, which owns this POA&M (${imp.filename}).`, r.localId);
        }
      }
    }
    run("DELETE FROM emass_file_imports WHERE id = ?", imp.id);
  });
  audit(u, "Imported OSCAL POA&M", { system: systemId, details: { file: imp.filename, sha256: imp.sha256, source: imp.source, mode: owned ? "overwrite (owner)" : mode, ...counts } });
  return counts;
}

/* ---------- assessment results ---------- */

function arContext(systemId: number) {
  const s = getSystem(systemId)!;
  const selected = new Set(all<{ control_id: string }>("SELECT control_id FROM system_controls WHERE system_id = ? AND included = 1", systemId).map((r) => bareId(r.control_id)));
  const local = all<{ id: number; status: string; ext_id: string | null }>("SELECT id, status, ext_id FROM assessments WHERE system_id = ?", systemId);
  return { s, selected, local };
}

export function arPreview(systemId: number, imp: StoredAr) {
  const { selected, local } = arContext(systemId);
  return arPlan(imp.data.results, local, selected, (id) => uuidFor("result", id));
}

const KINDS = ["Initial", "Annual", "Continuous Monitoring", "Change-Driven"];
export function applyAr(systemId: number, imp: StoredAr, u: User, kind: string) {
  assertImporter(u, systemId);
  const { s, selected, local } = arContext(systemId);
  const plan = arPlan(imp.data.results, local, selected, (id) => uuidFor("result", id));
  const k = KINDS.includes(kind) ? kind : "Continuous Monitoring";
  let created = 0, updated = 0, results = 0;
  tx(() => {
    for (const r of plan) {
      if (r.action !== "Create" && r.action !== "Update") continue;
      const fs = r.result.findings.filter((f) => selected.has(f.control));
      const cids = [...new Set(fs.map((f) => withRev(s.control_rev, f.control)))];
      let aid = r.localId ?? 0;
      if (r.action === "Create") {
        aid = Number(run(`INSERT INTO assessments(system_id, name, kind, status, independent, start_date, end_date, scope, methodology, control_ids, ext_source, ext_id, ext_synced_at)
          VALUES (?,?,?, 'In Progress', 1, ?,?,?,?,?,?,?, datetime('now'))`,
          systemId, r.result.title, k, r.result.start, r.result.end, r.result.description.slice(0, 4000), `Imported from ${imp.source} as OSCAL assessment results (${imp.filename}). Review the results, then mark the assessment Complete to update control status.`,
          JSON.stringify(cids), imp.source, r.result.uuid).lastInsertRowid);
        created++;
      } else {
        const have = (() => { try { return JSON.parse(get<{ control_ids: string }>("SELECT control_ids FROM assessments WHERE id = ?", aid)!.control_ids) as string[]; } catch { return []; } })();
        run("UPDATE assessments SET control_ids = ?, ext_synced_at = datetime('now') WHERE id = ?", JSON.stringify([...new Set([...have, ...cids])]), aid);
        updated++;
      }
      for (const f of fs) {
        run(`INSERT INTO assessment_results(assessment_id, control_id, objective_id, result, methods, evidence, finding, severity, assessed_by) VALUES (?,?,?,?,?,?,?,?,?)
             ON CONFLICT(assessment_id, control_id, objective_id) DO UPDATE SET result = excluded.result, evidence = excluded.evidence, finding = excluded.finding, assessed_by = excluded.assessed_by, assessed_at = datetime('now')`,
          aid, withRev(s.control_rev, f.control), f.objective, f.result, "Examine", f.evidence, f.finding, null, u.id);
        results++;
      }
    }
    run("DELETE FROM emass_file_imports WHERE id = ?", imp.id);
  });
  audit(u, "Imported OSCAL assessment results", { system: systemId, details: { file: imp.filename, sha256: imp.sha256, source: imp.source, created, updated, results } });
  return { created, updated, results };
}
