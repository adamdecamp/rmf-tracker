// CMMC scoping (32 CFR 170.19): asset categories, what each requires of the organization and of the assessment at
// Levels 1, 2 and 3, the gaps that would stall an assessment, and how an external service provider is treated
// (Tables 4 and 6). Pure: the server loads the inventory and what was recorded for it.

import { isOneOf } from "./guards-core.ts";

export const CATEGORIES = ["CUI Asset", "Security Protection Asset", "Contractor Risk Managed Asset", "Specialized Asset", "Out-of-Scope Asset", "FCI Asset"] as const;
export type Category = (typeof CATEGORIES)[number];
export const isCategory = (v: unknown): v is Category => CATEGORIES.includes(v as Category);

/** The kinds of Specialized Asset the rule names (170.19(b)(2)(ii), Table 3). */
export const SPECIALIZED = ["Internet of Things (IoT)", "Industrial Internet of Things (IIoT)", "Operational Technology (OT)", "Government Furnished Equipment (GFE)", "Restricted Information System", "Test Equipment"] as const;

export type Level = 1 | 2 | 3;

type Rule = { inScope: boolean | null; organization: string[]; assessment: string };
const DOC = ["Document in the asset inventory.", "Document asset treatment in the SSP.", "Document in the network diagram of the CMMC Assessment Scope."] as const;

/** What a category means at a level: whether it is in the CMMC Assessment Scope, and what each side must do. */
export function rule(level: Level, c: Category): Rule {
  if (level === 1) {
    if (c === "FCI Asset" || c === "CUI Asset") return { inScope: true, organization: ["Self-assess against the applicable Level 1 requirements."], assessment: "Assessed against the Level 1 requirements (170.19(b)(1))." };
    if (c === "Specialized Asset") return { inScope: false, organization: [], assessment: "Not part of the Level 1 scope and not assessed against CMMC requirements (170.19(b)(2)(ii))." };
    if (c === "Out-of-Scope Asset") return { inScope: false, organization: [], assessment: "Outside the Level 1 scope; no documentation is required (170.19(b)(2)(i))." };
    return { inScope: null, organization: ["Level 1 does not define this category: the asset is in scope if it processes, stores, or transmits FCI (170.19(b)(1))."], assessment: "Decide by whether it handles FCI." };
  }
  const three = level === 3;
  switch (c) {
    case "CUI Asset": return { inScope: true, organization: [...DOC, `Prepare to be assessed against CMMC Level 2${three ? " and Level 3" : ""} security requirements.`],
      assessment: three ? "Limited check against Level 2, and assessed against all Level 3 requirements (Table 5)." : "Assessed against all Level 2 security requirements (Table 3)." };
    case "Security Protection Asset": return { inScope: true, organization: [...DOC, `Prepare to be assessed against CMMC Level 2${three ? " and Level 3" : ""} security requirements.`],
      assessment: three ? "Limited check against Level 2, and assessed against the Level 3 requirements relevant to the capabilities provided (Table 5)." : "Assessed against the Level 2 requirements relevant to the capabilities provided (Table 3)." };
    case "Contractor Risk Managed Asset": return three
      ? { inScope: true, organization: [...DOC, "At Level 3 these assets are CUI Assets (Table 5): prepare to be assessed against Level 2 and Level 3 requirements."], assessment: "Treated as a CUI Asset: limited check against Level 2, and assessed against all Level 3 requirements (Table 5)." }
      : { inScope: true, organization: [...DOC, "Prepare to be assessed against CMMC Level 2 security requirements."], assessment: "The assessor reviews the SSP. If it is sufficiently documented, the asset is not assessed against other requirements; questions can prompt a limited check (Table 3)." };
    case "Specialized Asset": return three
      ? { inScope: true, organization: [...DOC, "Prepare to be assessed against CMMC Level 2 and Level 3 security requirements."], assessment: "Limited check against Level 2, and assessed against all Level 3 requirements; intermediary devices may provide the capability (Table 5)." }
      : { inScope: true, organization: [DOC[0], DOC[1], "Show the asset is managed using risk-based security policies, procedures, and practices.", DOC[2]], assessment: "The assessor reviews the SSP; the asset is not assessed against other CMMC requirements (Table 3)." };
    case "Out-of-Scope Asset": return { inScope: false, organization: ["Prepare to justify why the asset cannot process, store, or transmit CUI."], assessment: "None (Tables 3 and 5)." };
    default: return { inScope: null, organization: [`Level ${level} has no FCI-only category: decide whether the asset handles CUI, protects in-scope assets, or is out of scope.`], assessment: "Needs a Level " + level + " category." };
  }
}

export type ScopeAsset = { id: number; name: string; kind: string; category: string; specialized: string; note: string; diagram: number };
export type Gap = { id: number; name: string; gap: string };

/** What would stall an assessment at this level: assets without a category, or missing what their category requires. */
export function gaps(level: Level, assets: ScopeAsset[]): Gap[] {
  const out: Gap[] = [];
  for (const a of assets) {
    const g = (gap: string) => out.push({ id: a.id, name: a.name, gap });
    if (!isCategory(a.category)) { g("No CMMC asset category."); continue; }
    const r = rule(level, a.category);
    if (r.inScope === null) { g(r.organization[0] ?? ""); continue; }
    if (level === 1) continue; // Level 1 sets no documentation requirements by category (170.19(b))
    if (r.inScope && !a.diagram) g("Not marked as shown in the network diagram of the CMMC Assessment Scope.");
    if (a.category === "Specialized Asset" && !a.specialized) g("Say which kind of Specialized Asset it is (IoT, IIoT, OT, GFE, restricted information system or test equipment).");
    if (!a.note.trim()) {
      if (a.category === "Out-of-Scope Asset") g("No justification for why it cannot process, store, or transmit CUI.");
      else if (a.category === "Contractor Risk Managed Asset" && level === 2) g("Its treatment in the SSP is not described; the assessor relies on that documentation to leave it unassessed.");
      else if (a.category === "Specialized Asset") g("Its treatment in the SSP is not described.");
    }
  }
  return out;
}

export function summary(level: Level, assets: ScopeAsset[]) {
  const by = new Map<string, number>();
  for (const a of assets) by.set(isCategory(a.category) ? a.category : "", (by.get(isCategory(a.category) ? a.category : "") ?? 0) + 1);
  const inScope = assets.filter((a) => isCategory(a.category) && rule(level, a.category).inScope).length;
  return { total: assets.length, uncategorized: by.get("") ?? 0, inScope, by: CATEGORIES.map((c) => ({ category: c, count: by.get(c) ?? 0 })) };
}

/** One line for exports: "12 CUI Assets, 2 Security Protection Assets, ...". */
export const summaryLine = (s: ReturnType<typeof summary>) =>
  [...s.by.filter((x) => x.count).map((x) => `${x.count} ${x.category}${x.count === 1 ? "" : "s"}`), ...(s.uncategorized ? [`${s.uncategorized} not categorized`] : [])].join(", ") || "No assets recorded";

/* ---------------- external service providers (Tables 4 and 6) ---------------- */

export const ESP_DATA = ["CUI", "Security Protection Data only", "Neither"] as const;
export const FEDRAMP = ["FedRAMP Moderate or higher", "FedRAMP Moderate equivalent", "Neither", "Unknown"] as const;
export type Esp = { csp: boolean; data: string; fedramp: string; crm: boolean };

/** How a service provider counts toward the scope, and what is missing (32 CFR 170.19(c)(2), (d)(2); 170.16(c)(2)-(3)). */
export function espTreatment(e: Esp): { esp: boolean | null; treatment: string; problems: string[] } {
  if (!isOneOf(ESP_DATA, e.data)) return { esp: null, treatment: "Say whether it processes, stores, or transmits CUI or security protection data.", problems: ["Data it handles not recorded."] };
  if (e.data === "Neither") return { esp: false, treatment: "Not an External Service Provider under CMMC: it does not process CUI or security protection data.", problems: [] };
  const problems: string[] = [];
  let treatment: string;
  if (e.data === "CUI") {
    if (e.csp) {
      treatment = "The CSP must meet the FedRAMP requirements in 48 CFR 252.204-7012: FedRAMP Authorized at Moderate or higher, or meeting equivalent requirements (170.16(c)(2)).";
      if (e.fedramp !== "FedRAMP Moderate or higher" && e.fedramp !== "FedRAMP Moderate equivalent") problems.push("No FedRAMP Moderate (or higher) authorization or equivalency recorded.");
    } else treatment = "Its services are in your assessment scope and are assessed as part of your assessment.";
  } else treatment = `Its services are in your assessment scope and are assessed as Security Protection Assets${e.csp ? " (a CSP handling security protection data only)" : ""}.`;
  if (!e.crm) problems.push("Its use, relationship and services must be documented in your SSP and described in its service description and customer responsibility matrix (170.19(c)(2)(ii)); none is recorded.");
  return { esp: true, treatment, problems };
}
