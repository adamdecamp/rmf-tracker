// Changes since authorization (CA-6, CA-7, CM-3, CM-4): what the AO approved, kept as it stood on the decision, and
// what has changed since. A baseline is a copy of the records an authorization rests on (the system description and
// categorization, the registration profile, the controls and their statements, the inventory, interconnections,
// ports and services, external providers and the open POA&M). Comparing it with today's records lists each change and
// marks the ones that commonly need a security impact analysis (SP 800-37 Rev. 2 Task M-2, Appendix F; SP 800-128).
// The marks are prompts for the change board, not decisions. Pure: the server reads the records.
import crypto from "node:crypto";

export const BASELINE_FORMAT = "rmf-tracker-ato-baseline/1";

export type BaselineControl = {
  id: string; included: number; control_type: string; inherited_from: number | null; provider_id: number | null;
  impl_status: string; impl_statement: string; responsible_role: string; param_values: string; assess_status: string;
};
export type BaselineComponent = {
  id: number; name: string; kind: string; vendor: string; version: string; os: string; ip_or_fqdn: string; location: string;
  public_facing: number; approval_status: string;
};
export type BaselineInterconnection = {
  id: number; name: string; partner_system: string; partner_org: string; direction: string; method: string; data_types: string;
  classification: string; pii_shared: number; cds: number; ports: string; agreement_type: string; status: string;
};
export type BaselinePort = {
  id: number; port_low: number; port_high: number; protocol: string; service: string; direction: string; boundary: string;
  remote: string; classification: string; cal: string; status: string;
};
export type BaselineProvider = { id: number; name: string; authorization: string };
export type BaselinePoam = { id: number; weakness: string; severity: string; status: string; scheduled_completion: string | null; control_id: string | null };
export type BaselineInfoType = { code: string; name: string; conf: string; integ: string; avail: string };

/** Everything a baseline holds. `State` is also what the server reads from today's records to compare. */
export type State = {
  system: {
    name: string; acronym: string | null; description: string; mission: string; boundary: string; environment: string; system_type: string;
    conf: string | null; integ: string | null; avail: string | null; baseline: string | null; control_rev: string; include_privacy: number; privacy_pii: number;
  };
  registration: { classification: string; networks: string; nss: number; hva: number; cloud_model: string; cloud_level: string; cloud_provider: string } | null;
  infoTypes: BaselineInfoType[];
  controls: BaselineControl[];
  components: BaselineComponent[];
  interconnections: BaselineInterconnection[];
  ports: BaselinePort[];
  providers: BaselineProvider[];
  poam: BaselinePoam[];
};

export type Baseline = State & { format: typeof BASELINE_FORMAT };

/** The stored form: stable key order, so the SHA-256 of a baseline identifies it. */
export function serialize(s: State): { json: string; sha256: string } {
  const b: Baseline = { format: BASELINE_FORMAT, ...s };
  const json = JSON.stringify(b);
  return { json, sha256: crypto.createHash("sha256").update(json).digest("hex") };
}

/** A stored baseline, or null when it is not one (an unknown format, or removed by a spillage cleanup). */
export function parse(json: string): Baseline | null {
  try {
    const b = JSON.parse(json) as Baseline;
    return b && b.format === BASELINE_FORMAT && Array.isArray(b.controls) ? b : null;
  } catch { return null; }
}

export type Area = "system" | "categorization" | "registration" | "controls" | "components" | "interconnections" | "ports" | "providers" | "poam";

export const AREA_LABELS: Record<Area, string> = {
  system: "System description and boundary",
  categorization: "Categorization and information types",
  registration: "Registration profile",
  controls: "Controls and implementation",
  components: "Hardware and software inventory",
  interconnections: "Interconnections",
  ports: "Ports, protocols and services",
  providers: "External (cloud) providers",
  poam: "POA&M",
};

export type FieldChange = { field: string; before: string; after: string; long?: boolean };
export type Change = {
  area: Area; kind: "added" | "removed" | "changed"; key: string; label: string; fields: FieldChange[];
  /** Why this kind of change commonly needs a security impact analysis, when it does. */
  review?: string | undefined;
};

const IMPACT = ["Low", "Moderate", "High"];
const rank = (v: string | null | undefined) => IMPACT.indexOf(v ?? "");
const yes = (n: number) => (n ? "Yes" : "No");
const txt = (v: unknown) => (v == null ? "" : String(v));
const norm = (v: unknown) => txt(v).replace(/\r\n/g, "\n").trim();
const CLASS = ["Unclassified", "CUI", "Confidential", "Secret", "Top Secret"];
const classRank = (v: string) => { const i = CLASS.findIndex((c) => v.toLowerCase().startsWith(c.toLowerCase())); return i < 0 ? -1 : i; };
const IMPLEMENTED = new Set(["Implemented", "Alternative Implementation", "Inherited"]);
const portLabel = (p: BaselinePort) => `${p.protocol} ${p.port_low === p.port_high ? p.port_low : `${p.port_low}-${p.port_high}`}${p.service ? ` ${p.service}` : ""}`;
const EXTERNAL = /internet|nipr|sipr|dodin|public|external|untrusted|partner|csp|cloud/i;
const OPEN = new Set(["Open", "Ongoing", "Risk Accepted"]);
export const OPEN_POAM = [...OPEN];

/** Field-by-field differences between two records, by the fields listed (label, value). */
function fieldDiff<T>(a: T, b: T, fields: [string, (r: T) => unknown, boolean?][]): FieldChange[] {
  const out: FieldChange[] = [];
  for (const [field, get, long] of fields) {
    const x = norm(get(a)), y = norm(get(b));
    if (x !== y) out.push({ field, before: x, after: y, ...(long ? { long: true } : {}) });
  }
  return out;
}

/** Added, removed and changed records, matched by key. */
function listDiff<T>(area: Area, before: T[], after: T[], key: (r: T) => string, label: (r: T) => string,
  fields: [string, (r: T) => unknown, boolean?][], review: (kind: Change["kind"], a: T | null, b: T | null, f: FieldChange[]) => string | undefined): Change[] {
  const was = new Map(before.map((r) => [key(r), r])), now = new Map(after.map((r) => [key(r), r]));
  const out: Change[] = [];
  for (const [k, b] of now) {
    const a = was.get(k);
    if (!a) { out.push({ area, kind: "added", key: k, label: label(b), fields: [], review: review("added", null, b, []) }); continue; }
    const f = fieldDiff(a, b, fields);
    if (f.length) out.push({ area, kind: "changed", key: k, label: label(b), fields: f, review: review("changed", a, b, f) });
  }
  for (const [k, a] of was) if (!now.has(k)) out.push({ area, kind: "removed", key: k, label: label(a), fields: [], review: review("removed", a, null, []) });
  return out.map((c) => (c.review ? c : (({ review: _r, ...rest }) => rest)(c)));
}

/** Every change from the baseline to today's records, in area order. */
export function diff(base: State, now: State): Change[] {
  const out: Change[] = [];
  const S = base.system, N = now.system;

  // System description and boundary
  const sys = fieldDiff(S, N, [
    ["Name", (r) => r.name], ["Acronym", (r) => r.acronym], ["System type", (r) => r.system_type],
    ["Description", (r) => r.description, true], ["Mission", (r) => r.mission, true],
    ["Authorization boundary", (r) => r.boundary, true], ["Operating environment", (r) => r.environment, true],
    ["Control revision", (r) => r.control_rev], ["Control baseline", (r) => r.baseline], ["Privacy baseline", (r) => yes(r.include_privacy)], ["Processes PII", (r) => yes(r.privacy_pii)],
  ]);
  for (const f of sys) {
    const review = f.field === "Authorization boundary" ? "A changed authorization boundary"
      : f.field === "Operating environment" ? "A changed operating environment"
      : f.field === "Processes PII" && f.after === "Yes" ? "The system now processes PII"
      : f.field === "Control baseline" || f.field === "Control revision" ? "A different control baseline" : undefined;
    out.push({ area: "system", kind: "changed", key: f.field, label: f.field, fields: [f], ...(review ? { review } : {}) });
  }

  // Categorization: C/I/A and the information types behind them
  for (const [field, a, b] of [["Confidentiality", S.conf, N.conf], ["Integrity", S.integ, N.integ], ["Availability", S.avail, N.avail]] as const) {
    if (txt(a) === txt(b)) continue;
    const up = rank(b) > rank(a);
    out.push({ area: "categorization", kind: "changed", key: field, label: `${field} impact`, fields: [{ field, before: txt(a), after: txt(b) }],
      review: up ? "A higher security categorization" : "A lower security categorization (check the information types still support it)" });
  }
  out.push(...listDiff("categorization", base.infoTypes, now.infoTypes, (r) => r.code, (r) => `${r.code} ${r.name}`,
    [["Confidentiality", (r) => r.conf], ["Integrity", (r) => r.integ], ["Availability", (r) => r.avail]],
    (kind) => (kind === "added" ? "A new type of information" : undefined)));

  // Registration profile
  if (base.registration || now.registration) {
    const empty = { classification: "", networks: "[]", nss: 0, hva: 0, cloud_model: "", cloud_level: "", cloud_provider: "" };
    const nets = (v: string) => { try { return (JSON.parse(v) as string[]).slice().sort().join(", "); } catch { return v; } };
    const f = fieldDiff(base.registration ?? empty, now.registration ?? empty, [
      ["Classification", (r) => r.classification], ["Networks", (r) => nets(r.networks)], ["National security system", (r) => yes(r.nss)], ["High value asset", (r) => yes(r.hva)],
      ["Cloud model", (r) => r.cloud_model], ["Cloud impact level", (r) => r.cloud_level], ["Cloud provider", (r) => r.cloud_provider],
    ]);
    for (const c of f) {
      const review = c.field === "Classification" && classRank(c.after) > classRank(c.before) ? "Data at a higher classification"
        : c.field === "Networks" ? "A change in the networks the system connects to"
        : c.field.startsWith("Cloud") ? "A change in the hosting or cloud service"
        : c.field === "High value asset" && c.after === "Yes" ? "Now a high value asset" : undefined;
      out.push({ area: "registration", kind: "changed", key: c.field, label: c.field, fields: [c], ...(review ? { review } : {}) });
    }
  }

  // Controls: selection, tailoring, inheritance, implementation and the statement
  const ctl = (r: BaselineControl) => r.id.toUpperCase();
  out.push(...listDiff("controls", base.controls, now.controls, (r) => r.id, ctl, [
    ["Selected", (r) => (r.included ? "Selected" : "Tailored out")], ["Control type", (r) => r.control_type],
    ["Inherited from", (r) => (r.inherited_from ? `system ${r.inherited_from}` : r.provider_id ? `provider ${r.provider_id}` : "")],
    ["Implementation status", (r) => r.impl_status], ["Implementation statement", (r) => r.impl_statement, true],
    ["Responsible role", (r) => r.responsible_role], ["Parameter values", (r) => paramText(r.param_values)], ["Assessment result", (r) => r.assess_status],
  ], (kind, a, b, f) => {
    if (kind === "added") return undefined; // a control added to the selection tightens the baseline
    if (kind === "removed") return "A control no longer selected";
    if (f.some((x) => x.field === "Selected" && x.after === "Tailored out")) return "A control tailored out";
    if (a && b && IMPLEMENTED.has(a.impl_status) && !IMPLEMENTED.has(b.impl_status)) return "A control no longer implemented";
    if (f.some((x) => x.field === "Inherited from")) return "A change in who provides the control";
    return undefined;
  }));

  // Inventory
  out.push(...listDiff("components", base.components, now.components, (r) => String(r.id), (r) => `${r.name} (${r.kind})`, [
    ["Name", (r) => r.name], ["Vendor", (r) => r.vendor], ["Version", (r) => r.version], ["Operating system", (r) => r.os],
    ["Address", (r) => r.ip_or_fqdn], ["Location", (r) => r.location], ["Public-facing", (r) => yes(r.public_facing)], ["Approval", (r) => r.approval_status],
  ], (kind, a, b, f) => {
    if (kind === "added" && b?.public_facing) return "A new public-facing component";
    if (kind === "added" && b && (b.kind === "Software" || b.kind === "Service")) return "New software or a new service in the boundary";
    if (kind === "changed" && f.some((x) => x.field === "Public-facing" && x.after === "Yes")) return "A component now public-facing";
    if (kind === "changed" && f.some((x) => x.field === "Operating system" || (x.field === "Version" && a?.kind === "Software"))) return "A new operating system or major software version (check whether it is a major upgrade)";
    if (kind === "changed" && f.some((x) => x.field === "Location")) return "A component moved to another location";
    return undefined;
  }));

  // Interconnections
  out.push(...listDiff("interconnections", base.interconnections, now.interconnections, (r) => String(r.id), (r) => `${r.name}${r.partner_system ? ` (${r.partner_system})` : ""}`, [
    ["Name", (r) => r.name], ["Partner system", (r) => r.partner_system], ["Partner organization", (r) => r.partner_org], ["Direction", (r) => r.direction], ["Method", (r) => r.method],
    ["Data exchanged", (r) => r.data_types, true], ["Classification", (r) => r.classification], ["PII shared", (r) => yes(r.pii_shared)], ["Cross-domain", (r) => yes(r.cds)],
    ["Ports", (r) => r.ports], ["Agreement", (r) => r.agreement_type], ["Status", (r) => r.status],
  ], (kind, a, b, f) => {
    if (kind === "added" && b?.status !== "Disconnected") return "A new connection to another system";
    if (kind === "changed" && f.some((x) => x.field === "Status" && x.before !== "Active" && x.after === "Active")) return "A connection now active";
    if (kind === "changed" && f.some((x) => x.field === "Classification" && classRank(x.after) > classRank(x.before))) return "A connection carrying data at a higher classification";
    if (kind === "changed" && f.some((x) => (x.field === "PII shared" || x.field === "Cross-domain") && x.after === "Yes")) return "A connection now sharing PII or crossing domains";
    if (kind === "changed" && f.some((x) => x.field === "Direction" || x.field === "Method" || x.field === "Partner system")) return "A change in how or with whom the system connects";
    void a; return undefined;
  }));

  // Ports, protocols and services
  out.push(...listDiff("ports", base.ports, now.ports, (r) => String(r.id), portLabel, [
    ["Port", (r) => portLabel(r)], ["Direction", (r) => r.direction], ["Boundary", (r) => r.boundary], ["Remote end", (r) => r.remote],
    ["Classification", (r) => r.classification], ["CAL", (r) => r.cal], ["Status", (r) => r.status],
  ], (kind, _a, b, f) => {
    const external = b && EXTERNAL.test(`${b.boundary} ${b.remote}`);
    if (kind === "added" && b?.status !== "Removed" && external) return "A new port or service at an external boundary";
    if (kind === "changed" && external && f.some((x) => x.field === "Port" || x.field === "Boundary" || (x.field === "Status" && x.after !== "Removed"))) return "A port or service at an external boundary changed";
    if (b && b.cal === "Red" && f.some((x) => x.field === "CAL")) return "A port or service now CAL Red";
    return undefined;
  }));

  // External providers
  out.push(...listDiff("providers", base.providers, now.providers, (r) => String(r.id), (r) => r.name, [["Name", (r) => r.name], ["Authorization", (r) => r.authorization]],
    (kind) => (kind === "added" ? "A new external service provider" : kind === "changed" ? "A provider's authorization changed" : undefined)));

  // POA&M: items opened since, items open then that are now closed, and severity changes on items still open
  const pb = base.poam, pn = now.poam.filter((p) => OPEN.has(p.status) || pb.some((x) => x.id === p.id));
  out.push(...listDiff("poam", pb, pn, (r) => String(r.id), (r) => `#${r.id} ${r.weakness}`, [["Severity", (r) => r.severity], ["Status", (r) => r.status], ["Scheduled completion", (r) => r.scheduled_completion]],
    (kind, a, b, f) => {
      if (kind === "added" && b && (b.severity === "Very High" || b.severity === "High")) return "A new high-severity weakness";
      if (kind === "changed" && f.some((x) => x.field === "Severity") && a && b && SEVS.indexOf(b.severity) < SEVS.indexOf(a.severity)) return "A weakness now rated more severe";
      return undefined;
    }).filter((c) => c.kind !== "removed"));
  return out;
}

const SEVS = ["Very High", "High", "Moderate", "Low", "Very Low"];

/** Parameter values as "ac-02_odp.01 = 90 days; …", so a change reads in a list. */
export function paramText(json: string): string {
  try {
    const o = JSON.parse(json || "{}") as Record<string, unknown>;
    return Object.keys(o).sort().filter((k) => norm(o[k])).map((k) => `${k} = ${norm(o[k])}`).join("; ");
  } catch { return txt(json); }
}

export type Summary = { total: number; review: number; byArea: { area: Area; label: string; total: number; review: number }[] };

/** Counts by area, in the order areas are listed, leaving out areas with nothing. */
export function summarize(changes: Change[]): Summary {
  const byArea = (Object.keys(AREA_LABELS) as Area[]).map((area) => {
    const c = changes.filter((x) => x.area === area);
    return { area, label: AREA_LABELS[area], total: c.length, review: c.filter((x) => x.review).length };
  }).filter((a) => a.total);
  return { total: changes.length, review: changes.filter((c) => c.review).length, byArea };
}

/** Changes in one area that a person reads first: the ones marked for review, then the rest, each by label. */
export function ordered(changes: Change[]): Change[] {
  const kindOrder = { added: 0, changed: 1, removed: 2 } as const;
  return changes.slice().sort((a, b) => Number(!!b.review) - Number(!!a.review) || kindOrder[a.kind] - kindOrder[b.kind] || a.label.localeCompare(b.label, "en", { numeric: true }));
}

export const CSV_HEAD = ["Area", "Change", "Record", "Field", "Before", "After", "Review prompt"];

/** One row per changed field (one for an added or removed record), for the CSV. */
export function csvRows(changes: Change[]): string[][] {
  return (Object.keys(AREA_LABELS) as Area[]).flatMap((a) => ordered(changes.filter((c) => c.area === a))).flatMap((c) => {
    const head = [AREA_LABELS[c.area], c.kind.charAt(0).toUpperCase() + c.kind.slice(1), c.label];
    return c.fields.length ? c.fields.map((f) => [...head, f.field, f.before, f.after, c.review ?? ""]) : [[...head, "", "", "", c.review ?? ""]];
  });
}
