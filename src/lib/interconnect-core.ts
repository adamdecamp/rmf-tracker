// System interconnections and their agreements (ISA, MOU/MOA, SLA and others).
// Pure logic: agreement status, CA-3 result and CSV rows. No database access.
// Sources: NIST SP 800-47 Rev. 1 (Managing the Security of Information Exchanges, 2021), SP 800-53 CA-3,
// DoDI 8510.01 (interconnections between DoD systems with different AOs need a documented agreement).

export const AGREEMENTS = ["ISA", "MOU / MOA", "ISA and MOU / MOA", "SLA", "Information exchange agreement", "Data use agreement", "Other agreement", "None"] as const;
export const STATUSES = ["Planned", "Active", "Disconnected"] as const;
export const DIRECTIONS = ["Bidirectional", "Outbound", "Inbound"] as const;
export const METHODS = ["Site-to-site VPN (IPsec)", "TLS over DISN", "TLS over the Internet", "Dedicated circuit", "API / web service", "SFTP / file transfer", "Cross-domain solution", "Shared database", "Other"] as const;
export const PARTNER_ATO = ["Authorized (ATO)", "Authorized with conditions", "Interim (IATT)", "Not authorized", "Commercial / FedRAMP", "Unknown"] as const;
export const IMPACTS = ["", "Low", "Moderate", "High"] as const;
export const CLASSIFICATIONS = ["Unclassified", "CUI", "Secret", "Top Secret"] as const;

/** SP 800-47 Rev. 1: review agreements at least annually; many components re-sign every three years. */
export const REVIEW_DAYS = 365;
export const EXPIRING_DAYS = 90;
export const DEFAULT_TERM_YEARS = 3;

export type Interconnection = {
  id: number; name: string; partner_system: string; partner_org: string; partner_system_id: number | null;
  partner_poc: string; partner_ato: string; partner_ato_expiration: string | null; partner_impact: string;
  direction: string; method: string; data_types: string; classification: string; ports: string; pii_shared: number; cds: number;
  /** The cross-domain solution (product and version) and whether it is on the NCDSMO Baseline List. */
  cds_product: string; cds_baseline: string;
  security_controls: string; agreement_type: string; agreement_ref: string; artifact_id: number | null;
  signed_date: string | null; expiration_date: string | null; last_review: string | null; local_signatory: string; partner_signatory: string;
  status: string; notes: string;
};
export type IcDraft = Omit<Interconnection, "id">;

/** NCDSMO Baseline List status of a cross-domain solution (DoDI 8540.01). */
export const CDS_BASELINE = ["On the Baseline List", "Not on the list, with an approved exception", "Not on the list"] as const;

export type IcState = "Current" | "Review due" | "Expiring" | "Expired" | "Unsigned" | "No agreement" | "Disconnected";
export type IcCheck = { state: IcState; issues: string[]; partnerIssue: string | null; due: string | null };

const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
export function addDays(d: string, n: number) { return new Date(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10); }

/** A port or range named in an interconnection's free-text ports field, with its protocol when the text gives one. */
export type PortRef = { protocol: string | null; lo: number; hi: number };

/**
 * The ports named in text such as "TCP/636 LDAPS", "443/tcp, 8443" or "UDP 500-501". Numbers inside words or versions
 * ("SNMPv3", "TLS 1.2", "X.509"), dates and times, and port 0 are not ports.
 */
export function portsIn(text: string): PortRef[] {
  const out: PortRef[] = [];
  // Dates and times ("2025-01-01", "10:30") are not port numbers or ranges.
  text = text.replace(/\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|(?<![\w.:])\d{1,2}:\d{2}(?::\d{2})?(?![\w.:])/g, " ");
  for (const m of text.matchAll(/(?:\b(tcp|udp|sctp)\s*[/:]?\s*)?(?<![\w.])(\d{1,5})(?:\s*[-–]\s*(\d{1,5}))?(?![\w.])(?:\s*\/\s*(tcp|udp|sctp)\b)?/gi)) {
    const lo = Number(m[2]), hi = Number(m[3] ?? m[2]);
    if (lo < 1 || hi > 65535 || lo > hi) continue;
    const p = (m[1] ?? m[4] ?? "").toUpperCase();
    out.push({ protocol: p || null, lo, hi });
  }
  return out;
}

export const portRefText = (r: PortRef) => `${r.protocol ? `${r.protocol} ` : ""}${r.lo === r.hi ? r.lo : `${r.lo}-${r.hi}`}`;

/** The ports an interconnection names that no PPSM registry entry in use covers (DoDI 8551.01). */
export function unregisteredPorts(text: string, registry: { port_low: number; port_high: number; protocol: string; status: string }[]): PortRef[] {
  const live = registry.filter((e) => e.status !== "Removed" && ["TCP", "UDP", "SCTP"].includes(e.protocol.toUpperCase()));
  return portsIn(text).filter((r) => !live.some((e) => (!r.protocol || e.protocol.toUpperCase() === r.protocol) && e.port_low <= r.lo && e.port_high >= r.hi));
}

/** What the rest of the system's record says, for checks that compare a connection with it. */
export type IcContext = {
  /** The system's PPSM registry; ports are checked only when it has entries in use. */
  registry?: { port_low: number; port_high: number; protocol: string; status: string }[];
  /** The highest classification the registration profile says the system processes ("" when not recorded). */
  classification?: string;
  /** The privacy threshold analysis finds the system handles no PII. */
  ptaNoPii?: boolean;
};

/** Agreement status of one interconnection on a given day, and where it disagrees with the rest of the system's record. */
const CLASS_RANK: Record<string, number> = { Unclassified: 0, CUI: 1, Confidential: 2, Secret: 3, "Top Secret": 4 };

export function checkInterconnection(c: Interconnection, today: string, ctx: IcContext = {}): IcCheck {
  const registry = ctx.registry ?? [], systemClassification = ctx.classification ?? "";
  if (c.status === "Disconnected") return { state: "Disconnected", issues: [], partnerIssue: null, due: null };
  const issues: string[] = [];
  let state: IcState = "Current";
  let due: string | null = null;
  if (!c.agreement_type || c.agreement_type === "None") { state = "No agreement"; issues.push("No interconnection agreement (ISA, MOU/MOA or equivalent) is recorded."); }
  else if (!c.signed_date) { state = "Unsigned"; issues.push(`The ${c.agreement_type} is not signed.`); }
  else if (c.expiration_date && c.expiration_date < today) { state = "Expired"; issues.push(`The ${c.agreement_type} expired ${c.expiration_date}.`); }
  else {
    const reviewed = [c.last_review, c.signed_date].filter(Boolean).sort().pop()!;
    due = addDays(reviewed, REVIEW_DAYS);
    if (c.expiration_date && (!due || c.expiration_date < due)) due = c.expiration_date;
    if (c.expiration_date && days(today, c.expiration_date) <= EXPIRING_DAYS) { state = "Expiring"; issues.push(`The ${c.agreement_type} expires ${c.expiration_date}; start renewal.`); }
    else if (addDays(reviewed, REVIEW_DAYS) < today) { state = "Review due"; issues.push(`Annual review was due ${addDays(reviewed, REVIEW_DAYS)} (last ${c.last_review ? "reviewed" : "signed"} ${reviewed}).`); }
  }
  let partnerIssue: string | null = null;
  if (c.partner_ato === "Not authorized") partnerIssue = "The partner system has no authorization.";
  else if (c.partner_ato_expiration && c.partner_ato_expiration < today && !c.partner_ato.startsWith("Commercial")) partnerIssue = `The partner system's authorization expired ${c.partner_ato_expiration}.`;
  else if (!c.partner_ato || c.partner_ato === "Unknown") partnerIssue = "The partner system's authorization status is unknown.";
  // Not yet a problem with the connection, but worth knowing before it becomes one.
  if (!partnerIssue && c.partner_ato_expiration && !c.partner_ato.startsWith("Commercial") && days(today, c.partner_ato_expiration) <= EXPIRING_DAYS)
    issues.push(`The partner system's authorization ends ${c.partner_ato_expiration}, in ${days(today, c.partner_ato_expiration)} day${days(today, c.partner_ato_expiration) === 1 ? "" : "s"}.`);
  if (c.cds && c.method !== "Cross-domain solution") issues.push("Crosses security domains but the method is not a cross-domain solution.");
  if (c.cds || c.method === "Cross-domain solution") {
    if (!c.cds_product.trim()) issues.push("Name the cross-domain solution and its version.");
    if (!c.cds_baseline) issues.push("Record whether the cross-domain solution is on the NCDSMO Baseline List (DoDI 8540.01).");
    else if (c.cds_baseline === "Not on the list") issues.push("The cross-domain solution is not on the NCDSMO Baseline List: it needs an approved exception, or a solution from the list (DoDI 8540.01).");
  }
  // A connection cannot carry data above the classification the system itself is registered to process (P-18).
  if (systemClassification in CLASS_RANK && (CLASS_RANK[c.classification] ?? 0) > (CLASS_RANK[systemClassification] ?? 0))
    issues.push(`Carries ${c.classification} data, but the system is registered to process at most ${systemClassification}.`);
  if (c.pii_shared && ctx.ptaNoPii) issues.push("Shares PII, but the privacy threshold analysis finds the system handles none; revisit the PTA (RA-8, PT-2).");
  if (registry.some((e) => e.status !== "Removed")) {
    const gaps = unregisteredPorts(c.ports, registry);
    if (gaps.length) issues.push(`${gaps.length === 1 ? "Port" : "Ports"} ${gaps.map(portRefText).join(", ")} ${gaps.length === 1 ? "crosses" : "cross"} this connection but ${gaps.length === 1 ? "is" : "are"} not in the PPSM registry (DoDI 8551.01).`);
  }
  return { state, issues, partnerIssue, due };
}

/** True when the connection needs action: a missing, unsigned or lapsed agreement, an overdue review, or an unauthorized partner. */
export const needsAction = (k: IcCheck) => (k.state !== "Current" && k.state !== "Disconnected") || !!k.partnerIssue;

export type IcResult = { control: "ca-3"; result: "Satisfied" | "Other Than Satisfied"; evidence: string; finding: string; severity: "Low" | "Moderate" | "High" | null };

/** CA-3 (Information exchange) from the interconnection register. Planned connections are listed but not judged; null when there is nothing active. */
export function interconnectControlResult(list: Interconnection[], today: string): IcResult | null {
  const active = list.filter((c) => c.status === "Active");
  if (!active.length) return null;
  const checks = active.map((c) => ({ c, k: checkInterconnection(c, today) }));
  const bad = checks.filter(({ k }) => k.issues.length || k.partnerIssue);
  const covered = checks.filter(({ k }) => k.state === "Current" || k.state === "Expiring" || k.state === "Review due").length;
  const lines = bad.map(({ c, k }) => `${c.name} (${c.partner_system || c.partner_org}): ${[...k.issues, k.partnerIssue].filter(Boolean).join(" ")}`);
  const hard = bad.some(({ k }) => k.state === "No agreement" || k.state === "Expired" || k.state === "Unsigned");
  return {
    control: "ca-3",
    result: bad.length ? "Other Than Satisfied" : "Satisfied",
    evidence: `${active.length} active interconnection(s); ${covered} covered by a signed, unexpired agreement.${list.length > active.length ? ` ${list.filter((c) => c.status === "Planned").length} planned, ${list.filter((c) => c.status === "Disconnected").length} disconnected.` : ""}`,
    finding: lines.join("\n"),
    severity: bad.length ? (hard && active.some((c) => c.pii_shared || c.classification !== "Unclassified") ? "High" : hard ? "Moderate" : "Low") : null,
  };
}

export const IC_CSV_HEAD = ["Name", "Partner System", "Partner Organization", "Partner POC", "Partner Authorization", "Partner ATO Expiration", "Partner Impact", "Direction", "Connection Method", "Data Types", "Classification", "Ports / Protocols", "PII Shared", "Cross-Domain", "Cross-Domain Solution", "NCDSMO Baseline List", "Security Controls", "Agreement Type", "Agreement Reference", "Signed", "Expires", "Last Review", "Local Signatory", "Partner Signatory", "Status", "Agreement Status", "Issues", "Notes"];
export function icCsvRow(c: Interconnection, k: IcCheck): (string | number)[] {
  return [c.name, c.partner_system, c.partner_org, c.partner_poc, c.partner_ato, c.partner_ato_expiration ?? "", c.partner_impact, c.direction, c.method, c.data_types, c.classification, c.ports,
    c.pii_shared ? "Yes" : "No", c.cds ? "Yes" : "No", c.cds_product, c.cds_baseline, c.security_controls, c.agreement_type, c.agreement_ref, c.signed_date ?? "", c.expiration_date ?? "", c.last_review ?? "",
    c.local_signatory, c.partner_signatory, c.status, k.state, [...k.issues, k.partnerIssue].filter(Boolean).join(" "), c.notes];
}

type AgreementTerms = Pick<Interconnection, "agreement_type" | "agreement_ref" | "signed_date" | "expiration_date">;

/**
 * Where the partner system's own record of the same connection disagrees with this one about the agreement: its type,
 * reference, signing date or expiry. Both sides keep the same agreement on file, so a difference means one record is stale.
 */
export function partnerRecordDiffers(mine: AgreementTerms, theirs: AgreementTerms & { system: string }): string[] {
  const out: string[] = [];
  const norm = (v: string | null) => (v ?? "").trim().toLowerCase();
  const say = (what: string, a: string | null, b: string | null) =>
    out.push(`${theirs.system} records the ${what} as ${b || "not recorded"}; this record says ${a || "not recorded"}.`);
  if (norm(mine.agreement_type) !== norm(theirs.agreement_type)) say("agreement", mine.agreement_type, theirs.agreement_type);
  if (norm(mine.agreement_ref) && norm(theirs.agreement_ref) && norm(mine.agreement_ref) !== norm(theirs.agreement_ref)) say("agreement reference", mine.agreement_ref, theirs.agreement_ref);
  if ((mine.signed_date ?? "") !== (theirs.signed_date ?? "")) say("signing date", mine.signed_date, theirs.signed_date);
  if ((mine.expiration_date ?? "") !== (theirs.expiration_date ?? "")) say("expiry", mine.expiration_date, theirs.expiration_date);
  return out;
}
