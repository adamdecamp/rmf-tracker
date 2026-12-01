// FedRAMP Security Decision Record (SDR-CSO-FRR, SDR-CSO-MTD, SDR-CSX-KSI, SDR-CSF-CTF) as JSON, following FedRAMP's
// draft schema fedramp-security-decision-record-schema-2026-06-24.json ($schemaVersion 1.1.1, FedRAMP/schemas). Pure.
//
// Mapping, and where RAMP's data and the schema differ:
// - fedRampRequirements: each applicable rule with a recorded response. Followed is Implemented, Not followed is Not
//   Implemented. The explanation is frrImplementation; who verified it (or accepted the reason) goes in frrValidation;
//   frrAssessment (independent assessment) stays empty: that happens outside RAMP.
// - keySecurityIndicators (20x): the same from KSI responses; the cycle is a second implementation statement. ksiTests and
//   ksiEvidence come from the tests and evidence recorded with each response (empty lists when none are).
// - securityControls (Rev5): SDR-CSF-CTF lists five statuses, the schema's enum three. Implemented, Partially Implemented and
//   Not Implemented map directly; Planned, Alternative Implementation and Not Applicable leave the optional status out and
//   say the status at the start of the description instead.
// - portsAndProtocols: the PPSM registry's entries not removed. The registry has no encryption field, so it is left out.

export type SdrRule = { id: string; stance: string; explanation: string; verified_by: string; verified_on: string | null };
export const EVIDENCE_TYPES = ["Log", "Report", "Screenshot", "Configuration", "Policy", "Procedure", "Audit Record"] as const;
export type SdrEvidence = { type: string; description: string; location?: string; text?: string; lastUpdated?: string };
export type SdrKsi = SdrRule & { cycle: string; tests?: string[]; evidence?: SdrEvidence[] };
export type SdrControl = { label: string; impl_status: string; impl_statement: string; params: Record<string, string>; provider: string | null; inherited: boolean };
export type SdrPort = { service: string; port_low: number; port_high: number; protocol: string; purpose: string; direction: string };
export type SdrInput = {
  cpoUri: string; version: string; lastUpdated: string; updateSource: string; type: "Rev5" | "20x";
  rules: SdrRule[]; ksis: SdrKsi[]; controls: SdrControl[]; ports: SdrPort[];
};

const SCHEMA_STATUS = ["Implemented", "Partially Implemented", "Not Implemented"];
const verified = (r: SdrRule) => (r.verified_by.trim() ? [`Verified, or the reason for not implementing accepted, by ${r.verified_by.trim()}${r.verified_on ? ` on ${r.verified_on}` : ""}.`] : []);

/** The record as the schema shapes it. Responses without a stance are left out (the caller reports what is missing). */
export function buildSdr(x: SdrInput) {
  const rules = x.rules.filter((r) => r.stance);
  const ksis = x.ksis.filter((r) => r.stance);
  return {
    certificationPackageOverviewUri: x.cpoUri,
    metadata: { version: x.version, lastUpdated: x.lastUpdated, updateSource: x.updateSource },
    ...(x.ports.length ? { portsAndProtocols: x.ports.map((p) => ({
      serviceName: p.service || `${p.protocol} ${p.port_low}`, portNumber: p.port_high && p.port_high !== p.port_low ? `${p.port_low}-${p.port_high}` : String(p.port_low),
      transportProtocol: p.protocol, ...(p.purpose || p.direction ? { purpose: [p.purpose, p.direction ? `(${p.direction})` : ""].filter(Boolean).join(" ") } : {}),
    })) } : {}),
    ...(x.type === "Rev5" && x.controls.length ? { securityControls: x.controls.map((c) => {
      const inSchema = SCHEMA_STATUS.includes(c.impl_status);
      const desc = [inSchema ? "" : `Implementation status: ${c.impl_status}.`, c.inherited && c.provider ? `Inherited from ${c.provider}.` : "", c.impl_statement.trim()].filter(Boolean).join(" ");
      const pv = Object.entries(c.params).filter(([, v]) => v.trim()).map(([parameterId, parameterValue]) => ({ parameterId, parameterValue: parameterValue.trim() }));
      return { controlId: c.label, ...(pv.length ? { parameterValues: pv } : {}), ...(inSchema ? { controlImplementationStatus: c.impl_status } : {}), ...(desc ? { controlImplementationDescription: desc } : {}) };
    }) } : {}),
    fedRampRequirements: rules.map((r) => ({
      frrID: r.id, frrImplementationStatus: r.stance === "Followed" ? "Implemented" : "Not Implemented",
      frrImplementation: [r.explanation.trim()], frrValidation: verified(r), frrAssessment: [] as string[],
    })),
    ...(x.type === "20x" ? { keySecurityIndicators: ksis.map((k) => ({
      ksiId: k.id, ksiImplementationStatus: k.stance === "Demonstrated" ? "Implemented" : "Not Implemented",
      ksiImplementation: [k.explanation.trim(), ...(k.cycle.trim() ? [`Cycle: ${k.cycle.trim()}`] : [])], ksiValidation: verified(k),
      ksiAssessment: [] as string[], ksiTests: (k.tests ?? []).map((x) => x.trim()).filter(Boolean),
      ksiEvidence: (k.evidence ?? []).map((e) => ({ evidenceType: e.type, evidenceDescription: e.description.trim(), ...(e.location ? { evidenceLocation: e.location } : {}), ...(e.text ? { evidenceText: e.text } : {}), ...(e.lastUpdated ? { lastUpdated: e.lastUpdated.slice(0, 10) } : {}) })),
    })) } : {}),
  };
}

/** What a complete record still lacks: the package overview URI, and applicable rules (and 20x KSIs) with no response. */
export function sdrGaps(x: { cpoUri: string; ruleIds: string[]; ksiIds: string[]; answered: Set<string> }) {
  const uri = /^https:\/\/[^\s]+$/i.test(x.cpoUri.trim());
  return { uri, rules: x.ruleIds.filter((id) => !x.answered.has(`FRR:${id}`)), ksis: x.ksiIds.filter((id) => !x.answered.has(`KSI:${id}`)) };
}
