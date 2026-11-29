// IA and IA-enabled products and their NIAP evaluation (SA-4(7)). CNSSP 11 limits the commercial IA and IA-enabled
// products used on national security systems to those evaluated against a NIAP-approved protection profile, and DoDI
// 8500.01 applies the same policy to DoD systems. Where no protection profile exists for a product's technology, a
// product that relies on cryptography must use FIPS-validated or NSA-approved cryptography (SA-4(7)(b)). Pure.

export const IA_ROLES = ["IA product", "IA-enabled product"] as const;
export const NIAP_STATUSES = ["Evaluated", "In evaluation", "Not evaluated", "No protection profile"] as const;
/** Technology types as NIAP groups its protection profiles, offered as suggestions (the field is free text). */
export const TECH_SUGGESTIONS = ["Firewall", "Network device", "VPN gateway", "VPN client", "Intrusion prevention", "Wireless LAN", "Mobile device", "Mobile device management",
  "Operating system", "Application software", "Encrypted storage", "Full drive encryption", "Virtualization", "Certificate authority", "Peripheral sharing switch", "Endpoint protection"] as const;

export type IaProduct = {
  component_id: number; role: string; technology: string; niap: string; pcl_id: string; pp: string;
  maintenance_date: string | null; waiver: string; notes: string;
};

export type IaState = "Evaluated" | "Maintenance lapsed" | "In evaluation" | "Not evaluated" | "Waived" | "Validated crypto" | "Crypto not validated" | "No protection profile" | "Not recorded";
export type IaCheck = { state: IaState; ok: boolean; problems: string[] };

/**
 * Where one product stands. `crypto` is whether the cryptography recorded for its component is FIPS-validated or
 * NSA-approved: true, false, or null when none is recorded.
 */
export function checkIaProduct(p: IaProduct, today: string, crypto: boolean | null): IaCheck {
  if (!p.niap) return { state: "Not recorded", ok: false, problems: ["Record whether it is on the NIAP Product Compliant List (SA-4(7))."] };
  if (p.niap === "Evaluated") {
    const problems: string[] = [];
    if (!p.pcl_id.trim()) problems.push("Record its Product Compliant List entry (the NIAP validation ID).");
    if (p.maintenance_date && p.maintenance_date < today) {
      problems.push(`Past its assurance maintenance date (${p.maintenance_date}): check whether NIAP has archived the listing, and whether this version is the one evaluated.`);
      return { state: "Maintenance lapsed", ok: false, problems };
    }
    return { state: "Evaluated", ok: !problems.length, problems };
  }
  if (p.niap === "In evaluation") return { state: "In evaluation", ok: false, problems: ["In evaluation, not yet on the Product Compliant List."] };
  if (p.niap === "Not evaluated") {
    if (p.waiver.trim()) return { state: "Waived", ok: true, problems: [] };
    return { state: "Not evaluated", ok: false, problems: ["Not NIAP-evaluated though a protection profile exists for its technology: replace it, or record the waiver or risk acceptance (SA-4(7)(a); CNSSP 11)."] };
  }
  // No protection profile for the technology: its cryptography must be validated (SA-4(7)(b)).
  if (crypto === true) return { state: "Validated crypto", ok: true, problems: [] };
  if (crypto === false) return { state: "Crypto not validated", ok: false, problems: ["No protection profile exists for its technology, so its cryptography must be FIPS-validated or NSA-approved (SA-4(7)(b)); what the cryptographic inventory records for it is not."] };
  return { state: "No protection profile", ok: false, problems: ["No protection profile exists for its technology: record the cryptographic module it relies on in the cryptographic inventory, which must be FIPS-validated or NSA-approved (SA-4(7)(b))."] };
}

export function iaSummary(checks: IaCheck[]) {
  return {
    total: checks.length,
    ok: checks.filter((c) => c.ok).length,
    evaluated: checks.filter((c) => c.state === "Evaluated" || c.state === "Maintenance lapsed").length,
    attention: checks.filter((c) => !c.ok).length,
    notEvaluated: checks.filter((c) => c.state === "Not evaluated").length,
  };
}

/**
 * SA-4(7) as the IA product list shows it: Satisfied when every product is evaluated (and current), covered by a waiver,
 * or, without a protection profile, uses validated cryptography; Other Than Satisfied otherwise; null with no products.
 */
export function iaControlResult(checks: IaCheck[]): { result: "Satisfied" | "Other Than Satisfied"; evidence: string } | null {
  if (!checks.length) return null;
  const bad = checks.filter((c) => !c.ok);
  return {
    result: bad.length ? "Other Than Satisfied" : "Satisfied",
    evidence: `${checks.length} IA or IA-enabled product(s) recorded: ${checks.filter((c) => c.state === "Evaluated").length} NIAP-evaluated, ${checks.filter((c) => c.state === "Waived").length} under a waiver, ${checks.filter((c) => c.state === "Validated crypto").length} without a protection profile using validated cryptography${bad.length ? `; ${bad.length} not meeting SA-4(7)` : ""}.`,
  };
}

export const IA_CSV_HEAD = ["Component", "Kind", "Vendor", "Model or Version", "Role", "Technology", "NIAP Status", "PCL Entry", "Protection Profile", "Assurance Maintenance Date",
  "Waiver", "Where It Stands", "Problems", "Notes"];
export function iaCsvRow(p: IaProduct & { name: string; kind: string; vendor: string; model: string; version: string }, k: IaCheck): string[] {
  return [p.name, p.kind, p.vendor, p.model || p.version, p.role, p.technology, p.niap || "Not recorded", p.pcl_id, p.pp, p.maintenance_date ?? "", p.waiver, k.state, k.problems.join(" "), p.notes];
}
