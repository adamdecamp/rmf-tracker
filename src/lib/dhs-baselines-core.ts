// DHS's NIST SP 800-53 Rev. 5 baselines from Attachment CC to DHS 4300A (bundled in data/dhs), with the values DHS sets
// for organization-defined parameters, the core controls DHS assesses every year, and the controls DHS took out of a
// baseline. Pure: no file or database access.

export type DhsLevel = "low" | "moderate" | "high";
export type DhsDetail = { assign?: string; values?: string; tier1?: string };
export type DhsData = {
  source: { publisher: string; title: string; url: string; listed: string; downloaded: string; sha256: string; bytes: number };
  notice: string;
  /** DHS's own column headings, shown beside the values they head. */
  columns: { assign: string; values: string; tier1: string };
  baselines: Record<DhsLevel, string[]>;
  details: Record<DhsLevel, Record<string, DhsDetail>>;
  core: { id: string; justification?: string }[];
  changes: { removed?: string; added?: string; justification?: string }[];
};
export type DhsGuidance = DhsDetail & { level: string; inBaseline: boolean; core: boolean; coreJustification?: string; removed?: string };

export const DHS_LEVELS: DhsLevel[] = ["low", "moderate", "high"];
const LEVEL_NAME: Record<DhsLevel, string> = { low: "Low", moderate: "Moderate", high: "High" };
export const isDhsBaseline = (baseline: string | null | undefined): baseline is `dhs-${DhsLevel}` =>
  !!baseline && baseline.startsWith("dhs-") && (DHS_LEVELS as string[]).includes(baseline.slice(4));

/** Control IDs a DHS baseline selects. */
export function dhsIds(d: DhsData, level: DhsLevel): string[] {
  const ids = d.baselines[level];
  if (!ids) throw new Error("Unknown DHS baseline.");
  return ids;
}

/** What Attachment CC says about a control for a system on a DHS baseline ("dhs-moderate"); null for other baselines. */
export function dhsGuidance(d: DhsData, baseline: string | null, id: string): DhsGuidance | null {
  if (!isDhsBaseline(baseline)) return null;
  const level = baseline.slice(4) as DhsLevel;
  const core = d.core.find((c) => c.id === id);
  const removed = d.changes.find((c) => c.removed === id)?.justification;
  return { level: LEVEL_NAME[level], inBaseline: d.baselines[level].includes(id), ...(d.details[level][id] ?? {}),
    core: !!core, ...(core?.justification ? { coreJustification: core.justification } : {}), ...(removed ? { removed } : {}) };
}
