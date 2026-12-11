// The coverage matrix (docs/COVERAGE.md), generated from the code so it cannot drift: products from the integration
// catalog, framework profiles from the profile library's known list, and the bundled frameworks and exchange formats
// listed here. A test fails if the committed document differs from what this renders. Pure.

import { CATALOG, CATEGORIES, bestStatus, STATUS_LABEL, type PathStatus } from "./integ-catalog-core.ts";
import { KNOWN_FAMILIES } from "./profiles-core.ts";

/** The six categories the coverage matrix reports, as the spec names them. */
export const COVERAGE = ["Implemented and verified", "Implemented, awaiting credentials or representative data", "Supported through file import",
  "Awaiting licensed or official framework content", "Requiring manual assessment", "Planned or unsupported"] as const;
export type Coverage = (typeof COVERAGE)[number];

const fromPath: Record<PathStatus, Coverage> = { verified: COVERAGE[0], awaiting: COVERAGE[1], file: COVERAGE[2], planned: COVERAGE[5] };

/** Frameworks and programs built into the app, with what is actually there. */
export const BUILT_IN: { name: string; role: string; coverage: Coverage; note: string }[] = [
  { name: "NIST SP 800-53 Rev. 5 and Rev. 4 (with SP 800-53B and Rev. 4 baselines)", role: "Control catalog", coverage: COVERAGE[0], note: "Bundled OSCAL catalogs; each system chooses its revision." },
  { name: "CNSSI 1253 baselines and overlays (privacy, classified, DoD Zero Trust)", role: "Baselines and overlays", coverage: COVERAGE[0], note: "Selectable per system. CNSSI 1253 baselines come from its Appendix D (2022) and can be applied per objective, from the system's C, I and A." },
  { name: "NIST RMF (SP 800-37 Rev. 2)", role: "Process", coverage: COVERAGE[0], note: "The seven steps and their tasks drive each system." },
  { name: "NIST SP 800-171 Rev. 2 and Rev. 3 (with SP 800-171A)", role: "Requirements for CUI", coverage: COVERAGE[0], note: "Bundled with assessment objectives, scoring and SSP." },
  { name: "CMMC Levels 1 to 3 (32 CFR part 170)", role: "Certification program", coverage: COVERAGE[0], note: "Assessment, scoring, affirmations and scoping; the certification itself is issued by a C3PAO or DIBCAC and only recorded." },
  { name: "DISA STIGs", role: "Configuration benchmarks", coverage: COVERAGE[0], note: "Checklists (CKL, CKLB) and SCAP/XCCDF results are imported, not bundled." },
  { name: "FedRAMP", role: "Authorization program", coverage: COVERAGE[0], note: "Rev. 5 Low, Tailored LI-SaaS, Moderate and High baselines are bundled from FedRAMP's legacy Security Controls Baseline workbook with each control's FedRAMP values, ConMon periodicity and additional requirements, and labeled legacy; FedRAMP is replacing it with the Consolidated Rules for 2026, which are bundled from FedRAMP's rules repository (release 2026.11.02.01): the rules, Key Security Indicators and control guidance that apply to a system's recorded certification type, path and class. The impact level is recorded and a customer responsibility matrix can be imported." },
  { name: "eMASS", role: "Government authorization system", coverage: COVERAGE[0], note: "Exports and the eMASS REST API; see the integration catalog." },
];

/** Formal outcomes the app records but never computes. */
export const MANUAL: { name: string; note: string }[] = [
  { name: "Authorizations to operate (ATO, IATT, DATO)", note: "Rendered by the authorizing official in the app's workflow; the app never grants one from scores." },
  { name: "SOC 2 Type 1 and Type 2 reports", note: "Issued by a CPA firm; the report reference and dates are recorded on a profile assessment." },
  { name: "ISO/IEC certification", note: "Issued by an accredited certification body; recorded, not computed." },
  { name: "CMMC certification and FedRAMP authorization", note: "Issued by the C3PAO or DIBCAC, and by the FedRAMP authorizing body; recorded only." },
  { name: "Requirements with no tool evidence (policies, training, physical security, supplier assessments)", note: "Assessed by people with evidence held on library controls." },
];

/** Exchange formats, kept apart from frameworks. */
export const FORMATS: { name: string; coverage: Coverage; note: string }[] = [
  { name: "Nessus (.nessus v2)", coverage: COVERAGE[0], note: "Scans and the integration layer." },
  { name: "STIG checklists (CKL, CKLB)", coverage: COVERAGE[0], note: "" },
  { name: "SCAP / XCCDF results", coverage: COVERAGE[0], note: "SCC and Evaluate-STIG output." },
  { name: "SARIF 2.1.0", coverage: COVERAGE[0], note: "Application analysis results." },
  { name: "CycloneDX and SPDX 2.x", coverage: COVERAGE[0], note: "SBOMs on a system's Supply chain tab, checked against the NTIA minimum elements." },
  { name: "OSCAL (catalogs, SSP, POA&M, assessment results)", coverage: COVERAGE[0], note: "Exports; SSP, POA&M, assessment results and catalog import." },
  { name: "STIX 2.1 bundles", coverage: COVERAGE[2], note: "Imported from file for threat-intelligence context; verified with a sanitized hand-written bundle, not a vendor feed." },
  { name: "TAXII 2.1", coverage: COVERAGE[1], note: "Read-only client for collections (list collections, get objects with added_after and next paging), in connected mode. Verified against a local test server written from the specification, not a vendor's server." },
  { name: "CEF and LEEF event logs", coverage: COVERAGE[2], note: "Imported from exported log files as alerts, one source per vendor and product; verified with sanitized hand-written lines, not a vendor's own logs." },
  { name: "Live syslog input (CEF and LEEF)", coverage: COVERAGE[1], note: "UDP and TCP receiver, off by default, spooling CEF and LEEF lines for a connector to import. No TLS: receive through a TLS relay on a network. Verified with test lines sent locally. (The app also sends its own audit log as syslog and CEF.)" },
];

export function renderCoverage(): string {
  const out: string[] = [];
  out.push("# Coverage matrix", "", "Generated from the code by `pnpm docs:coverage`; a test fails if this file falls out of date. It distinguishes what is implemented and verified from what is implemented but awaiting credentials or representative data, supported through file import, awaiting licensed or official framework content, requiring manual assessment, and planned or unsupported. Nothing here presents sample data, placeholder connectors or unloaded profiles as live.", "");
  const count = (c: Coverage) => CATALOG.filter((p) => fromPath[bestStatus(p)] === c).length;
  out.push("## Products", "", `${CATALOG.length} products: ${COVERAGE.filter((c) => count(c)).map((c) => `${count(c)} ${c.toLowerCase()}`).join(", ")}. Per-path detail and setup are in [INTEGRATIONS.md](INTEGRATIONS.md).`, "");
  for (const cat of CATEGORIES) {
    out.push(`### ${cat}`, "", "| Product | Coverage |", "| --- | --- |");
    for (const p of CATALOG.filter((x) => x.category === cat)) out.push(`| ${p.name} | ${fromPath[bestStatus(p)]} |`);
    out.push("");
  }
  out.push("## Frameworks and programs built in", "", "| Framework | Role | Coverage | Note |", "| --- | --- | --- | --- |");
  for (const f of BUILT_IN) out.push(`| ${f.name} | ${f.role} | ${f.coverage} | ${f.note} |`);
  out.push("", "## Framework profiles", "", "Loaded as profiles from licensed or official content. " + KNOWN_FAMILIES.filter((k) => k.bundled).length + " are bundled because their licenses allow it, from the publishers' official files (data/profiles, each checked against its recorded hash); an administrator loads them with one click. The rest stay awaiting content until an edition is imported in the app (the in-app Framework profiles page shows what is loaded on that installation).", "", "| Profile | Kind | Priority | Coverage | License |", "| --- | --- | --- | --- | --- |");
  for (const k of KNOWN_FAMILIES) out.push(`| ${k.title}${k.revision ? ` (${k.revision})` : ""} | ${k.kind} | ${k.priority} | ${k.bundled ? `${COVERAGE[0]} (edition ${k.bundled} bundled)` : COVERAGE[3]} | ${k.license}${k.verify ? ` Verify: ${k.verify}` : ""} |`);
  out.push("", "## Requiring manual assessment", "", "| Outcome | Note |", "| --- | --- |");
  for (const m of MANUAL) out.push(`| ${m.name} | ${m.note} |`);
  out.push("", "## Exchange formats", "", "Formats carry data; they are not frameworks.", "", "| Format | Coverage | Note |", "| --- | --- | --- |");
  for (const f of FORMATS) out.push(`| ${f.name} | ${f.coverage} | ${f.note} |`);
  out.push("", `Product path labels in the catalog: ${Object.values(STATUS_LABEL).join(", ")}.`, "");
  return out.join("\n");
}
