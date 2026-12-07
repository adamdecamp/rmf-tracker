// Privacy Threshold Analysis (PTA) and Privacy Impact Assessment (PIA).
// Pure logic: determination, obligations checklist and control results. No database access.
// Sources: E-Government Act of 2002 §208, Privacy Act of 1974 (5 U.S.C. 552a), OMB A-130 and M-03-22,
// DoDI 5400.16 (DoD PIA guidance), DoDI 1000.30 (SSN use reduction), Paperwork Reduction Act, SP 800-122.

export const YN = ["", "Yes", "No"] as const;
export const STATUSES = ["Draft", "Submitted", "Approved"] as const;
export const IMPACTS = ["", "Low", "Moderate", "High"] as const;
export const PAS = ["", "Yes", "No", "Not required"] as const;
/** DoDI 5400.16: review a PIA at least every three years, or sooner when the system changes. */
export const PIA_REVIEW_YEARS = 3;
export const DUE_SOON_DAYS = 90;

export const SUBJECTS = ["Members of the public", "Federal civilian employees", "Military members", "Contractors", "Dependents / family members", "Retirees / veterans", "Foreign nationals"] as const;
export const PII_CATEGORIES = [
  "Name", "Work contact information", "Personal email", "Personal phone", "Home address", "Date of birth", "Place of birth",
  "Social Security number (SSN)", "DoD ID number (EDIPI)", "Other ID number", "Passport number", "Driver's license", "Citizenship",
  "Gender", "Race / ethnicity", "Religion", "Marital status", "Children / dependents", "Mother's maiden name", "Photo",
  "Biometrics", "Medical / health (PHI)", "Disability", "Financial / bank account", "Credit card", "Employment information", "Education",
  "Military records", "Security clearance", "Law enforcement / criminal history", "Location / geolocation", "Device identifiers / IP address",
] as const;
/** Categories that raise the confidentiality impact on their own (SP 800-122 §3.2: sensitivity of data fields). */
export const SENSITIVE = new Set<string>([
  "Social Security number (SSN)", "Passport number", "Driver's license", "Biometrics", "Medical / health (PHI)", "Disability",
  "Financial / bank account", "Credit card", "Law enforcement / criminal history", "Mother's maiden name", "Race / ethnicity", "Religion",
]);
export const RECORD_COUNTS = ["", "Fewer than 1,000", "1,000 – 9,999", "10,000 – 99,999", "100,000 – 999,999", "1,000,000 or more"] as const;
export const SOURCES = ["Directly from the individual", "Existing DoD information systems", "Other Federal agencies", "State and local agencies", "Commercial data sources", "Other"] as const;
export const METHODS = ["Paper form", "Web form", "Email", "Face-to-face", "Telephone", "System-to-system transfer", "Official form (DD, SF or component)"] as const;
export const SHARING = ["Within the DoD Component", "Other DoD Components", "Other Federal agencies", "State and local agencies", "Contractors", "Commercial or non-Federal entities", "Foreign governments"] as const;
export const SELF = "Directly from the individual";

export type YesNo = (typeof YN)[number];
export type Privacy = {
  status: (typeof STATUSES)[number];
  collects_pii: YesNo;
  subjects: string[]; categories: string[]; other_pii: string; record_count: string;
  ssn_justification: string;
  retrieved_by_id: YesNo; sorn_id: string; sorn_citation: string;
  public_collection: YesNo; omb_control: string; omb_expiration: string | null;
  phi: YesNo; retention: string; pas: (typeof PAS)[number];
  pii_impact: (typeof IMPACTS)[number]; impact_rationale: string;
  authority: string; purpose: string; uses: string;
  sources: string[]; methods: string[]; sharing: string[]; sharing_detail: string; contractor_clauses: YesNo;
  consent: string; safeguards: string; minimization: string; risks: string; published_url: string;
  approved_at: string | null; approver_name: string; next_review: string | null; review_note: string;
};
export const ARRAY_FIELDS = ["subjects", "categories", "sources", "methods", "sharing"] as const;
export const TEXT_FIELDS = ["collects_pii", "other_pii", "record_count", "ssn_justification", "retrieved_by_id", "sorn_id", "sorn_citation", "public_collection", "omb_control", "phi", "retention", "pas", "pii_impact", "impact_rationale",
  "authority", "purpose", "uses", "sharing_detail", "contractor_clauses", "consent", "safeguards", "minimization", "risks", "published_url"] as const;

export function blankPrivacy(): Privacy {
  return {
    status: "Draft", collects_pii: "", subjects: [], categories: [], other_pii: "", record_count: "", ssn_justification: "",
    retrieved_by_id: "", sorn_id: "", sorn_citation: "", public_collection: "", omb_control: "", omb_expiration: null, phi: "", retention: "", pas: "",
    pii_impact: "", impact_rationale: "", authority: "", purpose: "", uses: "", sources: [], methods: [], sharing: [], sharing_detail: "", contractor_clauses: "",
    consent: "", safeguards: "", minimization: "", risks: "", published_url: "", approved_at: null, approver_name: "", next_review: null, review_note: "",
  };
}

export const SSN = "Social Security number (SSN)";
export const PHI = "Medical / health (PHI)";

/** Add whole years to a YYYY-MM-DD date (Feb 29 rolls to Mar 1). */
export function addYears(date: string, years: number) {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Suggested PII confidentiality impact level from SP 800-122 factors the PTA captures (sensitivity, quantity). */
export function suggestImpact(p: Pick<Privacy, "collects_pii" | "categories" | "record_count" | "phi">): { level: "Low" | "Moderate" | "High"; why: string } | null {
  if (p.collects_pii !== "Yes" || !p.categories.length) return null;
  const sens = p.categories.filter((c) => SENSITIVE.has(c));
  if (p.phi === "Yes" && !sens.includes(PHI)) sens.push(PHI);
  const many = RECORD_COUNTS.indexOf(p.record_count as (typeof RECORD_COUNTS)[number]) >= 3; // 10,000 or more
  if (sens.length && many) return { level: "High", why: `Sensitive data fields (${sens.join(", ")}) on 10,000 or more individuals.` };
  if (sens.length) return { level: "Moderate", why: `Sensitive data fields: ${sens.join(", ")}.` };
  if (many) return { level: "Moderate", why: "Ten thousand or more individuals, without sensitive data fields." };
  return { level: "Low", why: "No sensitive data fields and fewer than 10,000 individuals." };
}

export type Determination = { required: boolean | null; headline: string; notes: string[] };

export function determination(p: Privacy): Determination {
  if (p.collects_pii === "") return { required: null, headline: "PTA not complete", notes: ["Answer whether the system collects, maintains, uses or disseminates PII."] };
  if (p.collects_pii === "No") return { required: false, headline: "No PIA required", notes: ["The PTA finds the system handles no PII. Keep the PTA on file and redo it if the system starts to handle PII."] };
  const notes = ["A PIA is required: the system collects, maintains, uses or disseminates PII (E-Government Act of 2002 §208; DoDI 5400.16)."];
  if (p.retrieved_by_id === "Yes") notes.push(`Records are retrieved by a personal identifier, so this is a Privacy Act system of records: a published SORN is required${p.sources.includes(SELF) ? ", and a Privacy Act Statement must be given when PII is collected from the individual" : ""}.`);
  if (p.public_collection === "Yes") notes.push("Collecting the same information from ten or more members of the public needs an OMB control number under the Paperwork Reduction Act.");
  if (p.categories.includes(SSN)) notes.push("SSN collection must be justified under an acceptable use in DoDI 1000.30, or removed.");
  if (p.phi === "Yes" || p.categories.includes(PHI)) notes.push("Protected health information: HIPAA applies, and the CNSSI 1253 Attachment 6 PHI overlay should be applied.");
  const lvl = p.pii_impact || suggestImpact(p)?.level;
  if (lvl) notes.push(`PII confidentiality impact level ${p.pii_impact ? "" : "(suggested) "}${lvl}: apply the matching CNSSI 1253 Attachment 6 privacy overlay and the SP 800-53B privacy baseline.`);
  return { required: true, headline: "PIA required", notes };
}

export type ObligationState = "Met" | "Open" | "Not applicable";
export type Obligation = { key: string; label: string; basis: string; control: string | null; state: ObligationState; detail: string };
export type PrivacyContext = { today: string; rev: string; privacyBaseline: boolean };

export function reviewState(p: Pick<Privacy, "status" | "next_review">, today: string): "Not approved" | "Overdue" | "Due soon" | "Current" {
  if (p.status !== "Approved") return "Not approved";
  if (!p.next_review) return "Current";
  const d = daysBetween(today, p.next_review);
  return d < 0 ? "Overdue" : d <= DUE_SOON_DAYS ? "Due soon" : "Current";
}

const has = (s: string) => s.trim().length > 0;

/** What the PTA answers oblige the system to have, and whether the record shows it. */
export function obligations(p: Privacy, ctx: PrivacyContext): Obligation[] {
  const out: Obligation[] = [];
  const o = (key: string, label: string, basis: string, control: string | null, state: ObligationState, detail = "") => out.push({ key, label, basis, control, state, detail });
  if (p.collects_pii === "") {
    o("pta", "Privacy threshold analysis", "DoDI 5400.16; OMB M-03-22", "ra-8", "Open", "Answer whether the system handles PII.");
    return out;
  }
  if (p.collects_pii === "No") {
    o("pta", "Privacy threshold analysis", "DoDI 5400.16; OMB M-03-22", "ra-8", "Met", "No PII; no PIA required.");
    return out;
  }
  const missing = [!p.subjects.length && "whose PII", !p.categories.length && !has(p.other_pii) && "which PII categories", !p.record_count && "how many individuals"].filter(Boolean);
  o("pta", "Privacy threshold analysis", "DoDI 5400.16; OMB M-03-22", "ra-8", missing.length ? "Open" : "Met", missing.length ? `Record ${missing.join(", ")}.` : "");

  const rs = reviewState(p, ctx.today);
  o("pia", "Privacy impact assessment approved and current", "E-Government Act of 2002 §208; DoDI 5400.16", "ra-8",
    rs === "Not approved" || rs === "Overdue" ? "Open" : "Met",
    rs === "Not approved" ? (p.status === "Submitted" ? "Submitted, waiting for the privacy officer." : "Not yet submitted for approval.") : rs === "Overdue" ? `Review was due ${p.next_review}.` : rs === "Due soon" ? `Review due ${p.next_review}.` : `Approved ${p.approved_at ?? ""}${p.next_review ? `, next review ${p.next_review}` : ""}.`);
  o("authority", "Legal authority to collect and use the PII", "Privacy Act 5 U.S.C. 552a(b), (e)(1); OMB A-130", "pt-2", has(p.authority) ? "Met" : "Open", has(p.authority) ? "" : "Cite the statute or executive order that authorizes the collection.");
  o("purpose", "Purpose and uses of the PII", "Privacy Act 5 U.S.C. 552a(e)(3)(B); OMB A-130", "pt-3", has(p.purpose) ? "Met" : "Open", has(p.purpose) ? "" : "State why the PII is collected and how it is used.");
  const impact = p.pii_impact || "";
  const sug = suggestImpact(p);
  o("impact", "PII confidentiality impact level", "NIST SP 800-122 §3", null, impact ? "Met" : "Open", impact ? (sug && sug.level !== impact ? `${impact}; the PTA answers suggest ${sug.level}. ${has(p.impact_rationale) ? "" : "Record the rationale."}` : impact) : `Set the level${sug ? ` (suggested ${sug.level}: ${sug.why})` : ""}.`);

  if (p.retrieved_by_id === "") o("sorn", "System of records notice (SORN)", "Privacy Act 5 U.S.C. 552a(e)(4); DoD 5400.11-R", "pt-6", "Open", "Answer whether records are retrieved by name or another personal identifier.");
  else if (p.retrieved_by_id === "No") o("sorn", "System of records notice (SORN)", "Privacy Act 5 U.S.C. 552a(e)(4); DoD 5400.11-R", "pt-6", "Not applicable", "Records are not retrieved by a personal identifier.");
  else o("sorn", "System of records notice (SORN)", "Privacy Act 5 U.S.C. 552a(e)(4); DoD 5400.11-R", "pt-6", has(p.sorn_id) ? "Met" : "Open", has(p.sorn_id) ? `${p.sorn_id}${p.sorn_citation ? ` (${p.sorn_citation})` : ""}` : "Record the SORN identifier, or start a new SORN with the component privacy office.");

  const pasNeeded = p.retrieved_by_id === "Yes" && p.sources.includes(SELF);
  if (pasNeeded) o("pas", "Privacy Act Statement at collection", "Privacy Act 5 U.S.C. 552a(e)(3)", "pt-5", p.pas === "Yes" ? "Met" : "Open", p.pas === "Yes" ? "" : "Give a Privacy Act Statement wherever the individual is asked for PII (form, web page or verbally).");
  else o("pas", "Privacy notice", "OMB A-130 App. II; Privacy Act 5 U.S.C. 552a(e)(3)", "pt-5", p.pas === "No" ? "Open" : "Not applicable", p.pas === "No" ? "Give individuals notice of the collection." : "A Privacy Act Statement is required only when a system of records collects PII from the individual.");

  if (p.categories.includes(SSN)) o("ssn", "Justification for SSN use", "DoDI 1000.30; OMB M-07-16", "pt-7", has(p.ssn_justification) ? "Met" : "Open", has(p.ssn_justification) ? "" : "Cite the DoDI 1000.30 acceptable use, or replace the SSN with the DoD ID number.");

  if (p.public_collection === "Yes") {
    const expired = !!p.omb_expiration && p.omb_expiration < ctx.today;
    o("pra", "OMB control number (Paperwork Reduction Act)", "44 U.S.C. 3501 et seq.; 5 CFR 1320", null, has(p.omb_control) && !expired ? "Met" : "Open", !has(p.omb_control) ? "Obtain an OMB control number before collecting from the public." : expired ? `${p.omb_control} expired ${p.omb_expiration}.` : `${p.omb_control}${p.omb_expiration ? `, expires ${p.omb_expiration}` : ""}`);
  } else if (p.public_collection === "" && p.subjects.includes("Members of the public")) o("pra", "OMB control number (Paperwork Reduction Act)", "44 U.S.C. 3501 et seq.; 5 CFR 1320", null, "Open", "Answer whether the same questions are asked of ten or more members of the public.");

  if (p.sharing.includes("Contractors")) o("contract", "Privacy Act clauses in contracts", "FAR 52.224-1, 52.224-2, 52.224-3", null, p.contractor_clauses === "Yes" ? "Met" : "Open", p.contractor_clauses === "Yes" ? "" : "Contracts for contractors who handle the PII must include the FAR Privacy Act clauses and privacy training.");

  o("retention", "Records retention schedule", "44 U.S.C. 3303; NARA General Records Schedules", null, has(p.retention) ? "Met" : "Open", has(p.retention) ? "" : "Cite the NARA-approved schedule or GRS item for these records.");

  if (ctx.rev === "rev5") o("baseline", "Privacy controls selected", "NIST SP 800-53B privacy baseline; CNSSI 1253 Att. 6", null, ctx.privacyBaseline ? "Met" : "Open", ctx.privacyBaseline ? "" : "Apply the privacy baseline overlay in the Select step.");
  else o("baseline", "Privacy controls selected", "NIST SP 800-53 Rev. 4 Appendix J", null, "Not applicable", "Rev. 4 Appendix J privacy controls are not in the Rev. 4 OSCAL catalog; track them outside the tool.");

  if (p.status === "Approved" && p.subjects.includes("Members of the public")) o("publish", "PIA made publicly available", "E-Government Act of 2002 §208(b)(1)(B)(iii); DoDI 5400.16", null, has(p.published_url) ? "Met" : "Open", has(p.published_url) ? p.published_url : "Post the approved PIA where your component publishes PIAs, then record the link.");
  return out;
}

/** Rev. 5 controls the PTA/PIA bears on. */
export const PRIVACY_CONTROLS = ["ra-8", "pt-2", "pt-3", "pt-5", "pt-6", "pt-7"] as const;
const CTRL_NAME: Record<string, string> = { "ra-8": "RA-8 Privacy impact assessments", "pt-2": "PT-2 Authority to process PII", "pt-3": "PT-3 PII processing purposes", "pt-5": "PT-5 Privacy notice", "pt-6": "PT-6 System of records notice", "pt-7": "PT-7 Specific categories of PII" };
export const controlName = (c: string) => CTRL_NAME[c] ?? c.toUpperCase();

export type PrivacyResult = { control: string; result: "Satisfied" | "Other Than Satisfied" | "Not Applicable"; evidence: string; finding: string; severity: "Low" | "Moderate" | "High" | null };

/** Suggested assessment results for RA-8 and the PT family, from the PTA/PIA record. Empty until the PTA is answered. */
export function privacyControlResults(p: Privacy, ctx: PrivacyContext): PrivacyResult[] {
  if (p.collects_pii === "") return [];
  const obs = obligations(p, ctx);
  const sev = p.pii_impact === "High" ? "High" : p.pii_impact === "Low" ? "Low" : "Moderate";
  return PRIVACY_CONTROLS.map((control) => {
    if (p.collects_pii === "No") return control === "ra-8"
      ? { control, result: "Satisfied", evidence: "Privacy threshold analysis on file: the system handles no PII, so no PIA is required.", finding: "", severity: null }
      : { control, result: "Not Applicable", evidence: "Privacy threshold analysis: the system handles no PII.", finding: "", severity: null };
    const mine = obs.filter((x) => x.control === control);
    if (!mine.length) return { control, result: "Not Applicable", evidence: control === "pt-7" ? "The PTA lists no SSN collection." : "No obligation from the PTA answers.", finding: "", severity: null };
    const open = mine.filter((x) => x.state === "Open");
    if (mine.every((x) => x.state === "Not applicable")) return { control, result: "Not Applicable", evidence: mine.map((x) => `${x.label}: ${x.detail}`).join("\n"), finding: "", severity: null };
    return {
      control, result: open.length ? "Other Than Satisfied" : "Satisfied",
      evidence: `PTA/PIA record (status ${p.status}${p.approved_at ? `, approved ${p.approved_at}` : ""}). ` + mine.filter((x) => x.state === "Met").map((x) => `${x.label}${x.detail ? `: ${x.detail}` : ""}`).join("; "),
      finding: open.map((x) => `${x.label} (${x.basis}): ${x.detail}`).join("\n"),
      severity: open.length ? sev : null,
    };
  });
}

/**
 * Where other records disagree with the PTA's answer about PII: the system's own PII flag (Prepare step), interconnections
 * marked as sharing PII, and incidents that involved PII. Nothing is asked before the PTA is answered.
 */
/** Information types that record PII: SP 800-60's C.2.8.9 (where it documents Privacy Act information) and RAMP's
 *  organization-defined PII type. */
export const PII_INFO_TYPES = new Set(["C.2.8.9", "PII"]);

export function privacyConflicts(collects: string, x: { systemPii: boolean; piiConnections: string[]; piiIncidents: number; piiInfoTypes?: string[] }): string[] {
  const out: string[] = [];
  const types = x.piiInfoTypes;
  if (collects === "No" && types?.length) out.push(`The Categorize step records ${types.join(" and ")}, but the PTA finds the system handles no PII.`);
  if (collects === "Yes" && types && !types.length)
    out.push("The PTA finds PII, but no information type records it. SP 800-60 documents Privacy Act information under C.2.8.9 Personal Identity and Authentication Information; add it (or the organization-defined PII type) on the Categorize step.");
  if (collects === "No") {
    if (x.systemPii) out.push("The system is marked as processing PII on the Prepare step, but the PTA finds it handles none.");
    if (x.piiConnections.length) out.push(`${x.piiConnections.length === 1 ? "An interconnection is" : `${x.piiConnections.length} interconnections are`} marked as sharing PII (${x.piiConnections.slice(0, 3).join(", ")}${x.piiConnections.length > 3 ? ", …" : ""}), but the PTA finds the system handles none.`);
    if (x.piiIncidents) out.push(`${x.piiIncidents === 1 ? "An incident" : `${x.piiIncidents} incidents`} involved PII, but the PTA finds the system handles none.`);
  }
  if (collects === "Yes" && !x.systemPii) out.push("The PTA finds PII, but the system is not marked as processing PII on the Prepare step.");
  return out;
}

// ---- Across systems: each system's PTA outcome, PIA approval and review date, and open privacy obligations. ----

export type PiaState = "PTA not done" | "No PII" | "Not approved" | "Overdue" | "Due soon" | "Current";
export type PrivacySummary = {
  state: PiaState; started: boolean; status: Privacy["status"]; nextReview: string | null; impact: Privacy["pii_impact"];
  sor: boolean; sorn: string; open: number; openLabels: string[];
};

/**
 * One system's privacy summary: no PTA answer yet, no PII (no PIA required), or the PIA's approval and review state.
 * open and openLabels are the obligations the system's privacy page shows as Open, for the same record and context.
 */
export function privacySummary(rec: Privacy | null, ctx: PrivacyContext): PrivacySummary {
  const p = rec ?? blankPrivacy();
  const obs = obligations(p, ctx).filter((o) => o.state === "Open");
  const state: PiaState = p.collects_pii === "" ? "PTA not done" : p.collects_pii === "No" ? "No PII" : reviewState(p, ctx.today);
  return {
    state, started: !!rec, status: p.status, nextReview: p.next_review, impact: p.pii_impact,
    sor: p.collects_pii === "Yes" && p.retrieved_by_id === "Yes", sorn: p.sorn_id.trim(), open: obs.length, openLabels: obs.map((o) => o.label),
  };
}

export const PRIVACY_FILTERS = [["attention", "Need attention"], ["pta", "PTA not done"], ["unapproved", "PIA not approved"], ["review", "Review overdue or due soon"], ["sor", "Systems of records"], ["pii", "Handle PII"], ["all", "All systems"]] as const;
export type PrivacyFilter = (typeof PRIVACY_FILTERS)[number][0];
export const privacyFilterOf = (v: string | null | undefined): PrivacyFilter => (PRIVACY_FILTERS.some(([k]) => k === v) ? v as PrivacyFilter : "attention");

const handlesPii = (s: PrivacySummary) => s.state !== "PTA not done" && s.state !== "No PII";

/** Whether a system's summary shows under a filter. Need attention: no PTA answer, a PIA not current, or any open obligation. */
export function privacyMatches(s: PrivacySummary, f: PrivacyFilter): boolean {
  if (f === "all") return true;
  if (f === "pta") return s.state === "PTA not done";
  if (f === "unapproved") return s.state === "Not approved";
  if (f === "review") return s.state === "Overdue" || s.state === "Due soon";
  if (f === "sor") return s.sor;
  if (f === "pii") return handlesPii(s);
  return (s.state !== "Current" && s.state !== "No PII") || s.open > 0;
}

const PIA_ORDER: Record<PiaState, number> = { Overdue: 0, "Not approved": 1, "PTA not done": 2, "Due soon": 3, Current: 4, "No PII": 5 };
/** Review overdue, PIA not approved, PTA not done, review due soon, current, then no PII; within each, most open obligations first. */
export const privacyOrder = (a: PrivacySummary, b: PrivacySummary) => PIA_ORDER[a.state] - PIA_ORDER[b.state] || b.open - a.open;

export const PRIVACY_CSV_HEAD = ["Privacy state", "PIA status", "Next review", "PII impact", "System of records", "SORN", "Open obligations", "Open items"];
export const privacyCsvRow = (s: PrivacySummary) => [s.state, handlesPii(s) ? s.status : "", s.nextReview ?? "", s.impact, s.sor ? "Yes" : "No", s.sorn, String(s.open), s.openLabels.join("; ")];
