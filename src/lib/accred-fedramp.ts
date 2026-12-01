// FedRAMP Certification under the Consolidated Rules for 2026, as a workflow. Every item comes from a rule in the bundled
// release (FRC, MKT, IVV, CPO, SDR, CCM): the rule IDs are cited, and the order follows FRC-APP (be listed, have a complete and
// freshly verified package and, for classes B to D, a fresh independent assessment, then apply; on the Rev5 Agency path, first
// the agency ATO). FedRAMP decides the certification; RAMP records it. Pure.

import { withinMonths, daysBetween, addMonthsIso, type Program, type Facts, type Check } from "./accred-core.ts";

const t = (f: Facts) => f.frType as string, path = (f: Facts) => f.frPath as string, cls = (f: Facts) => f.frClass as string;
const ok = (b: boolean, yes: string, no: string): Check => ({ ok: b, detail: b ? yes : no });
const sys = (f: Facts, p: string) => `/systems/${f.systemId}${p}`;
/** Facts are gathered only for systems with FedRAMP data; absent ones read as empty, so other systems' pages still render. */
const arr = (f: Facts, k: string) => (f[k] as string[] | undefined) ?? [];
const num = (f: Facts, k: string) => (f[k] as number | undefined) ?? 0;
const list = (xs: string[], n = 8) => `${xs.slice(0, n).join(", ")}${xs.length > n ? ` and ${xs.length - n} more` : ""}`;

/** "AC-02 (01)" in FRC-CSF-BSL's lists is RAMP's ac-2.1. */
export const bslId = (s: string) => {
  const m = /^([A-Z]{2})-(\d+)(?:\s*\((\d+)\))?$/.exec(s.trim());
  return m ? `${m[1].toLowerCase()}-${Number(m[2])}${m[3] ? "." + Number(m[3]) : ""}` : null;
};

export const FEDRAMP_PROGRAM: Program = {
  id: "fedramp",
  name: "FedRAMP Certification",
  authority: "FedRAMP (GSA)",
  summary: "Obtaining a FedRAMP Certification for a cloud service offering under the Consolidated Rules for 2026: profile, Marketplace listing, a complete certification package, independent assessment, the agency ATO on the Rev5 Agency path, the application, and FedRAMP's decision.",
  source: { title: "FedRAMP Consolidated Rules for 2026 (FRC, MKT, IVV, CPO, SDR, CCM)", url: "https://github.com/FedRAMP/rules", version: "2026.11.02.01", note: "Bundled with RAMP and checked against its schema." },
  appliesTo: (f) => !!f.frType || !!f.fedrampBaseline,
  appliesNote: "a FedRAMP certification profile in the registration, or a FedRAMP baseline",
  outcomes: ["Certified", "Returned for corrections", "Not certified", "Withdrawn"],
  decision: { item: "outcome", key: "outcome", granted: ["Certified"] },
  stages: [
    { id: "profile", title: "Certification profile", summary: "Choose the target type, path and class and apply the FedRAMP Practices that go with them.", items: [
      { id: "fcp", title: "Target certification profile identified", kind: "auto", cite: [{ id: "FRC-CSO-FCP" }, { id: "FRD-CPF" }],
        check: (f) => ok(!!(t(f) && path(f) && cls(f)), `${t(f)}, ${path(f)} path, Class ${cls(f)}.`, "Record the certification type, path and class in the registration profile."),
        link: (f) => sys(f, "/prepare#registration") },
      { id: "pop", title: "Seeking only one Program certification type (Rev5 or 20x) for this offering", kind: "attest", cite: [{ id: "FRC-CSO-POP" }], when: (f) => path(f) === "Program" },
      { id: "cla-asf", title: "Alternative security framework completed within the past 12 months", kind: "record", cite: [{ id: "FRC-CLA-ASF" }, { id: "FRC-CLA-EAM" }], when: (f) => cls(f) === "A",
        help: "FedRAMP Rev5 (including FedRAMP Ready), SOC 2 Type II, or GovRAMP; its materials go to all necessary parties.",
        fields: [{ key: "framework", label: "Framework", kind: "choice", options: ["FedRAMP Rev5 (including Ready)", "SOC 2 Type II", "GovRAMP"] }, { key: "completed", label: "Completed on", kind: "date" }, { key: "report", label: "Report or letter", kind: "artifact", required: false }],
        check: (f, v, today) => withinMonths(v("cla-asf", "completed"), today, 12, "Completed") },
    ] },
    { id: "marketplace", title: "FedRAMP Marketplace listing", summary: "Be listed in the Marketplace before applying (FRC-APP-MLF).", items: [
      { id: "pml", title: "Listing requested with the Marketplace Provider Listing Request Form", kind: "record", cite: [{ id: "MKT-CSO-PML" }, { id: "MKT-CSO-MLR" }], fields: [{ key: "requested", label: "Requested on", kind: "date" }] },
      { id: "agu", title: "Intended use case shown", kind: "record", cite: [{ id: "MKT-IIP-AGU" }], fields: [{ key: "use", label: "Use case", kind: "text", placeholder: "Which MKT-IIP-AGU use case, and how it is shown" }] },
      { id: "dcp", title: "Continuous progress published, updated at least quarterly", kind: "record", cite: [{ id: "MKT-IIP-DCP" }],
        fields: [{ key: "where", label: "Where it is published", kind: "text", placeholder: "Trust center or web page" }, { key: "updated", label: "Last updated", kind: "date" }],
        check: (f, v, today) => withinMonths(v("dcp", "updated"), today, 3, "Last updated") },
      { id: "listed", title: "Listed in the FedRAMP Marketplace", kind: "record", cite: [{ id: "FRC-APP-MLF" }], fields: [{ key: "listed", label: "Listed on", kind: "date" }],
        check: (f) => f.marketplaceStatus ? { ok: true, detail: `The loaded Marketplace data lists ${f.frId} as "${f.marketplaceStatus}".` } : { ok: true, detail: f.frId ? `${f.frId} isn't in the loaded Marketplace data; that is checked, not required, here.` : "Record the offering's FedRAMP ID to check it against the Marketplace data." } },
      { id: "dla", title: "Assessment for Class B, C or D scheduled within 2 years of listing", kind: "record", cite: [{ id: "MKT-IIP-DLA" }], when: (f) => cls(f) !== "A",
        fields: [{ key: "scheduled", label: "Assessment scheduled for", kind: "date" }],
        check: (f, v) => { const l = v("listed", "listed"), s = v("dla", "scheduled"); if (!l || !s) return { ok: false, detail: "Record the listing date and the scheduled assessment." };
          const by = addMonthsIso(l, 24); return ok(s <= by, `Scheduled ${s}, within 2 years of listing (by ${by}).`, `Scheduled ${s}: after ${by}, 2 years from listing.`); } },
    ] },
    { id: "package", title: "FedRAMP Certification Package", summary: "The package FRC-CSO-PKG lists, in human-readable and schema-valid JSON form.", items: [
      { id: "cpo", title: "Certification Package Overview complete", kind: "auto", cite: [{ id: "FRC-CSO-PKG" }, { id: "CPO-CSO-OVR" }],
        check: (f) => { const g = arr(f, "cpoGaps"); return ok(!g.length, "Nothing missing.", `Missing: ${g.join("; ")}.`); }, link: (f) => sys(f, "/reports/cpo") },
      { id: "sdr", title: "Security Decision Record: every applicable MUST rule answered", kind: "auto", cite: [{ id: "FRC-CSO-PKG" }, { id: "SDR-CSO-FRR" }],
        check: (f) => { const n = num(f, "mustUnanswered"); return ok(n === 0, "Every MUST rule for providers has a response.", `${n} MUST rule(s) have no response.`); }, link: (f) => sys(f, "/fedramp?show=open") },
      { id: "ksi", title: "Security Decision Record: every KSI answered", kind: "auto", cite: [{ id: "SDR-CSX-KSI" }], when: (f) => t(f) === "20x",
        check: (f) => { const n = num(f, "ksisUnanswered"); return ok(n === 0, "Every KSI has a response.", `${n} KSI(s) have no response.`); }, link: (f) => sys(f, "/fedramp") },
      { id: "bsl", title: "Rev5 controls FedRAMP requires for the class are on the system", kind: "auto", cite: [{ id: "FRC-CSF-BSL" }], when: (f) => t(f) === "Rev5" && cls(f) !== "A",
        check: (f) => { const m = (f.bslMissing as string[] | null | undefined) ?? null; return m === null ? { ok: false, detail: "The control list for this class isn't in the bundled rules." } : ok(!m.length, `All ${f.bslTotal} controls on FRC-CSF-BSL's Class ${cls(f)} list are selected.`, `Not selected: ${list(m)}.`); },
        link: (f) => sys(f, "/select") },
      { id: "acp", title: "Every organization-defined parameter assigned", kind: "auto", cite: [{ id: "FRC-CSF-ACP" }], when: (f) => t(f) === "Rev5",
        check: (f) => { const n = num(f, "blankParams"); return ok(n === 0, "No blank parameters in the selected controls.", `${n} parameter(s) blank in the selected controls; FedRAMP 2026 gives values for some (FedRAMP 2026 tab).`); },
        link: (f) => sys(f, "/controls") },
      { id: "ocr", title: "A real or example Ongoing Certification Report", kind: "auto", cite: [{ id: "FRC-CSO-PKG" }, { id: "CCM-OCR-AVL" }],
        check: (f) => ok(num(f, "ocrCount") > 0, "An Ongoing Certification Report is in RAMP.", "Start one under Reports, Ongoing Certification Report."), link: (f) => sys(f, "/reports/ocr") },
      { id: "jsn", title: "JSON documents valid against FedRAMP's schemas and served with CORS and correct headers", kind: "attest", cite: [{ id: "FRC-CSO-JSN" }],
        help: "RAMP's exports are checked against FedRAMP's schemas in its tests; how you publish them (CORS, Content-Type: application/json, X-Content-Type-Options: nosniff) is yours." },
      { id: "mra", title: "Provider accountable for the package's accuracy and completeness", kind: "attest", cite: [{ id: "FRC-CSO-MRA" }] },
    ] },
    { id: "assessment", title: "Independent assessment", summary: "A FedRAMP Recognized independent assessment service verifies and validates; the results go in the package unmodified.", items: [
      { id: "fia", title: "Initial independent assessment by a FedRAMP Recognized assessor", kind: "record", cite: [{ id: "FRC-APP-FIA" }, { id: "IVV-CSO-FIA" }], when: (f) => cls(f) !== "A",
        fields: [{ key: "assessor", label: "Assessor", kind: "text" }, { key: "assessor_id", label: "Assessor's FedRAMP ID", kind: "text", placeholder: "6 digits" }, { key: "completed", label: "Completed on", kind: "date" }, { key: "summary", label: "Overall summary (IVV-IAS-OSA)", kind: "artifact", required: false }],
        check: (f, v) => (/^\d{6}$/.test(v("fia", "assessor_id")) ? { ok: true, detail: `${v("fia", "assessor")}, completed ${v("fia", "completed") || "—"}.` } : { ok: false, detail: "The assessor's FedRAMP ID is six digits." }) },
      { id: "fia-a", title: "Independent assessment (optional for Class A)", kind: "attest", cite: [{ id: "FRC-APP-FIA" }, { id: "FRC-CLA-IVV" }], when: (f) => cls(f) === "A", help: "Class A MAY have the package independently verified and validated before submission; confirm once decided either way." },
      { id: "icp", title: "Assessment results included in the package without inappropriate modification", kind: "attest", cite: [{ id: "IVV-CSO-ICP" }], when: (f) => cls(f) !== "A" },
    ] },
    { id: "agency", title: "Agency authorization", summary: "On the Rev5 Agency path, the sponsor's ATO comes first.", when: (f) => t(f) === "Rev5" && path(f) === "Agency", items: [
      { id: "aps-ato", title: "Signed ATO letter from the agency sponsor, sent to FedRAMP through official channels", kind: "record", cite: [{ id: "FRC-APS-ATO" }],
        fields: [{ key: "agency", label: "Sponsoring agency", kind: "text" }, { key: "signed", label: "ATO signed on", kind: "date" }, { key: "sent", label: "Sent to FedRAMP on", kind: "date" }, { key: "letter", label: "ATO letter", kind: "artifact", required: false }] },
    ] },
    { id: "apply", title: "Application", summary: "An internal sign-off, then the provider applies with a freshly verified package.", items: [
      { id: "signoff", title: "Package approved for submission (ISSM, then system owner)", kind: "signoff", workflow: "fedramp_apply", cite: [{ id: "FRC-CSO-MRA" }],
        check: (f) => ok(f.signoff === "Approved", "Approved.", f.signoff === "In Review" ? "In review." : "Submit it for internal approval on this page."), help: "RAMP's own sign-off; not a FedRAMP requirement by itself, but it records who approved what FRC-CSO-MRA makes the provider accountable for." },
      { id: "fcp-fresh", title: "Package verified and validated by the provider", kind: "record", cite: [{ id: "FRC-APP-FCP" }], fields: [{ key: "verified", label: "Verified and validated on", kind: "date" }] },
      { id: "afc", title: "FedRAMP Certification Application Form completed and submitted by the provider", kind: "record", cite: [{ id: "FRC-APP-AFC" }, { id: "FRC-APP-FCP" }, { id: "FRC-APP-FIA" }],
        fields: [{ key: "applied", label: "Applied on", kind: "date" }],
        check: (f, v) => {
          const a = v("afc", "applied"), ver = v("fcp-fresh", "verified"), ia = v("fia", "completed");
          if (!a) return { ok: false, detail: "Record when the application was submitted." };
          if (!ver || ver > a || daysBetween(ver, a) > 7) return { ok: false, detail: `The package must be verified within the 7 days before applying (FRC-APP-FCP)${ver ? `; it was verified ${ver}` : ""}.` };
          if (cls(f) !== "A") { const c = withinMonths(ia, a, 3, "The independent assessment completed"); if (!c.ok) return { ok: false, detail: `${c.detail} FRC-APP-FIA needs one within the 3 months before applying (or freshened, FRC-APP-USA).` }; }
          return { ok: true, detail: `Applied ${a}; package verified ${ver}${cls(f) !== "A" ? `, assessment completed ${ia}` : ""}.` };
        } },
      { id: "ntp", title: "Applied by the provider, not a third party (including the assessor)", kind: "attest", cite: [{ id: "FRC-APP-NTP" }] },
    ] },
    { id: "decision", title: "FedRAMP decision", summary: "FedRAMP reviews the package and decides; RAMP records the result.", items: [
      { id: "outcome", title: "FedRAMP's decision recorded", kind: "record", cite: [{ id: "FRD-FCT" }, { id: "FRD-FCR" }],
        fields: [{ key: "outcome", label: "Decision", kind: "choice", options: ["Certified", "Returned for corrections", "Not certified", "Withdrawn"] }, { key: "on", label: "On", kind: "date" }, { key: "report", label: "FedRAMP Certification Report", kind: "artifact", required: false }],
        check: (f, v) => ok(v("outcome", "outcome") === "Certified", `Certified ${v("outcome", "on")}.`, v("outcome", "outcome") ? `${v("outcome", "outcome")} ${v("outcome", "on")}: address it and apply again.` : "Waiting for FedRAMP.") },
    ] },
  ],
};
