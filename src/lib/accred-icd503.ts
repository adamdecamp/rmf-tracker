// ICD 503, Intelligence Community Information Environment Risk Management (signed 25 October 2024; supersedes the 2015
// edition), as a workflow. The directive is policy: it sets who decides (an AO the element head designates in writing, or a
// DAO for systems no worse than moderate impact), who assesses (a Security Assessor the AO appoints, never the AO or DAO), what
// a decision rests on (a security and privacy assessment under IC CIO standards), what it must say (authorized, authorized with
// conditions, or not authorized, with rationale, terms and limits), and reciprocity and interconnection duties. Each step
// cites the paragraph. The IC CIO's standards that implement it are not public and are not reproduced. Pure.

import { entered, vsAuthorization, type Program, type Facts, type Check } from "./accred-core.ts";

const ok = (b: boolean, yes: string, no: string): Check => ({ ok: b, detail: b ? yes : no });
const sys = (f: Facts, p: string) => `/systems/${f.systemId}${p}`;
const arr = <T = string>(f: Facts, k: string) => (f[k] as T[] | undefined) ?? [];
const impact = (f: Facts) => (f.impact as string | null | undefined) ?? null;

export const ICD503_DECISIONS = ["Authorized for operation", "Authorized for operation with conditions", "Not authorized for operation"] as const;

export const ICD503_PROGRAM: Program = {
  id: "icd503",
  name: "ICD 503 authorization (Intelligence Community)",
  authority: "The IC element head, through the Authorizing Official they designate",
  summary: "Authorizing an information system in the IC Information Environment under ICD 503: scope, the AO (or DAO) and Security Assessor, the protections the directive requires, the security and privacy assessment, interconnection agreements, and the AO's decision with its rationale, conditions and limits.",
  source: { title: "ICD 503, Intelligence Community Information Environment Risk Management", url: "https://www.dni.gov/files/documents/ICD/ICD-503.pdf", version: "signed 25 October 2024",
    note: "Supersedes ICD 503 of 21 July 2015. The IC CIO's implementing standards are not public; record them in your element's procedures." },
  appliesTo: (f) => arr(f, "networks").includes("JWICS") || !!entered(f)("scope", "basis"),
  appliesNote: "JWICS among the registration's networks, or the scope step recorded",
  outcomes: ICD503_DECISIONS,
  decision: { item: "decision", key: "outcome", granted: ["Authorized for operation", "Authorized for operation with conditions"] },
  stages: [
    { id: "scope", title: "Scope and roles", summary: "Whether the system is in the IC IE, and who decides and who assesses.", items: [
      { id: "scope", title: "The system is in the IC Information Environment", kind: "record", cite: [{ id: "ICD 503 C.2" }, { id: "ICD 121" }],
        help: "The IC IE includes the capabilities that collect, process or share Sensitive Compartmented Information, or that, regardless of classification, are operated by the IC and in whole or in majority funded by the National Intelligence Program.",
        fields: [{ key: "basis", label: "Basis", kind: "choice", options: ["Collects, processes or shares SCI", "Operated by the IC and majority NIP-funded", "Both"] }, { key: "element", label: "IC element", kind: "text", placeholder: "the element that funds, operates or manages it" }] },
      { id: "ao", title: "Authorizing Official designated in writing by the element head", kind: "auto", cite: [{ id: "ICD 503 D.2.b" }, { id: "ICD 503 E.4.c" }],
        check: (f) => {
          const a = arr(f, "aoUsers"), appointed = arr(f, "aoAppointed");
          if (!a.length) return { ok: false, detail: "No one holds the AO role on this system." };
          return ok(appointed.length > 0, `AO: ${a.join(", ")}, appointment recorded.`, `AO: ${a.join(", ")}; record the written designation (the appointment letter) on Roles.`);
        }, link: (f) => sys(f, "/prepare#roles") },
      { id: "govt", title: "The AO and any DAO are U.S. Government employees", kind: "attest", cite: [{ id: "ICD 503 D.2.b.(2)" }, { id: "ICD 503 D.2.c.(1)" }],
        help: "AOs and DAOs have inherent governmental authority. The AO should normally be the element's CIO (D.2.b.(4))." },
      { id: "assessor", title: "Security Assessor appointed by the AO, and not an AO or DAO", kind: "auto", cite: [{ id: "ICD 503 D.3.d" }],
        check: (f) => {
          const s = arr(f, "scaUsers"), ao = new Set(arr<number>(f, "aoIds"));
          if (!s.length) return { ok: false, detail: "No one holds the Security Control Assessor role on this system." };
          const both = arr<number>(f, "scaIds").filter((id) => ao.has(id)).length;
          return ok(!both, `Security Assessor: ${s.join(", ")}.`, `${both === 1 ? "One person holds" : `${both} people hold`} both the AO and assessor roles; a Security Assessor may not also be the AO or DAO.`);
        }, link: (f) => sys(f, "/prepare#roles") },
    ] },
    { id: "protect", title: "Required protections", summary: "What the directive requires of every IC element's risk management.", items: [
      { id: "iscm", title: "Information security continuous monitoring in place (ICD 502)", kind: "auto", cite: [{ id: "ICD 503 D.1.b.(4)" }, { id: "ICD 503 E.4.d" }],
        check: (f) => ok(!!f.conmonStrategy, "A continuous monitoring strategy is recorded.", "Record the continuous monitoring strategy (Monitor step)."), link: (f) => sys(f, "/monitor") },
      { id: "zt", title: "Zero Trust security principles implemented (NSM-8)", kind: "attest", cite: [{ id: "ICD 503 D.1.b.(3)" }] },
      { id: "scrm", title: "Supply chain risk managed as part of security risk (ICD 731)", kind: "attest", cite: [{ id: "ICD 503 D.1.g" }] },
      { id: "privacy", title: "Privacy risk assessed under the CLPO's standards", kind: "auto", cite: [{ id: "ICD 503 D.1.e" }, { id: "ICD 503 D.3.a" }],
        check: (f) => {
          const p = f.privacy as { status: string; collects_pii: string } | null | undefined;
          if (p?.collects_pii === "No") return { ok: true, detail: "The privacy assessment records that the system collects no PII." };
          return ok(p?.status === "Approved", "The privacy assessment is approved.", p ? `The privacy assessment is ${p.status}; it needs approval.` : "No privacy assessment is recorded.");
        }, link: (f) => sys(f, "/privacy") },
    ] },
    { id: "assess", title: "Security and privacy assessment", summary: "The comprehensive assessment the decision rests on, by the AO's Security Assessor under IC CIO standards.", items: [
      { id: "assessment", title: "Security and privacy assessment completed", kind: "record", cite: [{ id: "ICD 503 D.3.a" }, { id: "ICD 503 D.3.b" }, { id: "ICD 503 D.3.c" }],
        help: "Management, operational and technical security and privacy controls, assessed under the IC CIO's (and the CLPO's) standards for assessments, testing, processes and reporting.",
        fields: [{ key: "completed", label: "Completed on", kind: "date" }, { key: "assessor", label: "Security Assessor", kind: "text" }, { key: "report", label: "Assessment report", kind: "artifact" }],
        link: (f) => sys(f, "/assess") },
      { id: "reuse", title: "Reciprocity: other assessments accepted or leveraged", kind: "record", cite: [{ id: "ICD 503 D.4.b" }, { id: "ICD 503 D.4.c" }],
        help: "Accept another IC element's assessment, and leverage a non-IC one built on consistent standards, without more testing unless the AO deems it necessary; test configuration differences in the new environment.",
        fields: [{ key: "reuse", label: "Reuse", kind: "choice", options: ["None reused", "Another IC element's assessment; configuration differences tested", "A non-IC assessment on consistent standards; configuration differences tested"] },
          { key: "source", label: "Assessment reused", kind: "text", required: false }],
        check: (_f, v) => ok(v("reuse", "reuse") === "None reused" || !!v("reuse", "source"), "Recorded.", "Name the assessment that was reused.") },
      { id: "csr", title: "Community Shared Resource audit records validated", kind: "record", cite: [{ id: "ICD 503 D.3.e" }],
        help: "A Community Shared Resource can be reached by people or non-person entities outside the owning element's boundary. Its Security Assessor validates with the counterintelligence insider threat program office that its user-attributable audit records meet security investigative requirements.",
        fields: [{ key: "csr", label: "Community Shared Resource?", kind: "choice", options: ["No", "Yes"] }, { key: "validated", label: "Audit records validated on", kind: "date", required: false }],
        check: (_f, v) => ok(v("csr", "csr") !== "Yes" || !!v("csr", "validated"), "Recorded.", "Record when the audit records were validated with the insider threat program office.") },
    ] },
    { id: "connect", title: "Interconnections", summary: "Interconnections follow the IC CIO's standards, which may require an interconnection security agreement.", items: [
      { id: "isa", title: "Every active interconnection has an agreement in force", kind: "auto", cite: [{ id: "ICD 503 D.5.a" }, { id: "ICD 503 D.5.b" }, { id: "ICD 503 E.4.h" }],
        check: (f, _v, today) => {
          const xs = arr<{ name: string; agreement_type: string; expiration_date: string | null }>(f, "interconnections");
          const bad = xs.filter((x) => !x.agreement_type || (x.expiration_date && x.expiration_date < today));
          if (!xs.length) return { ok: true, detail: "No active interconnections are recorded." };
          return ok(!bad.length, `${xs.length} active interconnection${xs.length === 1 ? "" : "s"}, each with an agreement in force.`, `Without an agreement in force: ${bad.map((x) => x.name).join(", ")}.`);
        }, link: (f) => sys(f, "/interconnections") },
    ] },
    { id: "decision", title: "Authorization decision", summary: "The AO (or DAO, for no more than moderate impact) decides, stating the rationale, terms, conditions and limits.", items: [
      { id: "decision", title: "Authorization decision documented", kind: "record", link: (f) => sys(f, "/authorize"), cite: [{ id: "ICD 503 D.2.a" }, { id: "ICD 503 D.2.b.(7)" }, { id: "ICD 503 D.2.c.(4)" }, { id: "ICD 503 D.2.g" }],
        fields: [{ key: "outcome", label: "Decision", kind: "choice", options: ICD503_DECISIONS }, { key: "by", label: "Decided by", kind: "choice", options: ["AO", "DAO"] }, { key: "date", label: "Date", kind: "date" },
          { key: "rationale", label: "Supporting rationale", kind: "text" }, { key: "conditions", label: "Terms, conditions, limitations", kind: "text", required: false }, { key: "letter", label: "Decision document", kind: "artifact", required: false }],
        check: (f, v) => {
          if (v("decision", "by") === "DAO" && impact(f) === "High") return { ok: false, detail: "A DAO may not decide for a system whose breach would have a high potential impact (D.2.c.(4)); the AO decides." };
          if (v("decision", "outcome") === "Authorized for operation with conditions" && !v("decision", "conditions")) return { ok: false, detail: "State the conditions of the authorization." };
          const o = v("decision", "outcome"), map: Record<string, string[]> = { "Authorized for operation": ["ATO"], "Authorized for operation with conditions": ["ATO with Conditions"], "Not authorized for operation": ["DATO"] };
          const vs = vsAuthorization(f, o, v("decision", "date"), map[o] ?? []);
          if (vs) return vs;
          return { ok: true, detail: o ? `${o}, ${v("decision", "date")}; matches RAMP's authorization record.` : "Record the decision." };
        } },
      { id: "high", title: "IC CIO notified of high or critical residual risk accepted", kind: "record", cite: [{ id: "ICD 503 D.2.i" }], when: (f) => impact(f) === "High",
        fields: [{ key: "notice", label: "Notice", kind: "choice", options: ["No item of IT with high or critical residual risk was accepted", "IC CIO notified"] }, { key: "date", label: "Notified on", kind: "date", required: false }],
        check: (_f, v) => ok(v("high", "notice") !== "IC CIO notified" || !!v("high", "date"), "Recorded.", "Record when the IC CIO was notified.") },
      { id: "share", title: "Decision and assessment documentation shared as appropriate", kind: "record", cite: [{ id: "ICD 503 D.4.a" }],
        help: "Share with other IC elements, non-IC DoD and federal elements as appropriate, and notify the IC CIO when shared outside the IC.",
        fields: [{ key: "shared", label: "Shared", kind: "choice", options: ["Not shared yet", "With other IC elements", "Also with non-IC DoD or federal elements; IC CIO notified"] }] },
    ] },
  ],
};
