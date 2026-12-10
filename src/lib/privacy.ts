import "server-only";
import { all, get } from "./db";
import { perSystem, systemRows } from "./org-batch";
import { getSystem } from "./systems";
import { visibleSystemIds, type User } from "./auth";
import { blankPrivacy, determination, privacyConflicts, PII_INFO_TYPES, obligations, privacyControlResults, reviewState, privacySummary, privacyOrder, ARRAY_FIELDS, type Privacy } from "./privacy-core";
export * from "./privacy-core";

export type PrivacyRow = Privacy & { system_id: number; submitted_at: string | null; updated_at: string | null; updated_by_name: string | null };

const list = (v: unknown) => { try { const a = JSON.parse(String(v ?? "[]")); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } };

/** The system's PTA/PIA record, or null when none has been started. */
export function privacyRecord(systemId: number): PrivacyRow | null {
  const sql = "SELECT p.*, u.display_name AS updated_by_name FROM privacy_assessments p LEFT JOIN users u ON u.id = p.updated_by";
  return perSystem("privacyRecord", systemId, () => { const r = get<Record<string, unknown>>(`${sql} WHERE p.system_id = ?`, systemId); return r ? parsed(r) as PrivacyRow : null; },
    () => new Map(all<Record<string, unknown>>(sql).map((r) => { const p = parsed(r) as PrivacyRow; return [p.system_id, p]; })), null);
}

const parsed = (r: Record<string, unknown>) => { for (const k of ARRAY_FIELDS) r[k] = list(r[k]); return r as unknown as Privacy & { system_id: number }; };

/**
 * Every live system the user can see, with its PTA outcome, PIA approval and review state, and the privacy obligations
 * its privacy page shows as open, in two queries.
 */
export function privacyAcross(u: User, today = new Date().toISOString().slice(0, 10)) {
  const ids = visibleSystemIds(u);
  const systems = all<{ id: number; name: string; acronym: string | null; control_rev: string; include_privacy: number }>("SELECT id, name, acronym, control_rev, include_privacy FROM systems WHERE disposed_at IS NULL ORDER BY name")
    .filter((s) => ids === "all" || ids.includes(s.id));
  const recs = new Map(all<Record<string, unknown>>("SELECT * FROM privacy_assessments").map((r) => { const p = parsed(r); return [p.system_id, p]; }));
  return systems.map((s) => ({ s: { id: s.id, name: s.name, acronym: s.acronym }, sum: privacySummary(recs.get(s.id) ?? null, { today, rev: s.control_rev, privacyBaseline: !!s.include_privacy }) }))
    .sort((a, b) => privacyOrder(a.sum, b.sum) || a.s.name.localeCompare(b.s.name));
}

export function privacyPicture(systemId: number) {
  const sys = getSystem(systemId)!;
  const rec = privacyRecord(systemId);
  const p: Privacy = rec ?? blankPrivacy();
  const today = new Date().toISOString().slice(0, 10);
  const ctx = { today, rev: sys.control_rev, privacyBaseline: !!sys.include_privacy };
  const obs = obligations(p, ctx);
  return {
    rec, p, ctx, obs, det: determination(p), results: privacyControlResults(p, ctx),
    conflicts: privacyConflicts(p.collects_pii, {
      systemPii: !!sys.privacy_pii,
      piiConnections: systemRows<{ name: string }>("piiConnections", systemId, "system_id", (where, by) => `SELECT name${by ? ", system_id" : ""} FROM interconnections WHERE ${where} AND pii_shared = 1 AND status <> 'Disconnected' ORDER BY ${by}name`, true).map((r) => r.name),
      piiIncidents: get<{ n: number }>("SELECT COUNT(*) AS n FROM incidents WHERE system_id = ? AND pii = 1", systemId)?.n ?? 0,
      piiInfoTypes: systemRows<{ code: string; name: string }>("piiInfoTypes", systemId, "s.system_id", (where, by) => `SELECT t.code, t.name${by ? ", s.system_id" : ""} FROM system_info_types s JOIN info_types t ON t.id = s.info_type_id WHERE ${where} ORDER BY ${by}s.id`, true)
        .filter((t) => PII_INFO_TYPES.has(t.code)).map((t) => `${t.code} ${t.name}`),
    }),
    summary: { started: !!rec, collects: p.collects_pii, status: p.status, review: reviewState(p, today), nextReview: p.next_review, open: obs.filter((o) => o.state === "Open").length, impact: p.pii_impact },
  };
}

export const privacyResults = (systemId: number) => privacyPicture(systemId).results;
