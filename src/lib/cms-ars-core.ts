// CMS's Acceptable Risk Safeguards (ARS), bundled in data/cms: CMS's Low, Moderate and High baselines of SP 800-53 Rev. 5
// controls, its High Value Asset (HVA) overlay, and for each control CMS's statement (with CMS's values for each level,
// marked 🄻 Low, 🄼 Moderate, 🄷 High, 🅅 HVA), review and assessment frequencies, and HVA wording. Pure: no file or
// database access.

export type CmsLevel = "low" | "moderate" | "high";
export type CmsPart = { part: string; text?: string; levels?: string[] };
export type CmsControl = { title: string; statement: string; review?: string; assess?: string; levels: string[]; mac?: string; hva?: string; parts?: CmsPart[] };
export type CmsData = {
  source: { publisher: string; title: string; version: string; url: string; page: string; lastModified: string; downloaded: string; sha256: string; bytes: number };
  notice: string;
  marks: Record<string, string>;
  baselines: Record<CmsLevel, string[]>;
  hva: string[];
  supplemental: string[];
  noBaseline: string[];
  controls: Record<string, CmsControl>;
};
export type CmsGuidance = {
  level: string; version: string; inBaseline: boolean; inHva: boolean; supplemental: boolean; selectedAt: string[];
  statement: string; parts: CmsPart[]; review?: string; assess?: string; hva?: string;
};

export const CMS_LEVELS: CmsLevel[] = ["low", "moderate", "high"];
const NAME: Record<string, string> = { low: "Low", moderate: "Moderate", high: "High", hva: "HVA", supplemental: "Supplemental" };
export const cmsWord = (w: string) => NAME[w] ?? w;
export const isCmsBaseline = (baseline: string | null | undefined): baseline is `cms-${CmsLevel}` =>
  !!baseline && baseline.startsWith("cms-") && (CMS_LEVELS as string[]).includes(baseline.slice(4));

/** Control IDs a CMS ARS baseline selects. */
export function cmsIds(d: CmsData, level: CmsLevel): string[] {
  const ids = d.baselines[level];
  if (!ids) throw new Error("Unknown CMS ARS baseline.");
  return ids;
}

/** What the ARS says about a control for a system on a CMS baseline ("cms-moderate"); null for other baselines or a control the ARS doesn't list. */
export function cmsGuidance(d: CmsData, baseline: string | null, id: string): CmsGuidance | null {
  if (!isCmsBaseline(baseline)) return null;
  const c = d.controls[id];
  if (!c) return null;
  const level = baseline.slice(4) as CmsLevel;
  return {
    level: cmsWord(level), version: d.source.version, inBaseline: d.baselines[level].includes(id), inHva: d.hva.includes(id),
    supplemental: d.supplemental.includes(id), selectedAt: c.levels.map(cmsWord), statement: c.statement, parts: c.parts ?? [],
    ...(c.review ? { review: c.review } : {}), ...(c.assess ? { assess: c.assess } : {}), ...(c.hva ? { hva: c.hva } : {}),
  };
}
