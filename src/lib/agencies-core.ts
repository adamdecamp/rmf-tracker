// The agency a system supports, asked when a system is registered and kept on the Prepare step. The choices are the
// government issuers of framework profiles (ISSUING_ORGS), so the frameworks an agency issues can be suggested from the
// same codes. Pure.
import { ISSUING_ORGS, KNOWN_FAMILIES, type IssuingOrg } from "./profiles-core.ts";

/** The answer for a system that supports no particular agency (a commercial, state or internal system). */
export const AGENCY_NA = "N/A";

/** Issuers that are not U.S. federal agencies: standards bodies, industry groups, a state, the EU and Congress. */
const NOT_AGENCIES = new Set<IssuingOrg>(["AICPA", "California", "CIS", "CSA", "EU", "HITRUST", "ISA/IEC", "ISACA", "ISO", "ISO/IEC", "NERC", "OWASP", "PCI SSC", "PeopleCert", "U.S. Congress"]);

/** Full names, so a code such as DAF or ED reads plainly in the list. */
export const AGENCY_NAMES: Record<string, string> = {
  "Access Board": "U.S. Access Board", Army: "Department of the Army", CISA: "Cybersecurity and Infrastructure Security Agency", CMS: "Centers for Medicare & Medicaid Services",
  DAF: "Department of the Air Force", DCSA: "Defense Counterintelligence and Security Agency", DHS: "Department of Homeland Security", DISA: "Defense Information Systems Agency",
  DOC: "Department of Commerce", DoD: "Department of Defense", DOE: "Department of Energy", DOI: "Department of the Interior", DOJ: "Department of Justice",
  DOL: "Department of Labor", DON: "Department of the Navy", DOS: "Department of State", DOT: "Department of Transportation", ED: "Department of Education",
  EPA: "Environmental Protection Agency", FBI: "Federal Bureau of Investigation", FCC: "Federal Communications Commission", FDIC: "Federal Deposit Insurance Corporation",
  FTC: "Federal Trade Commission", GSA: "General Services Administration", HHS: "Department of Health and Human Services", HUD: "Department of Housing and Urban Development",
  IRS: "Internal Revenue Service", NARA: "National Archives and Records Administration", NASA: "National Aeronautics and Space Administration",
  NIST: "National Institute of Standards and Technology", NNSA: "National Nuclear Security Administration", NRC: "Nuclear Regulatory Commission", NSA: "National Security Agency",
  NSF: "National Science Foundation", OMB: "Office of Management and Budget", OPM: "Office of Personnel Management", SBA: "Small Business Administration",
  SEC: "Securities and Exchange Commission", SSA: "Social Security Administration", Treasury: "Department of the Treasury", USDA: "Department of Agriculture",
  USMC: "U.S. Marine Corps", USPS: "U.S. Postal Service", VA: "Department of Veterans Affairs", "White House": "Executive Office of the President",
};

/** The agencies a system can support, in the issuer list's order. */
export const AGENCIES = ISSUING_ORGS.filter((o) => !NOT_AGENCIES.has(o));

/** The department (or service) above a component, whose policies also bind the component's systems. */
const PARENT: Partial<Record<IssuingOrg, IssuingOrg>> = {
  Army: "DoD", DAF: "DoD", DON: "DoD", USMC: "DON", DISA: "DoD", DCSA: "DoD", NSA: "DoD",
  CISA: "DHS", CMS: "HHS", FBI: "DOJ", IRS: "Treasury", NNSA: "DOE", NIST: "DOC",
};

/** Choices for a select: N/A first, then each agency as "CODE (Full name)". */
export const agencyOptions = () => [{ v: AGENCY_NA, l: "N/A: supports no particular agency" }, ...AGENCIES.map((a) => ({ v: a, l: `${a} (${AGENCY_NAMES[a] ?? a})` }))];

/** A readable answer: "Not answered" for a system registered before the question was asked. */
export const agencyLabel = (v: string | null | undefined) => (!v ? "Not answered" : v === AGENCY_NA ? "N/A" : `${v} (${AGENCY_NAMES[v] ?? v})`);

/** Why an answer can't be saved, or null. Blank is refused: the question needs an agency or N/A. */
export function agencyProblem(v: string): string | null {
  if (!v) return "Choose the agency the system supports, or N/A.";
  if (v !== AGENCY_NA && !(AGENCIES as readonly string[]).includes(v)) return "Choose the agency from the list, or N/A.";
  return null;
}

/** The agency and the departments above it, nearest first (USMC, DON, DoD). Empty for N/A or no answer. */
export function agencyChain(v: string | null | undefined): IssuingOrg[] {
  const out: IssuingOrg[] = [];
  let a = (AGENCIES as readonly string[]).includes(v ?? "") ? (v as IssuingOrg) : undefined;
  while (a && !out.includes(a)) { out.push(a); a = PARENT[a]; }
  return out;
}

/**
 * Framework profiles the app knows that the agency, or a department above it, issues: suggestions to decide on, not a
 * decision that they apply.
 */
export function agencyFrameworks(v: string | null | undefined) {
  const chain = agencyChain(v);
  return chain.flatMap((issuer) => KNOWN_FAMILIES.filter((k) => k.issuer === issuer).map((k) => ({ family: k.family, title: k.title, issuer })));
}
