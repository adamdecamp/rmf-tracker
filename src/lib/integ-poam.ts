import "server-only";
import { all, get, run, tx } from "./db";
import { audit, type User } from "./auth";
import { getSystem } from "./systems";
import { kevMap } from "./kev";
import { withRev } from "./rev";
import { needsValidation, requestClosure, pendingClosure } from "./sod";
import { INTEG_POAM_SOURCE, poamBlocker, poamFields, type PoamFinding } from "./integ-poam-core";
import type { Severity } from "./integ-core";

const POAM_SEVERITIES = ["Very Low", "Low", "Moderate", "High", "Very High"];
const sevRank = (s: string) => POAM_SEVERITIES.indexOf(s);

type Row = { id: number; type: string; title: string; severity: Severity | null; system_id: number | null; status: string; cves: string; stig_rule: string | null; kev: number; first_seen: string; last_seen: string | null;
  due_date: string | null; risk: number | null; risk_why: string; corr_why: string; marking: string | null; owner_id: number | null; exception_note: string | null; exception_until: string | null; poam_id: number | null;
  asset: string | null; asset_ip: string | null };

const rowSql = `SELECT f.*, a.name AS asset, a.ip AS asset_ip FROM integ_findings f LEFT JOIN integ_assets a ON a.id = f.asset_id WHERE f.id = ?`;

function toPoamFinding(r: Row): PoamFinding {
  const obs = all<{ product: string; remediation: string | null; state: string }>("SELECT product, remediation, state FROM integ_obs WHERE finding_id = ? ORDER BY state = 'open' DESC, id", r.id);
  const cves = JSON.parse(r.cves) as string[];
  const kev = kevMap();
  const kevDue = cves.map((c) => kev.get(c)?.due).filter((d): d is string => !!d).sort()[0] ?? null;
  return { id: r.id, type: r.type, title: r.title, severity: r.severity, asset: r.asset, asset_ip: r.asset_ip, cves, stig_rule: r.stig_rule, kev: !!r.kev, kev_due: kevDue,
    sources: [...new Set(obs.map((o) => o.product))], first_seen: r.first_seen, last_seen: r.last_seen, due_date: r.due_date, risk: r.risk, risk_why: JSON.parse(r.risk_why || "[]"),
    corr_why: r.corr_why, remediation: obs.find((o) => o.remediation)?.remediation ?? null, marking: r.marking, status: r.status };
}

/** The open POA&M item a finding is linked to, if any (a completed or closed one no longer counts as the live link). */
export function linkedPoam(fid: number) {
  return get<{ id: number; status: string; system_id: number }>("SELECT p.id, p.status, p.system_id FROM integ_findings f JOIN poam_items p ON p.id = f.poam_id WHERE f.id = ?", fid) ?? null;
}

/**
 * Raise (or refresh) POA&M items for findings on one system. Each finding gets its own item, linked both ways, so the
 * asset, sources and evidence stay traceable. An active exception is recorded on the item as a requested risk acceptance;
 * the item stays Open, because only the AO or AODR may accept risk on the POA&M.
 * A linked item that is still open is refreshed; its scheduled completion can only move earlier (e.g. a new KEV due date).
 */
export function raisePoams(u: User, systemId: number, fids: number[]) {
  const sys = getSystem(systemId);
  if (!sys) throw new Error("System not found.");
  let made = 0, refreshed = 0;
  const skipped: string[] = [];
  tx(() => {
    for (const fid of fids) {
      const r = get<Row>(rowSql, fid);
      if (!r) continue;
      if (r.system_id !== systemId) { skipped.push(`#${fid}: on another system`); continue; }
      const block = poamBlocker(r, r.system_id);
      if (block) { skipped.push(`#${fid}: ${block}`); continue; }
      const p = poamFields(toPoamFinding(r));
      const requested = r.status === "Exception" && r.exception_until && r.exception_until >= new Date().toISOString().slice(0, 10)
        ? `
Risk acceptance requested (exception on the integration finding, expires ${r.exception_until}): ${r.exception_note}. The AO or AODR decides it on this item.` : "";
      const live = r.poam_id ? get<{ id: number; status: string; severity: string }>("SELECT id, status, severity FROM poam_items WHERE id = ? AND status IN ('Open','Ongoing','Risk Accepted')", r.poam_id) : undefined;
      if (live) {
        // Like the scheduled completion, a refresh only ever raises the severity: lowering an item's severity is a
        // person's decision (the ISSM's, for items whose closure needs validation), never a side effect of a new scan.
        const severity = sevRank(p.severity) > sevRank(live.severity) ? p.severity : live.severity;
        run(`UPDATE poam_items SET weakness = ?, description = ?, severity = ?, remediation_plan = CASE WHEN remediation_plan = '' THEN ? ELSE remediation_plan END,
             scheduled_completion = CASE WHEN ? IS NOT NULL AND (scheduled_completion IS NULL OR scheduled_completion > ?) THEN ? ELSE scheduled_completion END, updated_at = datetime('now') WHERE id = ?`,
          p.weakness, p.description + requested, severity, p.remediation_plan, p.scheduled_completion, p.scheduled_completion, p.scheduled_completion, live.id);
        refreshed++;
        continue;
      }
      const id = Number(run(`INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, status, scheduled_completion, remediation_plan, owner_id) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        systemId, withRev(sys.control_rev, p.control), p.weakness, p.description + requested, INTEG_POAM_SOURCE, p.severity, "Open", p.scheduled_completion, p.remediation_plan, r.owner_id).lastInsertRowid);
      run("UPDATE integ_findings SET poam_id = ? WHERE id = ?", id, fid);
      made++;
    }
  });
  audit(u, "Raised POA&M items from integration findings", { system: systemId, details: { findings: fids.length, created: made, refreshed, skipped: skipped.slice(0, 20) } });
  return { made, refreshed, skipped };
}

/**
 * Complete linked POA&M items whose finding a person has verified closed. Items whose severity needs validation
 * (separation of duties, AC-5) become closure requests for the ISSM or SCA instead. Nothing else closes an item:
 * a finding that is only "Fixed - pending verification" or a false positive is listed for a decision.
 */
export function completeVerified(u: User, systemId: number) {
  const rows = all<{ pid: number; severity: string; fid: number; fstatus: string; note: string | null; verified_at: string | null }>(
    `SELECT p.id AS pid, p.severity, f.id AS fid, f.status AS fstatus, f.status_note AS note, f.verified_at FROM poam_items p JOIN integ_findings f ON f.poam_id = p.id
     WHERE p.system_id = ? AND p.status IN ('Open','Ongoing')`, systemId);
  const done: number[] = [], requested: number[] = [], decide: string[] = [];
  tx(() => {
    for (const r of rows) {
      if (r.fstatus === "False positive" || r.fstatus === "Fixed - pending verification") { decide.push(`#${r.pid} (finding ${r.fstatus.toLowerCase()})`); continue; }
      if (r.fstatus !== "Closed - verified") continue;
      const evidence = `Verified closed ${String(r.verified_at ?? "").slice(0, 10)} on integration finding #${r.fid}: ${r.note ?? ""}`.trim();
      if (needsValidation(r.severity)) {
        if (!pendingClosure(r.pid)) { requestClosure(u, { id: r.pid, system_id: systemId, severity: r.severity }, "Completed", evidence); requested.push(r.pid); }
        continue;
      }
      run("UPDATE poam_items SET status = 'Completed', completed_at = datetime('now'), updated_at = datetime('now'), description = description || ? WHERE id = ?", `\n${evidence}`, r.pid);
      done.push(r.pid);
    }
  });
  audit(u, "Completed POA&M items for verified integration findings", { system: systemId, details: { completed: done, requested, decide: decide.slice(0, 20) } });
  return { done, requested, decide };
}

/** Findings on a system that could be raised now (not yet linked to a live item), for the bulk action. */
export function raisable(systemId: number, f: { type?: string; minSeverity?: Severity }) {
  const rank: Record<string, number> = { critical: 5, high: 4, medium: 3, low: 2, info: 1 };
  return all<{ id: number; severity: Severity | null }>(
    `SELECT f.id, f.severity FROM integ_findings f LEFT JOIN poam_items p ON p.id = f.poam_id AND p.status IN ('Open','Ongoing','Risk Accepted')
     WHERE f.system_id = ? AND f.type IN ('vulnerability','configuration') AND f.status IN ('Open','Fixed - pending verification','Exception') AND p.id IS NULL ${f.type ? "AND f.type = ?" : ""}`,
    systemId, ...(f.type ? [f.type] : []))
    .filter((r) => !f.minSeverity || (r.severity ? rank[r.severity] : 3) >= rank[f.minSeverity]).map((r) => r.id);
}

export { INTEG_POAM_SOURCE };
