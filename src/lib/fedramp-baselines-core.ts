// FedRAMP Rev. 5 baselines from the legacy FedRAMP Security Controls Baseline workbook (bundled in data/fedramp).
// Pure: no file or database access.

export type FedrampLevel = "low" | "moderate" | "high" | "li-saas";
export type FedrampData = {
  source: { publisher: string; repository: string; path: string; commit: string; commitDate: string; sha256: string; bytes: number };
  notice: string;
  tailoringKey: Record<string, string>;
  baselines: { low: string[]; moderate: string[]; high: string[]; "li-saas": { id: string; action: string; comment?: string }[] };
  /** Per level and control: FedRAMP-defined assignment and selection values, additional requirements and guidance, and
   *  continuous monitoring periodicity, as the workbook words them. */
  details: Record<"low" | "moderate" | "high", Record<string, FedrampDetail>>;
};
export type FedrampDetail = { params?: string; requirements?: string; conmon?: string };
export type FedrampGuidance = FedrampDetail & { level: string; inBaseline: boolean; tailoring?: string; tailoringMeaning?: string; comment?: string };

const LEVEL_NAME: Record<FedrampLevel, string> = { low: "Low", moderate: "Moderate", high: "High", "li-saas": "Tailored LI-SaaS" };

/** What FedRAMP's workbook says about a control for a system on a FedRAMP baseline ("fedramp-moderate"); null for
 *  other baselines. LI-SaaS uses the Low values and adds the tailoring action. */
export function fedrampGuidance(d: FedrampData, baseline: string | null, id: string): FedrampGuidance | null {
  if (!baseline?.startsWith("fedramp-")) return null;
  const level = baseline.slice(8) as FedrampLevel;
  if (!(level in LEVEL_NAME)) return null;
  const detail = d.details[level === "li-saas" ? "low" : level][id] ?? {};
  const li = level === "li-saas" ? d.baselines["li-saas"].find((r) => r.id === id) : undefined;
  const meaning = li && li.action.split(",").map((a) => d.tailoringKey[a.trim()]).filter(Boolean).join(" ");
  return { level: LEVEL_NAME[level], inBaseline: fedrampIds(d, level).includes(id), ...detail,
    ...(li ? { tailoring: li.action, ...(meaning ? { tailoringMeaning: meaning } : {}), ...(li.comment ? { comment: li.comment } : {}) } : {}) };
}

/** LI-SaaS tailoring actions that leave nothing for the CSP to do: the Federal Government's responsibility, or no security objective. */
export const LI_SAAS_EXCLUDED = new Set(["FED", "NSO"]);

/** Control IDs a FedRAMP baseline selects. LI-SaaS selects every Low control except those tailored FED or NSO alone;
 *  combined actions ("NSO, Attest") still ask the CSP for something, so they stay. */
export function fedrampIds(d: FedrampData, level: FedrampLevel): string[] {
  if (level === "li-saas") return d.baselines["li-saas"].filter((r) => !LI_SAAS_EXCLUDED.has(r.action)).map((r) => r.id);
  const ids = d.baselines[level];
  if (!ids) throw new Error("Unknown FedRAMP baseline.");
  return [...ids];
}

/** LI-SaaS tailoring action for a control, or null when the control isn't in the LI-SaaS worksheet. */
export const liSaasAction = (d: FedrampData, id: string) => d.baselines["li-saas"].find((r) => r.id === id)?.action ?? null;

/** "AC-2 (1)" → "ac-2.1", the catalog's ID form. */
export function fedrampToOscal(x: string): string {
  const m = /^([A-Z]{2})-(\d+)(?: ?\((\d+)\))?$/.exec(x.trim());
  if (!m) throw new Error(`Not a control ID: ${x}`);
  return `${(m[1] ?? "").toLowerCase()}-${m[2]}${m[3] ? "." + m[3] : ""}`;
}
