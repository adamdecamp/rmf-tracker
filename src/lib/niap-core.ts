// IA and IA-enabled products and their NIAP evaluation (SA-4(7)). CNSSP 11 limits the commercial IA and IA-enabled
// products used on national security systems to those evaluated against a NIAP-approved protection profile, and DoDI
// 8500.01 applies the same policy to DoD systems. Where no protection profile exists for a product's technology, a
// product that relies on cryptography must use FIPS-validated or NSA-approved cryptography (SA-4(7)(b)). Pure.
import type { Reminder } from "./reminder-core.ts";
import { componentsByName, matchComponent } from "./component-match-core.ts";

export const IA_ROLES = ["IA product", "IA-enabled product"] as const;
export const NIAP_STATUSES = ["Evaluated", "In evaluation", "Not evaluated", "No protection profile"] as const;
/** Technology types as NIAP groups its protection profiles, offered as suggestions (the field is free text). */
export const TECH_SUGGESTIONS = ["Firewall", "Network device", "VPN gateway", "VPN client", "Intrusion prevention", "Wireless LAN", "Mobile device", "Mobile device management",
  "Operating system", "Application software", "Encrypted storage", "Full drive encryption", "Virtualization", "Certificate authority", "Peripheral sharing switch", "Endpoint protection"] as const;

export type IaProduct = {
  component_id: number; role: string; technology: string; niap: string; pcl_id: string; pp: string;
  maintenance_date: string | null; waiver: string; waiver_expires: string | null; notes: string;
};

export type IaState = "Evaluated" | "Maintenance lapsed" | "In evaluation" | "Not evaluated" | "Waived" | "Validated crypto" | "Crypto not validated" | "No protection profile" | "Waiver expired" | "Not recorded";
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
    if (p.waiver.trim() && p.waiver_expires && p.waiver_expires < today) return { state: "Waiver expired", ok: false, problems: [`The waiver ended ${p.waiver_expires}: renew it, or replace the product (SA-4(7)(a); CNSSP 11).`] };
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
  "Waiver", "Waiver Expires", "Where It Stands", "Problems", "Notes"];
export function iaCsvRow(p: IaProduct & { name: string; kind: string; vendor: string; model: string; version: string }, k: IaCheck): string[] {
  return [p.name, p.kind, p.vendor, p.model || p.version, p.role, p.technology, p.niap || "Not recorded", p.pcl_id, p.pp, p.maintenance_date ?? "", p.waiver, p.waiver_expires ?? "", k.state, k.problems.join(" "), p.notes];
}

/** A NIAP status from a spreadsheet's words, or "" when it doesn't say. */
export function niapOf(v: string): string {
  const s = v.trim().toLowerCase();
  const exact = (NIAP_STATUSES as readonly string[]).find((x) => x.toLowerCase() === s);
  if (exact) return exact;
  if (/^(no pp|no protection profile|none)$/.test(s)) return "No protection profile";
  if (/pending|in progress|in evaluation|evaluating/.test(s)) return "In evaluation";
  if (/^not evaluated|^no$|not on (the )?pcl/.test(s)) return "Not evaluated";
  if (/^(yes|evaluated|on (the )?pcl|pcl)$/.test(s)) return "Evaluated";
  return "";
}

/**
 * IA products from a spreadsheet (the list's own CSV, or the same columns). The component is matched by name in the
 * system's inventory and is required; a row naming a component not in the inventory is reported.
 */
export function iaFromRows(rows: string[][], components: { id: number; name: string }[], isoDate: (v: string) => string | null): { items: IaProduct[]; errors: string[]; present: (keyof IaProduct)[] } {
  const [head, ...body] = rows;
  if (!head) return { items: [], errors: ["The file is empty."], present: [] };
  const h = head.map((x) => (x ?? "").trim().toLowerCase());
  const col = (...res: RegExp[]) => { for (const re of res) { const i = h.findIndex((x) => re.test(x)); if (i >= 0) return i; } return -1; };
  const c = { comp: col(/^(component|product|name|asset)$/, /component|product/), role: col(/^role$/), tech: col(/technology|type/), niap: col(/niap/, /status/),
    pcl: col(/pcl|validation id/), pp: col(/protection profile|^pp$/), maint: col(/maintenance/), waiver: col(/^waiver$/, /^(waiver|exception)(?! expir)/), wexp: col(/expir/), notes: col(/^notes?$/) };
  if (c.comp < 0) return { items: [], errors: ['Need a "Component" column naming the inventory component.'], present: [] };
  // The fields the file has a column for: an update leaves the others as they are.
  const present = ([["role", c.role], ["technology", c.tech], ["niap", c.niap], ["pcl_id", c.pcl], ["pp", c.pp], ["maintenance_date", c.maint], ["waiver", c.waiver], ["waiver_expires", c.wexp], ["notes", c.notes]] as const).filter(([, i]) => i >= 0).map(([k]) => k as keyof IaProduct);
  const byName = componentsByName(components);
  const items: IaProduct[] = [], errors: string[] = [], seen = new Set<number>();
  body.forEach((r, i) => {
    const g = (k: number, max = 300) => (k < 0 ? "" : (r[k] ?? "").trim().slice(0, max));
    const row = i + 2, name = g(c.comp);
    if (!name) return;
    const hit = matchComponent(byName, name);
    if ("why" in hit) { errors.push(hit.why === "ambiguous" ? `Row ${row}: "${name}" matches more than one component in the inventory; rename one of them first.` : `Row ${row}: "${name}" is not in the inventory.`); return; }
    const id = hit.id;
    if (seen.has(id)) { errors.push(`Row ${row}: "${name}" is listed twice.`); return; }
    let maintenance_date: string | null = null, waiver_expires: string | null = null;
    try { waiver_expires = isoDate(g(c.wexp)); } catch { errors.push(`Row ${row}: the waiver expiry isn't a date.`); return; }
    try { maintenance_date = isoDate(g(c.maint)); } catch { errors.push(`Row ${row}: the maintenance date isn't a date.`); return; }
    seen.add(id);
    const role = (IA_ROLES as readonly string[]).find((x) => x.toLowerCase() === g(c.role).toLowerCase()) ?? (/enabled/i.test(g(c.role)) ? "IA-enabled product" : "IA product");
    items.push({ component_id: id, role, technology: g(c.tech, 200), niap: niapOf(g(c.niap)), pcl_id: g(c.pcl, 100), pp: g(c.pp), maintenance_date, waiver: g(c.waiver, 1000), waiver_expires, notes: g(c.notes, 4000) });
  });
  return { items, errors, present };
}

/** How long before a PCL listing's assurance maintenance date the digests mention it. */
export const IA_LEAD_DAYS = 60;

/** Digest reminders: evaluated products whose NIAP listing reaches, or has passed, its assurance maintenance date. */
export function iaReminders(s: { id: number; name: string }, list: (IaProduct & { name: string })[], today: string): Reminder[] {
  const out: Reminder[] = [];
  for (const p of list) {
    // A waiver for a product not evaluated, ending within the lead time or already ended.
    if (p.niap === "Not evaluated" && p.waiver.trim() && p.waiver_expires) {
      const w = Math.round((Date.parse(p.waiver_expires + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86_400_000);
      if (w <= IA_LEAD_DAYS) out.push({ system_id: s.id, system: s.name, kind: "IA product", urgency: w < 0 ? "Overdue" : "Due soon", due: p.waiver_expires, roles: ["ISSO", "ISSM"],
        path: "/systems/" + s.id + "/inventory/niap?edit=" + p.component_id + "#ia-form",
        title: w < 0 ? p.name + ": its waiver for not being NIAP-evaluated ended " + p.waiver_expires + "." : p.name + ": its waiver for not being NIAP-evaluated ends " + p.waiver_expires + "." });
    }
    if (p.niap !== "Evaluated" || !p.maintenance_date) continue;
    const left = Math.round((Date.parse(`${p.maintenance_date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
    if (left > IA_LEAD_DAYS) continue;
    out.push({ system_id: s.id, system: s.name, kind: "IA product", urgency: left < 0 ? "Overdue" : "Due soon", due: p.maintenance_date, roles: ["ISSO", "ISSM"],
      path: `/systems/${s.id}/inventory/niap?edit=${p.component_id}#ia-form`,
      title: left < 0 ? `${p.name}: its NIAP listing passed its assurance maintenance date (${p.maintenance_date}); check whether NIAP archived it (SA-4(7)).`
        : `${p.name}: its NIAP listing reaches its assurance maintenance date on ${p.maintenance_date}.` });
  }
  return out;
}

/** Whether an inventory item looks like an IA or IA-enabled product from its type, name, vendor or model (a hint to list it, not a finding). */
export const looksLikeIa = (c: { name: string; component_type?: string; vendor?: string; model?: string }) =>
  /firewall|\bvpn\b|\bids\b|\bips\b|intrusion|\bwaf\b|proxy|router|\bswitch\b|gateway|\butm\b|load balancer|\bhsm\b|\bpki\b|certificate authority|cross.?domain|\bmdm\b|endpoint (protection|security)|antivirus|\bedr\b/i.test([c.name, c.component_type ?? "", c.vendor ?? "", c.model ?? ""].join(" "));
