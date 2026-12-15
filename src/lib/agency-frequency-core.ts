// Assessment frequencies an agency baseline sets for a system's controls: CMS ARS gives each control an assessment
// frequency ("Annually (365 Days)", "Three (3) Years", "Quarterly", "Monthly"); DHS 4300A Attachment CC names core
// controls that are assessed every year. Pure: the plan compares those with the system's own frequencies.
import { isCmsBaseline, type CmsData } from "./cms-ars-core.ts";
import { isDhsBaseline, type DhsData } from "./dhs-baselines-core.ts";

/** Days in an ARS frequency, or null where it sets none ("Not Specified", "System", blank). */
export function freqDays(text: string | undefined): number | null {
  const t = (text ?? "").toLowerCase();
  if (/^annually\b/.test(t)) return 365;
  if (/^three \(3\) years\b/.test(t)) return 1095;
  if (/^two \(2\) years\b/.test(t)) return 730;
  if (/^six \(6\) months\b/.test(t)) return 182;
  if (/^quarterly\b/.test(t)) return 90;
  if (/^monthly\b/.test(t)) return 30;
  return null;
}

export type FreqRow = { control_id: string; assess_frequency_days: number; included: number };
export type FreqChange = { control_id: string; from: number; to: number; basis: string };
export type FreqPlan = {
  /** Who sets the frequencies, for the page and the audit log. */
  source: string;
  /** Controls assessed less often than the agency requires: brought in to its frequency. */
  tighten: FreqChange[];
  /** Controls assessed more often than the agency requires: lengthened only when asked. */
  lengthen: FreqChange[];
  /** Selected controls the agency gives no frequency for. */
  unset: number;
};

/** The plan for a system on a CMS ARS or DHS 4300A baseline; null for any other baseline. Tailored-out controls are left alone. */
export function agencyFrequencyPlan(baseline: string | null, rows: FreqRow[], data: { cms?: CmsData | undefined; dhs?: DhsData | undefined }): FreqPlan | null {
  const plan = (source: string, target: (id: string) => { days: number; basis: string } | null, lengthenToo: boolean): FreqPlan => {
    const p: FreqPlan = { source, tighten: [], lengthen: [], unset: 0 };
    for (const r of rows) {
      if (!r.included) continue;
      const t = target(r.control_id);
      if (!t) { p.unset++; continue; }
      if (r.assess_frequency_days > t.days) p.tighten.push({ control_id: r.control_id, from: r.assess_frequency_days, to: t.days, basis: t.basis });
      else if (lengthenToo && r.assess_frequency_days < t.days) p.lengthen.push({ control_id: r.control_id, from: r.assess_frequency_days, to: t.days, basis: t.basis });
    }
    return p;
  };
  if (isCmsBaseline(baseline) && data.cms) {
    const cms = data.cms;
    return plan(`CMS ARS ${cms.source.version}`, (id) => {
      const text = cms.controls[id]?.assess, days = freqDays(text);
      return days ? { days, basis: text! } : null;
    }, true);
  }
  if (isDhsBaseline(baseline) && data.dhs) {
    // DHS sets no frequency for the rest, so only core controls are planned, and never lengthened.
    const core = new Set(data.dhs.core.map((c) => c.id));
    return plan("DHS 4300A Attachment CC", (id) => (core.has(id) ? { days: 365, basis: "DHS core control: assessed annually" } : null), false);
  }
  return null;
}
