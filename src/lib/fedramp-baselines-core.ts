// FedRAMP Rev. 5 baselines from the legacy FedRAMP Security Controls Baseline workbook (bundled in data/fedramp).
// Pure: no file or database access.

export type FedrampLevel = "low" | "moderate" | "high" | "li-saas";
export type FedrampData = {
  source: { publisher: string; repository: string; path: string; commit: string; commitDate: string; sha256: string; bytes: number };
  notice: string;
  tailoringKey: Record<string, string>;
  baselines: { low: string[]; moderate: string[]; high: string[]; "li-saas": { id: string; action: string }[] };
};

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
  return `${m[1].toLowerCase()}-${m[2]}${m[3] ? "." + m[3] : ""}`;
}
