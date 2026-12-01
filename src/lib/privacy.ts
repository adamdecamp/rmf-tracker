import "server-only";
import { all, get } from "./db";
import { getSystem } from "./systems";
import { blankPrivacy, determination, privacyConflicts, PII_INFO_TYPES, obligations, privacyControlResults, reviewState, ARRAY_FIELDS, type Privacy } from "./privacy-core";
export * from "./privacy-core";

export type PrivacyRow = Privacy & { system_id: number; submitted_at: string | null; updated_at: string | null; updated_by_name: string | null };

const list = (v: unknown) => { try { const a = JSON.parse(String(v ?? "[]")); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } };

/** The system's PTA/PIA record, or null when none has been started. */
export function privacyRecord(systemId: number): PrivacyRow | null {
  const r = get<Record<string, unknown>>("SELECT p.*, u.display_name AS updated_by_name FROM privacy_assessments p LEFT JOIN users u ON u.id = p.updated_by WHERE p.system_id = ?", systemId);
  if (!r) return null;
  for (const k of ARRAY_FIELDS) r[k] = list(r[k]);
  return r as unknown as PrivacyRow;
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
      piiConnections: all<{ name: string }>("SELECT name FROM interconnections WHERE system_id = ? AND pii_shared = 1 AND status <> 'Disconnected' ORDER BY name", systemId).map((r) => r.name),
      piiIncidents: get<{ n: number }>("SELECT COUNT(*) AS n FROM incidents WHERE system_id = ? AND pii = 1", systemId)?.n ?? 0,
      piiInfoTypes: all<{ code: string; name: string }>("SELECT t.code, t.name FROM system_info_types s JOIN info_types t ON t.id = s.info_type_id WHERE s.system_id = ?", systemId)
        .filter((t) => PII_INFO_TYPES.has(t.code)).map((t) => `${t.code} ${t.name}`),
    }),
    summary: { started: !!rec, collects: p.collects_pii, status: p.status, review: reviewState(p, today), nextReview: p.next_review, open: obs.filter((o) => o.state === "Open").length, impact: p.pii_impact },
  };
}

export const privacyResults = (systemId: number) => privacyPicture(systemId).results;
