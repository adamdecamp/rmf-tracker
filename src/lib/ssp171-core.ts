// The NIST SP 800-171 system security plan (CMMC CA.L2-3.12.4): how each requirement is implemented, what is still
// missing before the plan can be published, and the published snapshot with its hash. Pure.
import { addYears } from "./frameworks-core.ts";

export const SSP_STATUSES = ["Implemented", "Partially implemented", "Planned", "Not applicable"] as const;
export const PROVIDED_BY = ["Organization", "External service provider", "Shared"] as const;
export type SspRev = "r2" | "r3";
export const SSP_REVS: Record<SspRev, string> = { r2: "NIST SP 800-171 Rev 2", r3: "NIST SP 800-171 Rev 3" };

export type SspEntry = { req_id: string; status: string; statement: string; responsible: string; provided_by: string; provider_id: number | null; planned_date: string | null; updated_at?: string | null };

/** A Rev 3 requirement's organization-defined parameters: its SP 800-171A objectives that ask for a value to be defined. */
export const odpsOf = (objectives: { id: string; text: string }[]) => objectives.filter((o) => /\.ODP\[\d+\]$/.test(o.id));
/** "A.03.01.01.ODP[01]" as SP 800-171 Rev 3 writes it in a plan: "03.01.01.ODP[01]". */
export const odpShort = (id: string) => id.replace(/^A\./, "");
/** The objective's wording as a field label: "the time period for ... is defined." becomes "The time period for ...". */
export function odpLabel(text: string): string {
  const t = text.trim(), m = t.match(/^(.*?)\s+(?:is|are) defined(\s+\(if selected\))?\.?$/);
  const s = m ? `${m[1]}${m[2] ?? ""}` : t.replace(/\.$/, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
/** For each requirement, how many of its parameters have no value yet (requirements with none missing are left out). */
export function odpGaps(list: { id: string; objectives: { id: string; text: string }[] }[], values: Map<string, { value: string }>): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of list) { const n = odpsOf(r.objectives).filter((o) => !values.get(o.id)?.value.trim()).length; if (n) out.set(r.id, n); }
  return out;
}

/** What keeps one requirement's entry from being complete. `odpMissing` counts Rev 3 parameters with no value yet. */
export function entryProblems(e: SspEntry | undefined, odpMissing = 0): string[] {
  if (!e || !e.status) return ["No implementation status."];
  const out: string[] = [];
  if (odpMissing && (e.status === "Implemented" || e.status === "Partially implemented"))
    out.push(`${odpMissing} organization-defined parameter${odpMissing === 1 ? " has" : "s have"} no value.`);
  const text = e.statement.trim();
  if (e.status === "Not applicable" && !text) out.push("Not applicable without a rationale.");
  else if ((e.status === "Implemented" || e.status === "Partially implemented") && !text) out.push("No description of how it is implemented.");
  else if (e.status === "Planned" && !text) out.push("No description of the planned implementation.");
  if ((e.status === "Planned" || e.status === "Partially implemented") && !e.planned_date) out.push("No planned completion date.");
  if ((e.provided_by === "External service provider" || e.provided_by === "Shared") && !e.provider_id) out.push("Provided by a service provider without naming which.");
  return out;
}

export function completeness(reqIds: string[], entries: Map<string, SspEntry>, odpMissing: Map<string, number> = new Map()) {
  const by = Object.fromEntries(SSP_STATUSES.map((s) => [s, 0])) as Record<(typeof SSP_STATUSES)[number], number>;
  const problems: { req: string; problem: string }[] = [];
  for (const id of reqIds) {
    const e = entries.get(id);
    if (e?.status && e.status in by) by[e.status as keyof typeof by]++;
    for (const p of entryProblems(e, odpMissing.get(id) ?? 0)) problems.push({ req: id, problem: p });
  }
  const documented = reqIds.filter((id) => !entryProblems(entries.get(id), odpMissing.get(id) ?? 0).length).length;
  return { total: reqIds.length, documented, by, problems, pct: reqIds.length ? Math.round((documented / reqIds.length) * 100) : 0 };
}

/** Stable JSON (sorted keys) so the published snapshot's SHA-256 does not depend on key order. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

/** How an assessment names the plan: "name, date, version" (32 CFR 170.17(a)(1)(i)(F), 170.18(a)(1)(i)(D)). */
export const sspRef = (v: { title: string; published_on: string; version: string }) => `${v.title}, ${v.published_on}, version ${v.version}`;

/**
 * Whether the published plan is current. Requirement 3.12.4 calls for updating it periodically, which CMMC defines as a
 * regular interval of no more than one year (32 CFR 170.4).
 */
export function sspDue(latest: { published_on: string } | null, today: string): { state: "None" | "Current" | "Due soon" | "Overdue"; due: string | null } {
  if (!latest) return { state: "None", due: null };
  const due = addYears(latest.published_on, 1);
  const days = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return { state: days < 0 ? "Overdue" : days <= 30 ? "Due soon" : "Current", due };
}

/* ---------------- comparing two published versions ---------------- */

type SnapReq = { id: string; status: string; statement: string; responsible: string; provided_by: string; provider: string; planned_date: string; odps?: { id: string; value: string }[] | undefined };
type SnapCrypto = { name: string; algorithms: string; module: string; validation: string; cmvp_cert: string; cert_status: string };
type Snap = { system: Record<string, string>; scope: { summary: string }; requirements: SnapReq[]; crypto?: SnapCrypto[] };
export type SnapChange = { where: string; field: string; before: string; after: string };

/** What changed from one published plan to another: system details, the scope summary, and each requirement's entry. */
export function diffSnapshots(a: Snap, b: Snap): SnapChange[] {
  const out: SnapChange[] = [];
  const LABEL: Record<string, string> = { description: "Description", mission: "Mission and business functions", boundary: "Boundary", environment: "Operating environment", interconnections: "Interconnections", users: "Users", name: "Name", acronym: "Acronym", system_type: "System type" };
  for (const [k, label] of Object.entries(LABEL)) if ((a.system?.[k] ?? "") !== (b.system?.[k] ?? "")) out.push({ where: "System", field: label, before: a.system?.[k] ?? "", after: b.system?.[k] ?? "" });
  if ((a.scope?.summary ?? "") !== (b.scope?.summary ?? "")) out.push({ where: "CMMC scope", field: "Asset categories", before: a.scope?.summary ?? "", after: b.scope?.summary ?? "" });
  // Cryptography protecting CUI, compared by use when both versions list it.
  if (a.crypto && b.crypto) {
    const was = new Map(a.crypto.map((c) => [c.name, c])), now = new Map(b.crypto.map((c) => [c.name, c]));
    const show = (c: SnapCrypto) => [c.module, c.validation, c.cmvp_cert && `CMVP ${c.cmvp_cert}`, c.cert_status].filter(Boolean).join(", ");
    for (const [n, c] of now) {
      const p = was.get(n);
      if (!p) out.push({ where: "Cryptography protecting CUI", field: n, before: "", after: show(c) });
      else if (show(p) !== show(c) || p.algorithms !== c.algorithms) out.push({ where: "Cryptography protecting CUI", field: n, before: [p.algorithms, show(p)].filter(Boolean).join("; "), after: [c.algorithms, show(c)].filter(Boolean).join("; ") });
    }
    for (const [n, p] of was) if (!now.has(n)) out.push({ where: "Cryptography protecting CUI", field: n, before: show(p), after: "" });
  }
  const prev = new Map((a.requirements ?? []).map((r) => [r.id, r]));
  const F: [keyof SnapReq, string][] = [["status", "Status"], ["statement", "Implementation"], ["planned_date", "Planned completion"], ["responsible", "Responsible"], ["provided_by", "Provided by"], ["provider", "Service provider"]];
  for (const r of b.requirements ?? []) {
    const p = prev.get(r.id);
    for (const [k, label] of F) if ((p?.[k] ?? "") !== (r[k] ?? "")) out.push({ where: r.id, field: label, before: String(p?.[k] ?? ""), after: String(r[k] ?? "") });
    const pv = new Map((p?.odps ?? []).map((o) => [o.id, o.value]));
    for (const o of r.odps ?? []) if ((pv.get(o.id) ?? "") !== o.value) out.push({ where: r.id, field: `Parameter ${o.id.replace(/^.*\.(ODP\[\d+\])$/, "$1")}`, before: pv.get(o.id) ?? "", after: o.value });
  }
  return out;
}

/** A Rev 3 number in Rev 2 form: "03.01.01" is 3.1.1 (Rev 3 keeps Rev 2's numbering). */
export const r2Number = (r3: string) => r3.split(".").map(Number).join(".");

/**
 * For each Rev 3 requirement, the Rev 2 requirements whose plan text it can start from: the one with the same number, and
 * those whose number Rev 3 withdrew into it ("incorporated into" or "addressed by", per the NIST catalog).
 */
export function rev2Sources(r3: { id: string; withdrawn: { how: string; to: string[] } | null }[], r2Ids: Set<string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const r of r3) if (!r.withdrawn && r2Ids.has(r2Number(r.id))) out.set(r.id, [r2Number(r.id)]);
  for (const r of r3) if (r.withdrawn && r2Ids.has(r2Number(r.id))) for (const to of r.withdrawn.to) out.set(to, [...(out.get(to) ?? []), r2Number(r.id)]);
  return out;
}

/** Draft text for a Rev 3 requirement from Rev 2 plan entries, each labeled with where it came from. */
export function draftFromRev2(sources: { r2: string; statement: string; same: boolean }[]): string {
  return sources.filter((s) => s.statement.trim()).map((s) => `From the Rev 2 plan, ${s.r2}${s.same ? "" : " (withdrawn in Rev 3 and folded into this requirement)"}: ${s.statement.trim()}`).join("\n\n");
}

/** Draft text for a Rev 3 requirement from the implementation statements of its SP 800-53 source controls on the system. */
export function draftFromControls(controls: { label: string; impl_status: string | null; impl_statement: string; included: boolean }[]): string {
  return controls.filter((c) => c.included && c.impl_statement.trim()).map((c) => `${c.label} (${c.impl_status ?? "status not set"}): ${c.impl_statement.trim()}`).join("\n\n");
}

/* ---------------- organization values for Rev 3 parameters ---------------- */

/**
 * A parameter identifier as SP 800-171A Rev 3 numbers it ("A.03.01.01.ODP[01]"), from that form or the ones plans and
 * spreadsheets use ("03.01.01.ODP[01]", "03.01.01 ODP 1"). Null when it isn't one.
 */
export function normalizeOdpId(v: string): string | null {
  const m = (v ?? "").trim().match(/^(?:A\.)?(\d{2})\.(\d{2})\.(\d{2})[.\s-]*ODP\s*\[?\s*(\d{1,2})\s*\]?$/i);
  return m ? `A.${m[1]}.${m[2]}.${m[3]}.ODP[${(m[4] ?? "").padStart(2, "0")}]` : null;
}

/**
 * Organization values from a spreadsheet whose first row is its header: a parameter column and a value column, and an
 * optional source column (the policy or memorandum that sets the value). Parameters not in Rev 3 are reported; blank
 * values are skipped.
 */
export function odpFromRows(rows: string[][], known: Set<string>): { values: { id: string; value: string; source: string }[]; errors: string[] } {
  const [head, ...body] = rows;
  if (!head) return { values: [], errors: ["The file is empty."] };
  const h = head.map((x) => (x ?? "").trim().toLowerCase());
  const col = (...res: RegExp[]) => { for (const re of res) { const i = h.findIndex((x) => re.test(x)); if (i >= 0) return i; } return -1; };
  const id = col(/^odp/, /parameter (id|identifier)/, /^identifier$/, /^parameter$/), val = col(/value/, /assignment/), src = col(/^source/, /basis/, /authority/);
  if (id < 0 || val < 0) return { values: [], errors: ['Need a parameter column (such as "ODP") and a "Value" column in the first row.'] };
  const values: { id: string; value: string; source: string }[] = [], errors: string[] = [];
  body.forEach((r, i) => {
    const raw = (r[id] ?? "").trim(), value = (r[val] ?? "").trim().slice(0, 1000);
    if (!raw && !value) return;
    const odp = normalizeOdpId(raw);
    if (!odp || !known.has(odp)) { errors.push(`Row ${i + 2}: "${raw}" is not an SP 800-171 Rev 3 parameter.`); return; }
    if (!value) return;
    values.push({ id: odp, value, source: src < 0 ? "" : (r[src] ?? "").trim().slice(0, 300) });
  });
  return { values, errors };
}

/** The parameters a system's plan leaves blank that the organization has a value for. */
export function odpFill(ids: string[], system: Map<string, { value: string }>, org: Map<string, { value: string }>): { id: string; value: string }[] {
  return ids.filter((id) => !system.get(id)?.value.trim() && org.get(id)?.value.trim()).map((id) => ({ id, value: org.get(id)!.value }));
}
