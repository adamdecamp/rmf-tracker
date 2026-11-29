import { riskOf } from "./risk-core.ts";
// Reference data for NIST SP 800-37 Rev. 2 (RMF), FIPS 199 and SP 800-60.

export const STEPS = [
  { id: "prepare", name: "Prepare", short: "P", path: "prepare", purpose: "Establish context and priorities for managing security and privacy risk at the organization and system levels." },
  { id: "categorize", name: "Categorize", short: "C", path: "categorize", purpose: "Inform risk management processes by determining the adverse impact of loss of confidentiality, integrity, and availability." },
  { id: "select", name: "Select", short: "S", path: "select", purpose: "Select, tailor, and document the controls necessary to protect the system and organization." },
  { id: "implement", name: "Implement", short: "I", path: "implement", purpose: "Implement the controls in the security and privacy plans and document the as-implemented baseline." },
  { id: "assess", name: "Assess", short: "A", path: "assess", purpose: "Determine if controls are implemented correctly, operating as intended, and producing the desired outcomes." },
  { id: "authorize", name: "Authorize", short: "R", path: "authorize", purpose: "Provide accountability by requiring a senior official to determine if risk is acceptable." },
  { id: "monitor", name: "Monitor", short: "M", path: "monitor", purpose: "Maintain ongoing situational awareness of the security and privacy posture of the system and organization." },
] as const;
export type StepId = (typeof STEPS)[number]["id"];

export const SYSTEM_ROLES = [
  { id: "AO", name: "Authorizing Official" },
  { id: "AODR", name: "AO Designated Representative" },
  { id: "SO", name: "System Owner" },
  { id: "ISSM", name: "Information System Security Manager" },
  { id: "ISSO", name: "Information System Security Officer" },
  { id: "SCA", name: "Security Control Assessor" },
  { id: "CCP", name: "Common Control Provider" },
  { id: "PO", name: "Privacy Officer" },
  { id: "VIEW", name: "Read-Only Reviewer" },
] as const;
export type RoleId = (typeof SYSTEM_ROLES)[number]["id"];
export const roleName = (r: string) => SYSTEM_ROLES.find((x) => x.id === r)?.name ?? r;

// Roles allowed to edit system content (non-decision data).
export const EDITOR_ROLES: RoleId[] = ["SO", "ISSM", "ISSO", "CCP", "PO"];
export const ASSESSOR_ROLES: RoleId[] = ["SCA"];

export type Task = { id: string; step: StepId; level: "org" | "system"; title: string; outcome: string; roles: string; optional?: boolean };

export const TASKS: Task[] = [
  // Prepare — organization level
  { id: "P-1", step: "prepare", level: "org", title: "Risk Management Roles", outcome: "Individuals are identified and assigned key roles for executing the RMF.", roles: "Head of Agency, CIO, SAOP" },
  { id: "P-2", step: "prepare", level: "org", title: "Risk Management Strategy", outcome: "A risk management strategy including risk tolerance is established.", roles: "Head of Agency" },
  { id: "P-3", step: "prepare", level: "org", title: "Risk Assessment — Organization", outcome: "An organization-wide risk assessment is completed or updated.", roles: "Senior Accountable Official for Risk Management" },
  { id: "P-4", step: "prepare", level: "org", title: "Organizationally-Tailored Baselines and CSF Profiles", outcome: "Tailored control baselines and/or Cybersecurity Framework profiles are established.", roles: "Mission/Business Owner", optional: true },
  { id: "P-5", step: "prepare", level: "org", title: "Common Control Identification", outcome: "Common controls available for inheritance are identified, documented, and published.", roles: "SAISO, SAOP" },
  { id: "P-6", step: "prepare", level: "org", title: "Impact-Level Prioritization", outcome: "A prioritization of organizational systems with the same impact level is conducted.", roles: "Senior Accountable Official for Risk Management", optional: true },
  { id: "P-7", step: "prepare", level: "org", title: "Continuous Monitoring Strategy — Organization", outcome: "An organization-wide strategy for monitoring control effectiveness is developed and implemented.", roles: "Senior Accountable Official for Risk Management" },
  // Prepare — system level
  { id: "P-8", step: "prepare", level: "system", title: "Mission or Business Focus", outcome: "Missions, business functions, and processes the system supports are identified.", roles: "Mission/Business Owner" },
  { id: "P-9", step: "prepare", level: "system", title: "System Stakeholders", outcome: "Stakeholders with an interest in the system are identified.", roles: "Mission/Business Owner, SO" },
  { id: "P-10", step: "prepare", level: "system", title: "Asset Identification", outcome: "Stakeholder assets are identified and prioritized.", roles: "SO" },
  { id: "P-11", step: "prepare", level: "system", title: "Authorization Boundary", outcome: "The authorization boundary of the system is determined.", roles: "AO" },
  { id: "P-12", step: "prepare", level: "system", title: "Information Types", outcome: "Types of information processed, stored, and transmitted are identified.", roles: "SO, Information Owner" },
  { id: "P-13", step: "prepare", level: "system", title: "Information Life Cycle", outcome: "All stages of the information life cycle are identified and understood.", roles: "SAOP, SO" },
  { id: "P-14", step: "prepare", level: "system", title: "Risk Assessment — System", outcome: "A system-level risk assessment is completed or updated.", roles: "SO, ISSO" },
  { id: "P-15", step: "prepare", level: "system", title: "Requirements Definition", outcome: "Security and privacy requirements are defined and prioritized.", roles: "Mission/Business Owner, SO" },
  { id: "P-16", step: "prepare", level: "system", title: "Enterprise Architecture", outcome: "The placement of the system within the enterprise architecture is determined.", roles: "Enterprise Architect" },
  { id: "P-17", step: "prepare", level: "system", title: "Requirements Allocation", outcome: "Security and privacy requirements are allocated to the system and its environment.", roles: "Security/Privacy Architect" },
  { id: "P-18", step: "prepare", level: "system", title: "System Registration", outcome: "The system is registered for purposes of management, accountability, and oversight.", roles: "SO" },
  // Categorize
  { id: "C-1", step: "categorize", level: "system", title: "System Description", outcome: "The characteristics of the system are described and documented.", roles: "SO" },
  { id: "C-2", step: "categorize", level: "system", title: "Security Categorization", outcome: "A security categorization of the system is completed.", roles: "SO, Information Owner" },
  { id: "C-3", step: "categorize", level: "system", title: "Security Categorization Review and Approval", outcome: "The categorization is reviewed and approved by the AO or designated representative.", roles: "AO, AODR" },
  // Select
  { id: "S-1", step: "select", level: "system", title: "Control Selection", outcome: "Control baselines necessary to protect the system are selected.", roles: "SO, CCP" },
  { id: "S-2", step: "select", level: "system", title: "Control Tailoring", outcome: "Controls are tailored, producing tailored control baselines.", roles: "SO, CCP" },
  { id: "S-3", step: "select", level: "system", title: "Control Allocation", outcome: "Controls are designated as system-specific, hybrid, or common and allocated to elements.", roles: "Security/Privacy Architect, SO" },
  { id: "S-4", step: "select", level: "system", title: "Documentation of Planned Control Implementations", outcome: "Controls and associated implementation information are documented in security and privacy plans.", roles: "SO, CCP" },
  { id: "S-5", step: "select", level: "system", title: "Continuous Monitoring Strategy — System", outcome: "A continuous monitoring strategy for the system is developed.", roles: "SO, CCP" },
  { id: "S-6", step: "select", level: "system", title: "Plan Review and Approval", outcome: "Security and privacy plans are reviewed and approved by the AO.", roles: "AO, AODR" },
  // Implement
  { id: "I-1", step: "implement", level: "system", title: "Control Implementation", outcome: "Controls specified in the security and privacy plans are implemented.", roles: "SO, CCP" },
  { id: "I-2", step: "implement", level: "system", title: "Update Control Implementation Information", outcome: "Changes to planned implementations are documented; the as-implemented baseline is established.", roles: "SO, CCP" },
  // Assess
  { id: "A-1", step: "assess", level: "system", title: "Assessor Selection", outcome: "An assessor or assessment team is selected with appropriate independence.", roles: "AO, AODR" },
  { id: "A-2", step: "assess", level: "system", title: "Assessment Plan", outcome: "Plans for assessing controls are developed, reviewed, and approved.", roles: "AO, AODR, SCA" },
  { id: "A-3", step: "assess", level: "system", title: "Control Assessments", outcome: "Control assessments are conducted in accordance with the assessment plans.", roles: "SCA" },
  { id: "A-4", step: "assess", level: "system", title: "Assessment Reports", outcome: "Security and privacy assessment reports are completed.", roles: "SCA" },
  { id: "A-5", step: "assess", level: "system", title: "Remediation Actions", outcome: "Remediation actions are taken and controls are reassessed as appropriate.", roles: "SO, CCP, SCA" },
  { id: "A-6", step: "assess", level: "system", title: "Plan of Action and Milestones", outcome: "The plan of action and milestones is prepared based on assessment findings.", roles: "SO, CCP" },
  // Authorize
  { id: "R-1", step: "authorize", level: "system", title: "Authorization Package", outcome: "An authorization package is developed and submitted for an authorization decision.", roles: "SO, CCP, SAOP" },
  { id: "R-2", step: "authorize", level: "system", title: "Risk Analysis and Determination", outcome: "A risk determination is rendered.", roles: "AO, AODR" },
  { id: "R-3", step: "authorize", level: "system", title: "Risk Response", outcome: "Risk responses for determined risks are provided.", roles: "AO, AODR" },
  { id: "R-4", step: "authorize", level: "system", title: "Authorization Decision", outcome: "The authorization for the system or common controls is approved or denied.", roles: "AO" },
  { id: "R-5", step: "authorize", level: "system", title: "Authorization Reporting", outcome: "Authorization decisions, significant vulnerabilities, and risks are reported.", roles: "AO" },
  // Monitor
  { id: "M-1", step: "monitor", level: "system", title: "System and Environment Changes", outcome: "The information system and its environment are monitored for changes that affect posture.", roles: "SO, ISSO" },
  { id: "M-2", step: "monitor", level: "system", title: "Ongoing Assessments", outcome: "Ongoing assessments of control effectiveness are conducted per the ConMon strategy.", roles: "SCA" },
  { id: "M-3", step: "monitor", level: "system", title: "Ongoing Risk Response", outcome: "Output of continuous monitoring is analyzed and responded to.", roles: "AO, SO, CCP" },
  { id: "M-4", step: "monitor", level: "system", title: "Authorization Updates", outcome: "Plans, assessment reports, and POA&Ms are updated based on monitoring.", roles: "SO, CCP" },
  { id: "M-5", step: "monitor", level: "system", title: "Security and Privacy Reporting", outcome: "A process is in place to report the security and privacy posture to the AO.", roles: "SO, CCP, SAOP" },
  { id: "M-6", step: "monitor", level: "system", title: "Ongoing Authorization", outcome: "Authorizing officials conduct ongoing authorizations using monitoring results.", roles: "AO" },
  { id: "M-7", step: "monitor", level: "system", title: "System Disposal", outcome: "A system disposal strategy is developed and implemented as needed.", roles: "SO" },
];

export const TASK_STATUSES = ["Not Started", "In Progress", "Complete", "Not Applicable"] as const;

export const IMPACT = ["Low", "Moderate", "High"] as const;
export type Impact = (typeof IMPACT)[number];
const RANK: Record<string, number> = { Low: 1, Moderate: 2, High: 3 };
export function highWater(...levels: (string | null | undefined)[]): Impact | null {
  let best = 0;
  for (const l of levels) best = Math.max(best, RANK[l ?? ""] ?? 0);
  return best ? (IMPACT[best - 1] as Impact) : null;
}

export const IMPL_STATUSES = ["Planned", "Implemented", "Partially Implemented", "Not Implemented", "Alternative Implementation", "Not Applicable"] as const;
export const CONTROL_TYPES = ["System-Specific", "Hybrid", "Common"] as const;
export const ASSESS_RESULTS = ["Satisfied", "Other Than Satisfied", "Not Applicable"] as const;
export const SYSTEM_TYPES = ["Major Application", "General Support System", "Enclave", "Cloud Service", "Platform IT", "Operational Technology", "Common Control Provider"] as const;
export const LIFECYCLES = ["Initiation", "Development", "Implementation", "Operations & Maintenance", "Disposed"] as const;
export const ASSESSMENT_KINDS = ["Initial", "Annual", "Continuous Monitoring", "Change-Driven", "Reassessment (Remediation)"] as const;
export const ASSESSMENT_STATUSES = ["Planned", "In Progress", "Complete"] as const;
export const SEVERITIES = ["Very Low", "Low", "Moderate", "High", "Very High"] as const;
export const POAM_STATUSES = ["Open", "Ongoing", "Risk Accepted", "Completed", "Closed"] as const;
export const DECISIONS = ["ATO", "ATO with Conditions", "IATT", "DATO"] as const;

// Approval workflows: each stage is approved by any user holding that system role.
export const WORKFLOWS: Record<string, { name: string; task: string; stages: RoleId[]; submitRoles: RoleId[] }> = {
  categorization: { name: "Security Categorization", task: "C-3", stages: ["ISSM", "AO"], submitRoles: ["SO", "ISSO", "ISSM"] },
  ssp: { name: "System Security & Privacy Plan", task: "S-6", stages: ["ISSM", "AO"], submitRoles: ["SO", "ISSO", "ISSM"] },
  sap: { name: "Security Assessment Plan", task: "A-2", stages: ["SCA", "AO"], submitRoles: ["SCA", "ISSM", "SO"] },
  authorization: { name: "Authorization Package", task: "R-1", stages: ["ISSM", "SCA", "AO"], submitRoles: ["SO", "ISSO", "ISSM"] },
};

// Risk matrix: NIST SP 800-30 Rev. 1 Table I-2 (shared with the risk register and eMASS exports).
export function riskLevel(likelihood: string, impact: string): string {
  return riskOf(likelihood, impact) || "Moderate";
}

// Provisional impact levels from SP 800-60 Vol. II Rev. 1 (subset). Verify against the
// current publication and adjust per system; custom types can be added in the UI.
export const INFO_TYPES_SEED: [string, string, string, string, string, string][] = [
  ["C.2.8.1", "Administrative Management", "Management of Government Resources", "Low", "Low", "Low"],
  ["C.2.8.2", "Customer Services", "Services Delivery Support", "Low", "Low", "Low"],
  ["C.2.8.3", "Official Information Dissemination", "Services Delivery Support", "Low", "Low", "Low"],
  ["C.2.8.6", "Help Desk Services", "Management of Government Resources", "Low", "Low", "Low"],
  ["C.2.8.8", "Security Management", "Management of Government Resources", "Moderate", "Moderate", "Low"],
  ["C.2.8.12", "Records Retention", "Management of Government Resources", "Low", "Low", "Low"],
  ["C.3.1.1", "Facilities, Fleet, and Equipment Management", "Administrative Management", "Low", "Low", "Low"],
  ["C.3.1.4", "Help Desk Services", "Administrative Management", "Low", "Low", "Low"],
  ["C.3.2.1", "Budget Formulation", "Financial Management", "Low", "Low", "Low"],
  ["C.3.2.3", "Accounting", "Financial Management", "Low", "Moderate", "Low"],
  ["C.3.2.4", "Payments", "Financial Management", "Low", "Moderate", "Low"],
  ["C.3.2.5", "Collections and Receivables", "Financial Management", "Low", "Moderate", "Low"],
  ["C.3.3.1", "HR Strategy", "Human Resource Management", "Low", "Low", "Low"],
  ["C.3.3.4", "Employee Benefits and Compensation", "Human Resource Management", "Moderate", "Low", "Low"],
  ["C.3.3.7", "Employee Performance Management", "Human Resource Management", "Moderate", "Low", "Low"],
  ["C.3.4.1", "Goods Acquisition", "Supply Chain Management", "Low", "Low", "Low"],
  ["C.3.4.3", "Services Acquisition", "Supply Chain Management", "Low", "Low", "Low"],
  ["C.3.5.1", "System Development", "Information Management", "Low", "Moderate", "Low"],
  ["C.3.5.2", "Lifecycle/Change Management", "Information Management", "Low", "Moderate", "Low"],
  ["C.3.5.3", "System Maintenance", "Information Management", "Low", "Moderate", "Low"],
  ["C.3.5.4", "IT Infrastructure Maintenance", "Information Management", "Low", "Low", "Low"],
  ["C.3.5.5", "Information Security", "Information Management", "Low", "Moderate", "Low"],
  ["C.3.5.6", "Record Retention", "Information Management", "Low", "Low", "Low"],
  ["C.3.5.7", "Information Management", "Information Management", "Low", "Low", "Low"],
  ["C.3.5.8", "System and Network Monitoring", "Information Management", "Moderate", "Moderate", "Low"],
  ["D.1.1", "Strategic National and Theater Defense", "Defense and National Security", "High", "High", "High"],
  ["D.10.1", "Disaster Monitoring and Prediction", "Disaster Management", "Low", "High", "High"],
  ["D.13.1", "Health Care Administration", "Health", "Moderate", "Moderate", "Low"],
  ["D.14.1", "Access to Healthcare", "Health", "Low", "Moderate", "Low"],
  ["D.16.3", "Criminal Investigation and Surveillance", "Law Enforcement", "Moderate", "Moderate", "Moderate"],
  ["D.17.1", "Judicial Hearings", "Litigation and Judicial Activities", "Moderate", "Low", "Low"],
  ["D.20.1", "Elementary, Secondary, and Vocational Education", "Education", "Low", "Low", "Low"],
  ["PII", "Personally Identifiable Information (organization-defined)", "Privacy", "Moderate", "Moderate", "Low"],
  ["CUI", "Controlled Unclassified Information (organization-defined)", "Information Protection", "Moderate", "Moderate", "Low"],
];

export function daysUntil(date: string | null | undefined): number | null {
  if (!date) return null;
  const d = new Date(date + (date.length === 10 ? "T00:00:00" : ""));
  return Math.ceil((d.getTime() - Date.now()) / 86400000);
}
