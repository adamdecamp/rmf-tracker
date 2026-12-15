// What an agency baseline (CMS ARS, DHS 4300A Attachment CC) says about each of a system's controls, compact enough for
// the controls list, the SSP and the controls CSV: how often the agency has it assessed, its marks (DHS core control,
// CMS HVA overlay or supplemental, not in the agency's baseline) and the agency's values. Pure: no file or database access.
import { isCmsBaseline, type CmsData } from "./cms-ars-core.ts";
import { isDhsBaseline, type DhsData } from "./dhs-baselines-core.ts";
import { freqDays } from "./agency-frequency-core.ts";

export type AgencyMark = {
  /** The agency's assessment frequency as it words it, and in days where it sets one. */
  assess?: string; days?: number;
  /** CMS's review frequency. */
  review?: string;
  /** DHS core control (assessed every year). */
  core?: boolean;
  /** In CMS's HVA overlay; a CMS supplemental (optional) control. */
  hva?: boolean; supplemental?: boolean;
  /** On the system but not in the agency's baseline at its level. */
  notInBaseline?: boolean;
  /** The agency's values: DHS's Tier 1 values and values column, or CMS's statement with its parts. */
  values?: string;
};
export type AgencyMarks = {
  /** "CMS ARS 5.2" or "DHS 4300A Attachment CC". */
  source: string;
  kind: "cms" | "dhs";
  /** What the values are, for a heading. */
  valuesLabel: string;
  marks: Record<string, AgencyMark>;
};

/** Marks for the given controls on a CMS ARS or DHS 4300A baseline; null for any other baseline or without the data. */
export function agencyMarks(baseline: string | null, ids: string[], data: { cms?: CmsData | undefined; dhs?: DhsData | undefined }): AgencyMarks | null {
  if (isCmsBaseline(baseline) && data.cms) {
    const d = data.cms, level = baseline.slice(4) as keyof CmsData["baselines"];
    const sel = new Set(d.baselines[level]), hva = new Set(d.hva), sup = new Set(d.supplemental);
    const marks: Record<string, AgencyMark> = {};
    for (const id of ids) {
      const c = d.controls[id];
      if (!c) continue;
      const days = freqDays(c.assess);
      const parts = (c.parts ?? []).filter((p) => p.text).map((p) => `(${p.part}) ${p.text}`);
      marks[id] = {
        ...(c.assess ? { assess: c.assess } : {}), ...(days ? { days } : {}), ...(c.review ? { review: c.review } : {}),
        ...(hva.has(id) ? { hva: true } : {}), ...(sup.has(id) ? { supplemental: true } : {}), ...(!sel.has(id) ? { notInBaseline: true } : {}),
        ...(c.statement || parts.length ? { values: [c.statement, ...parts].filter(Boolean).join("\n") } : {}),
      };
    }
    return { source: `CMS ARS ${d.source.version}`, kind: "cms", valuesLabel: "CMS statement (🄻 Low, 🄼 Moderate, 🄷 High, 🅅 HVA mark CMS's value for each)", marks };
  }
  if (isDhsBaseline(baseline) && data.dhs) {
    const d = data.dhs, level = baseline.slice(4) as keyof DhsData["baselines"];
    const sel = new Set(d.baselines[level]), core = new Set(d.core.map((c) => c.id));
    const marks: Record<string, AgencyMark> = {};
    for (const id of ids) {
      const det = d.details[level][id] ?? {};
      const values = [det.tier1 && `${d.columns.tier1}: ${det.tier1}`, det.values && `${d.columns.values}: ${det.values}`].filter(Boolean).join("\n");
      const m: AgencyMark = {
        ...(core.has(id) ? { core: true, assess: "Annually (DHS core control)", days: 365 } : {}),
        ...(!sel.has(id) ? { notInBaseline: true } : {}), ...(values ? { values } : {}),
      };
      if (Object.keys(m).length) marks[id] = m;
    }
    return { source: "DHS 4300A Attachment CC", kind: "dhs", valuesLabel: "DHS values", marks };
  }
  return null;
}

/** True when a selected control is assessed less often than the agency requires. */
export const assessedTooRarely = (m: AgencyMark | undefined, systemDays: number, included = true) => !!(included && m?.days && systemDays > m.days);

/** Short labels for a mark, in the order shown. */
export function markLabels(m: AgencyMark | undefined): string[] {
  if (!m) return [];
  return [m.core && "Core", m.hva && "HVA", m.supplemental && "Supplemental", m.notInBaseline && "Not in baseline"].filter(Boolean) as string[];
}
