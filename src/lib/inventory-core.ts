// Hardware and software inventory (CM-8) with end-of-life tracking (SA-22). Pure functions.

import { errorMessage } from "./guards-core.ts";

export const KINDS = ["Hardware", "Software", "Service", "Interconnection", "Data store"] as const;
/** Suggestions from eMASS baseline examples; free text so Component vocabularies fit. */
export const APPROVAL = ["Approved - DISA UC APL", "Approved - FIPS 140-2", "Approved - FIPS 140-3", "Approved - NIAP CCEVS", "Approved - NSA CSfC", "Approved - Component list", "In Progress", "Unapproved"];
export const HW_TYPES = ["Server", "Workstation", "Laptop", "Virtual machine", "Network switch", "Router", "Firewall", "IDS/IPS", "Storage", "Printer/MFD", "Mobile device", "Appliance", "Other"];
export const SW_TYPES = ["Operating system", "COTS Application", "GOTS Application", "Open source", "Database", "Firmware", "Custom", "Other"];

export type Component = {
  id: number; name: string; kind: string; vendor: string; version: string; location: string; ip_or_fqdn: string; notes: string;
  component_type: string; model: string; serial: string; os: string; approval_status: string; approval_date: string | null;
  eol_date: string | null; extended_eol_date: string | null; eol_source: string; support_note: string; software_type: string; license: string;
  public_facing: number; virtual_asset: number; critical_asset: number; source: string;
};
export type ComponentDraft = Omit<Component, "id">;

/* ---------- end-of-life reference ---------- */

/**
 * Vendor end-of-support dates for common platforms (last date of extended or maintenance support, not paid
 * extensions such as Microsoft ESU or RHEL ELS). A starting point only: record the date the vendor or your
 * support contract gives, which always wins over this table.
 */
export const EOL_REF: { re: RegExp; product: string; eol: string }[] = [
  { re: /windows server 2008(?!.*r2)/i, product: "Windows Server 2008", eol: "2020-01-14" },
  { re: /windows server 2008 r2/i, product: "Windows Server 2008 R2", eol: "2020-01-14" },
  { re: /windows server 2012(?!.*r2)/i, product: "Windows Server 2012", eol: "2023-10-10" },
  { re: /windows server 2012 r2/i, product: "Windows Server 2012 R2", eol: "2023-10-10" },
  { re: /windows server 2016/i, product: "Windows Server 2016", eol: "2027-01-12" },
  { re: /windows server 2019/i, product: "Windows Server 2019", eol: "2029-01-09" },
  { re: /windows server 2022/i, product: "Windows Server 2022", eol: "2031-10-14" },
  { re: /windows 7\b/i, product: "Windows 7", eol: "2020-01-14" },
  { re: /windows 8\.1/i, product: "Windows 8.1", eol: "2023-01-10" },
  { re: /windows 10(?!.*(ltsc|ltsb|enterprise 20))/i, product: "Windows 10 (22H2)", eol: "2025-10-14" },
  { re: /sql server 2012/i, product: "SQL Server 2012", eol: "2022-07-12" },
  { re: /sql server 2014/i, product: "SQL Server 2014", eol: "2024-07-09" },
  { re: /sql server 2016/i, product: "SQL Server 2016", eol: "2026-07-14" },
  { re: /sql server 2017/i, product: "SQL Server 2017", eol: "2027-10-12" },
  { re: /sql server 2019/i, product: "SQL Server 2019", eol: "2030-01-08" },
  { re: /exchange server 2016|exchange 2016/i, product: "Exchange Server 2016", eol: "2025-10-14" },
  { re: /exchange server 2019|exchange 2019/i, product: "Exchange Server 2019", eol: "2025-10-14" },
  { re: /office (professional )?(plus )?2016/i, product: "Office 2016", eol: "2025-10-14" },
  { re: /office (professional )?(plus )?2019/i, product: "Office 2019", eol: "2025-10-14" },
  { re: /(red hat enterprise linux|rhel)[^\d]*6(\.|\b)/i, product: "RHEL 6", eol: "2020-11-30" },
  { re: /(red hat enterprise linux|rhel)[^\d]*7(\.|\b)/i, product: "RHEL 7", eol: "2024-06-30" },
  { re: /(red hat enterprise linux|rhel)[^\d]*8(\.|\b)/i, product: "RHEL 8", eol: "2029-05-31" },
  { re: /(red hat enterprise linux|rhel)[^\d]*9(\.|\b)/i, product: "RHEL 9", eol: "2032-05-31" },
  { re: /centos( linux)?[^\d]*7(\.|\b)/i, product: "CentOS Linux 7", eol: "2024-06-30" },
  { re: /centos( linux)?[^\d]*8(\.|\b)/i, product: "CentOS Linux 8", eol: "2021-12-31" },
];
export const EOL_REF_AS_OF = "2026-11";

/** Reference end-of-support for a component, from its OS field, then vendor, name and version. */
export function eolLookup(c: Pick<Component, "os" | "vendor" | "name" | "version">) {
  for (const text of [c.os, `${c.vendor} ${c.name} ${c.version}`]) {
    if (!text.trim()) continue;
    const hit = EOL_REF.find((r) => r.re.test(text));
    if (hit) return { product: hit.product, eol: hit.eol };
  }
  return null;
}

export type EolStatus = "Unsupported" | "Exception" | "Ending soon" | "Supported" | "Unknown";
export const EOL_SOON_DAYS = 365;

/** Past end of support is Unsupported unless an extended support date covers today or a support note documents an exception. */
export function eolStatus(c: Pick<Component, "eol_date" | "extended_eol_date" | "support_note">, today: string): EolStatus {
  if (!c.eol_date) return "Unknown";
  if (c.eol_date < today) {
    if ((c.extended_eol_date && c.extended_eol_date >= today) || c.support_note.trim()) return "Exception";
    return "Unsupported";
  }
  const days = (Date.parse(c.eol_date) - Date.parse(today)) / 86_400_000;
  return days <= EOL_SOON_DAYS ? "Ending soon" : "Supported";
}

/** Nessus "unsupported / end of life" plugins (Tenable's SEoL checks and older "Unsupported …" plugins). */
export const isSeolPlugin = (name: string) => /\b(unsupported|end[- ]of[- ](life|support)|SEoL|no longer supported)\b/i.test(name);

/* ---------- inventory vs. scans ---------- */

export type HostRef = { key: string; ip: string; fqdn: string; netbios: string; name: string; os: string; component_id: number | null };

const low = (s: string) => s.trim().toLowerCase();
/** Does this component stand for the scanned host? Linked by import, or by name / IP / FQDN, with short names matching FQDNs. */
export function componentMatches(c: Pick<Component, "id" | "name" | "ip_or_fqdn">, h: HostRef) {
  if (h.component_id === c.id) return true;
  const ids = [h.key, h.ip, h.fqdn, h.netbios, h.name].map(low).filter(Boolean);
  const mine = [c.name, c.ip_or_fqdn].map(low).filter(Boolean);
  return mine.some((m) => ids.some((i) => i === m || i.startsWith(`${m}.`) || m.startsWith(`${i}.`)));
}

/** Scanned hosts not in the inventory. Only Hardware components count. */
export const unmanagedHosts = <H extends HostRef>(comps: Pick<Component, "id" | "name" | "ip_or_fqdn" | "kind">[], hosts: H[]) =>
  hosts.filter((h) => !comps.some((c) => c.kind === "Hardware" && componentMatches(c, h)));

export function inventoryControlResults(input: {
  comps: Component[]; hosts: HostRef[]; seol: { host: string; plugin: string }[]; today: string;
}) {
  const { comps, hosts, seol, today } = input;
  const hw = comps.filter((c) => c.kind === "Hardware"), sw = comps.filter((c) => c.kind === "Software");
  const unmanaged = unmanagedHosts(comps, hosts);
  const st = comps.map((c) => ({ c, s: eolStatus(c, today) }));
  const unsupported = st.filter((x) => x.s === "Unsupported"), exception = st.filter((x) => x.s === "Exception");
  const unknown = st.filter((x) => x.s === "Unknown" && (x.c.kind === "Hardware" || x.c.kind === "Software"));
  const seolHosts = [...new Set(seol.map((x) => x.host))];
  const name = (c: Component) => `${c.name}${c.version ? ` ${c.version}` : ""}${c.eol_date ? ` (end of support ${c.eol_date})` : ""}`;
  type R = { control: string; result: "Satisfied" | "Other Than Satisfied"; evidence: string; finding: string; severity: string | null };
  const out: R[] = [];
  out.push({
    control: "cm-8",
    result: !comps.length || unmanaged.length ? "Other Than Satisfied" : "Satisfied",
    evidence: `Inventory: ${hw.length} hardware, ${sw.length} software, ${comps.length - hw.length - sw.length} other component(s). ${hosts.length ? `${hosts.length - unmanaged.length} of ${hosts.length} host(s) seen in current ACAS/Nessus scans or by integrated security tools are in the inventory.` : "No current scan data to check completeness against."}`,
    finding: [!comps.length ? "The inventory is empty." : "", unmanaged.length ? `Scanned but not in the inventory (${unmanaged.length}): ${unmanaged.slice(0, 40).map((h) => h.key).join(", ")}${unmanaged.length > 40 ? ` +${unmanaged.length - 40}` : ""}` : ""].filter(Boolean).join("\n"),
    severity: !comps.length || unmanaged.length ? "Moderate" : null,
  });
  out.push({
    control: "sa-22",
    result: unsupported.length || seolHosts.length ? "Other Than Satisfied" : "Satisfied",
    evidence: `${st.filter((x) => x.s === "Supported" || x.s === "Ending soon").length} component(s) within vendor support, ${exception.length} past end of support with extended support or a documented exception, ${unknown.length} hardware/software without an end-of-support date.${hosts.length ? ` ${seolHosts.length} scanned host(s) report unsupported software.` : ""}`,
    finding: [
      unsupported.length ? `Past end of support with no exception recorded (${unsupported.length}):\n${unsupported.slice(0, 30).map((x) => name(x.c)).join("\n")}` : "",
      seolHosts.length ? `ACAS/Nessus unsupported-software plugins on ${seolHosts.length} host(s):\n${seol.slice(0, 30).map((x) => `${x.host}: ${x.plugin}`).join("\n")}` : "",
    ].filter(Boolean).join("\n"),
    severity: unsupported.length || seolHosts.length ? "High" : null,
  });
  return out;
}

/* ---------- CSV import / export (eMASS baseline field names) ---------- */

export const HW_HEAD = ["Asset Name", "Component Type", "IP Address / FQDN", "Manufacturer", "Model Number", "Serial Number", "OS/IOS/FW Version", "Location", "Approval Status", "Public Facing", "Virtual Asset", "Critical Asset", "End of Support Date", "Extended Support Date", "Support Exception", "Notes"];
export const SW_HEAD = ["Software Vendor", "Software Name", "Version", "Software Type", "Approval Status", "Approval Date", "End of Life/Support Date", "Extended End of Life/Support Date", "Support Exception", "License or Contract", "Location", "Critical Asset", "Purpose / Notes"];
const yn = (v: number) => (v ? "Yes" : "No");
export const hwRow = (c: Component) => [c.name, c.component_type, c.ip_or_fqdn, c.vendor, c.model, c.serial, c.os || c.version, c.location, c.approval_status, yn(c.public_facing), yn(c.virtual_asset), yn(c.critical_asset), c.eol_date ?? "", c.extended_eol_date ?? "", c.support_note, c.notes];
export const swRow = (c: Component) => [c.vendor, c.name, c.version, c.software_type, c.approval_status, c.approval_date ?? "", c.eol_date ?? "", c.extended_eol_date ?? "", c.support_note, c.license, c.location, yn(c.critical_asset), c.notes];

/** MM/DD/YYYY, YYYY-MM-DD or anything Date.parse reads, to YYYY-MM-DD; "" for blank; throws on junk. */
export function isoDate(v: string) {
  const t = v.trim();
  if (!t) return null;
  // A date cell read from an .xlsx workbook arrives as its serial day number (Excel's 1900 date system).
  if (/^\d{4,5}(\.\d+)?$/.test(t)) { const n = Number(t); if (n > 20000 && n < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000).toISOString().slice(0, 10); }
  // Only a day that exists: 2026-02-31 or 13/01/2026 would be stored as text no date function can read, and quietly
  // drop out of every due-date and overdue check.
  const day = (y: string, mo: string, d: string) => {
    const iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
    const ms = Date.parse(`${iso}T00:00:00Z`);
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== iso) throw new Error(`"${t}" is not a date: there is no ${iso}.`);
    return iso;
  };
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return day(m[1] ?? "", m[2] ?? "", m[3] ?? "");
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return day(m[3] ?? "", m[1] ?? "", m[2] ?? "");
  const d = Date.parse(t);
  // Date.parse accepts odd inputs such as "123456" as a far-off year; only a four-digit year is a date here.
  // Text such as "Dec 10, 2026" parses as local midnight, so take the local day: the UTC one is a day early east of UTC.
  if (Number.isFinite(d)) { const x = new Date(d), y = x.getFullYear(); if (y >= 1000 && y <= 9999) return day(String(y), String(x.getMonth() + 1), String(x.getDate())); }
  throw new Error(`"${t}" is not a date.`);
}
const truthy = (v: string) => (/^(y|yes|true|1|x)$/i.test(v.trim()) ? 1 : 0);

const blank: ComponentDraft = {
  name: "", kind: "Hardware", vendor: "", version: "", location: "", ip_or_fqdn: "", notes: "", component_type: "", model: "", serial: "", os: "",
  approval_status: "", approval_date: null, eol_date: null, extended_eol_date: null, eol_source: "", support_note: "", software_type: "", license: "",
  public_facing: 0, virtual_asset: 0, critical_asset: 0, source: "Imported",
};

/**
 * Rows from a hardware or software list (first row headers). Software when the headers name a software
 * name or vendor and no asset name; hardware otherwise. An explicit Type/Kind column of "Software" also wins.
 */
export function inventoryFromRows(rows: string[][]): { comps: ComponentDraft[]; errors: string[] } {
  const [head, ...body] = rows;
  if (!head) return { comps: [], errors: ["The file is empty."] };
  const h = head.map((x) => x.trim().toLowerCase());
  const col = (...res: RegExp[]) => { for (const re of res) { const i = h.findIndex((x) => re.test(x)); if (i >= 0) return i; } return -1; };
  const c = {
    asset: col(/^asset name|^hostname|^host name|^device name|^name$/), swName: col(/software name|^product/), vendor: col(/software vendor|manufacturer|^vendor|publisher/),
    version: col(/^version|software version/), os: col(/os\/ios\/fw|operating system|^os\b|firmware/), type: col(/component type|software type|device type|^type$|^category/),
    kind: col(/^kind$|hardware\/software|hw\/sw/), ip: col(/ip address|fqdn|^ip\b/), model: col(/model/), serial: col(/serial/), location: col(/location|site|building/),
    approval: col(/approval status|^approval$|apl/), approvalDate: col(/approval date/), eol: col(/^end of (life|support)|eol|end of life\/support date|end-of-support/), ext: col(/extended/),
    exception: col(/exception|waiver|esu/), license: col(/license|contract/), pub: col(/public/), virt: col(/virtual/), crit: col(/critical/), notes: col(/notes|purpose|comment|description/),
  };
  // "Extended End of Life" also matches the plain end-of-life pattern; prefer the column without "extended".
  if (c.eol >= 0 && /extended/.test(h[c.eol] ?? "")) c.eol = h.findIndex((x, i) => i !== c.ext && /end of (life|support)|eol/.test(x) && !/extended/.test(x));
  const isSw = c.asset < 0 && (c.swName >= 0 || /software vendor/.test(h.join("|")));
  const nameCol = isSw ? c.swName : c.asset >= 0 ? c.asset : c.swName;
  if (nameCol < 0) return { comps: [], errors: ['Need an "Asset Name" (hardware) or "Software Name" (software) column in the first row.'] };
  const comps: ComponentDraft[] = [], errors: string[] = [];
  body.forEach((r, i) => {
    const g = (k: number, max = 500) => (k < 0 ? "" : (r[k] ?? "").trim().slice(0, max));
    const name = g(nameCol, 300);
    if (!name) { errors.push(`Row ${i + 2}: no name.`); return; }
    const kindRaw = g(c.kind);
    const kind = /^soft/i.test(kindRaw) ? "Software" : /^hard/i.test(kindRaw) ? "Hardware" : isSw ? "Software" : "Hardware";
    try {
      comps.push({
        ...blank, name, kind, vendor: g(c.vendor, 200), version: g(c.version, 100), os: kind === "Hardware" ? g(c.os, 300) : "",
        component_type: kind === "Hardware" ? g(c.type, 100) : "", software_type: kind === "Software" ? g(c.type, 100) : "",
        ip_or_fqdn: g(c.ip, 300), model: g(c.model, 200), serial: g(c.serial, 200), location: g(c.location, 300), approval_status: g(c.approval, 100),
        approval_date: isoDate(g(c.approvalDate)), eol_date: isoDate(g(c.eol)), extended_eol_date: isoDate(g(c.ext)), eol_source: g(c.eol) ? "Imported" : "",
        support_note: g(c.exception, 2000), license: g(c.license, 300), public_facing: truthy(g(c.pub)), virtual_asset: truthy(g(c.virt)), critical_asset: truthy(g(c.crit)), notes: g(c.notes, 4000),
      });
    } catch (e) { errors.push(`Row ${i + 2}: ${errorMessage(e)}`); }
  });
  return { comps, errors };
}

/* ---------- a system's inventory summed, and across systems ---------- */

/**
 * A system's components compared with the hosts its scans and tools saw: each component's end-of-support status, the
 * reference dates that could be applied, hosts not in the hardware inventory, and the counts its Inventory tab and the
 * org-wide page show.
 */
export function summarizeInventory<H extends HostRef>(comps: Component[], hosts: H[], seol: { host: string; plugin: string }[], today: string) {
  const status = new Map<number, EolStatus>(comps.map((c) => [c.id, eolStatus(c, today)]));
  // Reference dates the user could apply: components without a date whose OS or product is in the table.
  const suggest = new Map(comps.filter((c) => !c.eol_date).map((c) => [c.id, eolLookup(c)] as const).filter((x): x is [number, { product: string; eol: string }] => !!x[1]));
  const unmanaged = unmanagedHosts(comps, hosts);
  const count = (s: EolStatus) => [...status.values()].filter((x) => x === s).length;
  return {
    status, suggest, unmanaged,
    summary: {
      hw: comps.filter((c) => c.kind === "Hardware").length, sw: comps.filter((c) => c.kind === "Software").length, other: comps.filter((c) => c.kind !== "Hardware" && c.kind !== "Software").length,
      unsupported: count("Unsupported"), exception: count("Exception"), soon: count("Ending soon"),
      unknown: comps.filter((c) => (c.kind === "Hardware" || c.kind === "Software") && status.get(c.id) === "Unknown").length,
      unmanaged: unmanaged.length, scanned: hosts.length, seolHosts: new Set(seol.map((x) => x.host)).size, suggest: suggest.size,
    },
  };
}
export type InventorySummary = ReturnType<typeof summarizeInventory>["summary"];

export const INVENTORY_FILTERS = [["attention", "Need attention"], ["unsupported", "Past end of support"], ["seol", "Scans report unsupported software"], ["unmanaged", "Hosts not in the inventory"],
  ["soon", "Support ending within a year"], ["unknown", "End of support unknown"], ["none", "No inventory"], ["all", "All systems"]] as const;
export type InventoryFilter = (typeof INVENTORY_FILTERS)[number][0];
export const inventoryFilterOf = (v: string | null | undefined): InventoryFilter => (INVENTORY_FILTERS.some(([k]) => k === v) ? v as InventoryFilter : "attention");

const total = (s: InventorySummary) => s.hw + s.sw + s.other;
/** Whether a system's summary shows under a filter. Need attention: a component past end of support with no exception (SA-22), a host whose scan reports unsupported software, or a host not in the hardware inventory (CM-8). */
export function inventoryMatches(s: InventorySummary, f: InventoryFilter): boolean {
  if (f === "all") return true;
  if (f === "unsupported") return s.unsupported > 0;
  if (f === "seol") return s.seolHosts > 0;
  if (f === "unmanaged") return s.unmanaged > 0;
  if (f === "soon") return s.soon > 0;
  if (f === "unknown") return s.unknown > 0;
  if (f === "none") return total(s) === 0;
  return s.unsupported > 0 || s.seolHosts > 0 || s.unmanaged > 0;
}

const inventoryRank = (s: InventorySummary) => (s.unsupported ? 0 : s.seolHosts ? 1 : s.unmanaged ? 2 : s.soon ? 3 : s.unknown ? 4 : total(s) ? 5 : 6);
/** Past end of support first, then scans reporting unsupported software, hosts not in the inventory, support ending soon, dates unknown, the rest, then no inventory. */
export const inventoryOrder = (a: InventorySummary, b: InventorySummary) =>
  inventoryRank(a) - inventoryRank(b) || b.unsupported - a.unsupported || b.seolHosts - a.seolHosts || b.unmanaged - a.unmanaged || b.soon - a.soon || b.unknown - a.unknown;

export const INVENTORY_CSV_HEAD = ["Hardware", "Software", "Other components", "Past end of support", "Support exception", "Support ending within a year", "End of support unknown", "Reference dates available", "Hosts seen", "Hosts not in the inventory", "Hosts with unsupported software"];
export const inventoryCsvRow = (s: InventorySummary) => [s.hw, s.sw, s.other, s.unsupported, s.exception, s.soon, s.unknown, s.suggest, s.scanned, s.unmanaged, s.seolHosts].map(String);
