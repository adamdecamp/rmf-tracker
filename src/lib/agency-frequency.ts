import "server-only";
import { all, get, run, tx } from "./db";
import { audit, type User } from "./auth";
import { moduleOn } from "./modules";
import { cmsData } from "./cms-ars";
import { dhsData } from "./dhs-baselines";
import { agencyFrequencyPlan, type FreqRow } from "./agency-frequency-core";
import { agencyMarks } from "./agency-marks-core";

/** The agency frequency plan for a system, when its baseline is CMS ARS or DHS 4300A and that module is on. */
export function frequencyPlan(systemId: number) {
  const s = get<{ baseline: string | null; control_rev: string }>("SELECT baseline, control_rev FROM systems WHERE id = ?", systemId);
  if (!s?.baseline || s.control_rev !== "rev5") return null;
  const cms = s.baseline.startsWith("cms-") && moduleOn("cms") ? cmsData() : undefined;
  const dhs = s.baseline.startsWith("dhs-") && moduleOn("dhs") ? dhsData() : undefined;
  if (!cms && !dhs) return null;
  const rows = all<FreqRow>("SELECT control_id, assess_frequency_days, included FROM system_controls WHERE system_id = ?", systemId);
  return agencyFrequencyPlan(s.baseline, rows, { cms, dhs });
}

/** Set those frequencies: always the ones to tighten; the ones to lengthen only when asked. Logged with each change. */
export function applyFrequencyPlan(u: User, systemId: number, lengthen: boolean) {
  const p = frequencyPlan(systemId);
  if (!p) throw new Error("The system's baseline sets no assessment frequencies (CMS ARS or DHS 4300A, with its module on).");
  const changes = [...p.tighten, ...(lengthen ? p.lengthen : [])];
  tx(() => { for (const c of changes) run("UPDATE system_controls SET assess_frequency_days = ?, updated_at = datetime('now') WHERE system_id = ? AND control_id = ?", c.to, systemId, c.control_id); });
  if (changes.length) audit(u, `Set assessment frequencies from ${p.source}`, { system: systemId, details: { tightened: p.tighten.length, lengthened: lengthen ? p.lengthen.length : 0, changes: changes.map((c) => `${c.control_id}: ${c.from} -> ${c.to} days`) } });
  return { source: p.source, tightened: p.tighten.length, lengthened: lengthen ? p.lengthen.length : 0 };
}

/** What the system's agency baseline (CMS ARS or DHS 4300A, with its module on) says about the given controls; null otherwise. */
export function agencyMarksFor(s: { baseline: string | null; control_rev: string }, ids: string[]) {
  if (!s.baseline || s.control_rev !== "rev5") return null;
  const cms = s.baseline.startsWith("cms-") && moduleOn("cms") ? cmsData() : undefined;
  const dhs = s.baseline.startsWith("dhs-") && moduleOn("dhs") ? dhsData() : undefined;
  if (!cms && !dhs) return null;
  return agencyMarks(s.baseline, ids, { cms, dhs });
}
