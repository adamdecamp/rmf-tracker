// Optional modules: the parts of RAMP an organization can turn off when it doesn't use them, so its people see only what
// applies. The core (systems, the RMF steps, controls, POA&M, risks, reviews, approvals, artifacts, reports, continuous
// monitoring, the portfolio, metrics, users and the audit log) is always on. Turning a module off hides it everywhere and
// stops its reminders; its data is kept, so turning it back on brings everything back. Everything ships in one build, since
// RAMP must run air-gapped: "installing" a module means enabling it. Pure.

export type ModuleId =
  | "fedramp" | "govramp" | "txramp" | "icd503" | "jsig" | "dhs" | "cms"
  | "frameworks" | "profiles" | "zerotrust" | "audit" | "emass" | "stigs" | "scans" | "ppsm" | "crypto"
  | "pki" | "facilities" | "personnel" | "training" | "privacy" | "supply" | "packages" | "incidents" | "contingency"
  | "inventory" | "directives" | "integrations" | "pentest" | "threats";

export type Module = {
  id: ModuleId; name: string; group: string; summary: string;
  /** Organization-wide pages (sidebar links), by path. */
  nav?: string[];
  /** A system's tabs, by path after /systems/{id}. */
  tabs?: string[];
  /** Accreditation programs this module provides. */
  programs?: string[];
  /** Approval workflow kinds this module provides. */
  workflows?: string[];
  /** Reminder kinds that come only from this module. */
  reminders?: string[];
};

export const MODULES: Module[] = [
  { id: "fedramp", group: "Accreditation programs", name: "FedRAMP 2026", summary: "The FedRAMP 2026 rules, responses, packages, reports (CPO, SDR, SCN, IEC, OCR), vulnerability records, Marketplace checks and the FedRAMP Certification workflow.",
    tabs: ["/fedramp"], programs: ["fedramp"], workflows: ["fedramp_apply"], reminders: ["FedRAMP"] },
  { id: "govramp", group: "Accreditation programs", name: "GovRAMP", summary: "The GovRAMP verification workflow (Core, Ready, Authorized) for state and local government.", programs: ["govramp"], workflows: ["govramp_submit"] },
  { id: "txramp", group: "Accreditation programs", name: "TX-RAMP", summary: "The TX-RAMP certification workflow for cloud services contracted by Texas state agencies.", programs: ["txramp"], workflows: ["txramp_submit"] },
  { id: "icd503", group: "Accreditation programs", name: "ICD 503 (Intelligence Community)", summary: "The ICD 503 authorization workflow for systems in the IC Information Environment.", programs: ["icd503"] },
  { id: "jsig", group: "Accreditation programs", name: "JSIG (DoD Special Access Programs)", summary: "The JSIG authorization workflow for SAP information systems, with DoDM 5205.07 Volume 1.", programs: ["jsig"], workflows: ["jsig_package"] },
  { id: "dhs", group: "Frameworks", name: "DHS 4300A", summary: "DHS's Low, Moderate and High baselines of SP 800-53 Rev. 5 controls (4300A Attachment CC), with DHS's parameter values and core controls on each control. The 4300A policy directive itself is a framework profile." },
  { id: "cms", group: "Frameworks", name: "CMS ARS", summary: "CMS's Acceptable Risk Safeguards: Low, Moderate and High baselines of SP 800-53 Rev. 5 controls and the High Value Asset overlay, with CMS's statements, values and review and assessment frequencies on each control." },
  { id: "frameworks", group: "Frameworks", name: "SP 800-171 and CMMC", summary: "SP 800-171 Rev 2 and Rev 3 and CMMC assessments, system security plans, scoping, contracts and their flow-down.",
    nav: ["/compliance", "/frameworks"], tabs: ["/frameworks"], reminders: ["CMMC"] },
  { id: "profiles", group: "Frameworks", name: "Framework profiles and libraries", summary: "Other frameworks loaded as profiles, the organization's control library and evidence library, and assessments against them.",
    nav: ["/frameworks/profiles", "/control-library", "/evidence-library"], reminders: ["Evidence"] },
  { id: "zerotrust", group: "Frameworks", name: "Zero Trust", summary: "The DoD Zero Trust overlays: activity roll-ups per system and the reference.", nav: ["/zero-trust"], tabs: ["/zero-trust"] },
  { id: "audit", group: "Integrations", name: "A.U.D.I.T.", summary: "A.U.D.I.T. organization status snapshots: each user's access and training evidence, mapped to the system's controls.", tabs: ["/audit-status"] },
  { id: "emass", group: "Integrations", name: "eMASS", summary: "Sending POA&M items, milestones and test results to eMASS through its API, and the import workbooks.", tabs: ["/emass"] },
  { id: "integrations", group: "Integrations", name: "Security tool integrations", summary: "Connectors and imports from security tools: assets, findings and identities.", nav: ["/integrations"], reminders: ["Security tools"] },
  { id: "stigs", group: "Security operations", name: "STIG checklists", summary: "DISA STIG checklists (CKL, CKLB) mapped to controls through CCIs.", nav: ["/stigs"], tabs: ["/stigs"], reminders: ["STIG"] },
  { id: "scans", group: "Security operations", name: "Vulnerability scans", summary: "Scan imports with CISA KEV and IAVM due dates.", nav: ["/scans"], tabs: ["/scans"], reminders: ["Vulnerability scan"] },
  { id: "ppsm", group: "Security operations", name: "PPSM", summary: "Ports, protocols and services registry with CAL results.", nav: ["/ppsm"], tabs: ["/ppsm"], reminders: ["PPSM"] },
  { id: "incidents", group: "Security operations", name: "Incident handling", summary: "Incident records and reporting (IR-4 to IR-8), and incident response tests and exercises (IR-3).", nav: ["/incidents"], tabs: ["/incidents"], reminders: ["Incident"] },
  { id: "pentest", group: "Security operations", name: "Penetration testing", summary: "Penetration tests and red team exercises (CA-8): scope, rules of engagement, independence, findings and their POA&M items, and when the next test is due.", nav: ["/pentest"], tabs: ["/pentest"], reminders: ["Penetration test"] },
  { id: "threats", group: "Security operations", name: "Threat modeling", summary: "MITRE ATT&CK with the Center for Threat-Informed Defense's SP 800-53 mappings: which adversary techniques each system's controls answer, and which they leave open.",
    nav: ["/threats"], tabs: ["/threats"] },
  { id: "contingency", group: "Security operations", name: "Contingency planning", summary: "Contingency plans, tests and the printable summary (CP family).", nav: ["/contingency"], tabs: ["/contingency"], reminders: ["Contingency plan"] },
  { id: "directives", group: "Security operations", name: "Security directives", summary: "TASKORDs, CISA directives and other orders, with each system's response.", nav: ["/directives"], reminders: ["Directive"] },
  { id: "crypto", group: "Assets", name: "Cryptographic inventory", summary: "Each cryptographic use with algorithms, modules, validation and quantum exposure.", nav: ["/crypto"], tabs: ["/crypto"], reminders: ["Cryptography"] },
  { id: "pki", group: "Assets", name: "PKI certificates", summary: "Certificates with expiry, key strength and issuer checks, across systems.", nav: ["/certificates"] },
  { id: "inventory", group: "Assets", name: "Inventory and maintenance", summary: "Hardware and software inventory, maintenance log and personnel, media sanitization, IA products.", nav: ["/inventory"], tabs: ["/inventory"], reminders: ["IA product"] },
  { id: "packages", group: "Assets", name: "Software packages", summary: "Software packages across systems, with their versions and findings.", nav: ["/packages"] },
  { id: "supply", group: "Assets", name: "Supply chain", summary: "Suppliers, attestations and supply chain risk (SR family).", nav: ["/supply-chain"], tabs: ["/supply-chain"], reminders: ["Supplier"] },
  { id: "facilities", group: "Physical and personnel", name: "Facilities", summary: "The facilities classified systems run in, with their approvals.", nav: ["/facilities"], reminders: ["Facility"] },
  { id: "personnel", group: "Physical and personnel", name: "Personnel security", summary: "Eligibility, investigations and SF 312 per account, checked against the systems people hold roles on.", nav: ["/admin/personnel"], reminders: ["Personnel"] },
  { id: "training", group: "Physical and personnel", name: "Training and qualifications", summary: "Required security and privacy courses and DoD 8140 qualifications, each person's completions, and who is due (AT-2, AT-3, AT-4).", nav: ["/admin/training"], reminders: ["Training"] },
  { id: "privacy", group: "Physical and personnel", name: "Privacy (PTA and PIA)", summary: "Privacy threshold analyses and privacy impact assessments.", nav: ["/privacy"], tabs: ["/privacy"], reminders: ["Privacy"] },
];

export const moduleById = (id: string) => MODULES.find((m) => m.id === id) ?? null;
export const MODULE_IDS = MODULES.map((m) => m.id);

/** The enabled set from the stored list of turned-off modules (unknown ids ignored; anything not listed is on). */
export function enabledFrom(off: unknown): Set<ModuleId> {
  const o = new Set(Array.isArray(off) ? off.filter((x): x is string => typeof x === "string") : []);
  return new Set(MODULE_IDS.filter((id) => !o.has(id)));
}

/** Whether an organization-wide path (or a system tab path) belongs to a turned-off module. The longest match wins. */
export function pathOff(path: string, on: Set<ModuleId>, where: "nav" | "tabs"): boolean {
  let best: { len: number; id: ModuleId } | null = null;
  for (const m of MODULES) for (const p of m[where] ?? []) if ((path === p || path.startsWith(`${p}/`)) && (!best || p.length > best.len)) best = { len: p.length, id: m.id };
  return !!best && !on.has(best.id);
}

/** The module that owns an accreditation program, a workflow kind or a reminder kind (null when the core owns it). */
export const moduleOfProgram = (program: string) => MODULES.find((m) => m.programs?.includes(program))?.id ?? null;
export const moduleOfWorkflow = (kind: string) => MODULES.find((m) => m.workflows?.includes(kind))?.id ?? null;
export const moduleOfReminder = (kind: string) => MODULES.find((m) => m.reminders?.includes(kind))?.id ?? null;

/** Which module a system's CSV export belongs to (core exports aren't listed). */
export const CSV_MODULE: Record<string, ModuleId> = {
  "stigs.csv": "stigs", "scans.csv": "scans", "ppsm.csv": "ppsm", "crypto.csv": "crypto", "certificates.csv": "pki", "facilities.csv": "facilities", "directives.csv": "directives",
  "ia-products.csv": "inventory", "sanitization.csv": "inventory", "maintenance.csv": "inventory", "maintenance-personnel.csv": "inventory", "hardware.csv": "inventory", "software.csv": "inventory",
  "zt.csv": "zerotrust", "fedramp-rules.csv": "fedramp",
};
/** Which module a system's printable report belongs to, by its path after /reports/ (core reports aren't listed). */
export const REPORT_MODULE: Record<string, ModuleId> = { cpo: "fedramp", ocr: "fedramp", iec: "fedramp", scn: "fedramp", sdr: "fedramp", cp: "contingency", pia: "privacy" };

/** Whether a link to a system report, export, framework page or eMASS belongs to a turned-off module. */
export function linkOff(href: string, on: Set<ModuleId>): boolean {
  const own = (id: ModuleId | undefined) => !!id && !on.has(id);
  const csv = /\/export\/([\w.-]+\.csv)/.exec(href);
  if (csv) return own(CSV_MODULE[csv[1] ?? ""]);
  const rep = /\/reports\/([a-z]+)(?:[/?#]|$)/.exec(href);
  if (rep) return own(REPORT_MODULE[rep[1] ?? ""]);
  if (/\/systems\/\d+\/frameworks(?:[/?#]|$)/.test(href)) return own("frameworks");
  if (/\/emass(?:[/?#]|$)/.test(href)) return own("emass");
  return false;
}

/** Which module a search source belongs to, by its key (core sources aren't listed). */
export const SEARCH_MODULE: Record<string, ModuleId> = {
  incidents: "incidents", vulns: "scans", stigs: "stigs", crypto: "crypto", certificates: "pki", facilities: "facilities", packages: "packages",
  fw_assessments: "frameworks", fw_results: "frameworks", fw_ssp: "frameworks", fw_ssp_odp: "frameworks", fw_catalog: "frameworks",
  sanitization: "inventory", maintenance: "inventory", maint_people: "inventory", ia_products: "inventory", directives: "directives", directive_responses: "directives",
};
export const searchOn = (key: string, on: Set<ModuleId>) => !SEARCH_MODULE[key] || on.has(SEARCH_MODULE[key]);
