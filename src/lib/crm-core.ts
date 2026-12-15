// Customer responsibility matrix (CRM) import: which controls a system inherits from an external cloud service provider
// (FedRAMP or DoD authorized), which are shared, and which remain the customer's. Pure.

export type Resp = "inherited" | "shared" | "customer" | "na";
export type CrmControl = { id: string; resp: Resp; customer: string; provider: string; rows: number };
export type ParsedCrm = { controls: CrmControl[]; skipped: string[]; columns: string[] };

const norm = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** "AC-02 (01)", "AC-2(1)", "ac-2.1", "AC-2 a.", "AC-2(1)(a)" → bare catalog IDs "ac-2" or "ac-2.1". Parts collapse to their control. */
export function controlKey(raw: string): string | null {
  const m = /^\s*([A-Za-z]{2})\s*-\s*0*(\d{1,3})(?:\s*(?:\(\s*0*(\d{1,3})\s*\)|\.\s*0*(\d{1,3})(?!\d)))?/.exec(raw ?? "");
  if (!m) return null;
  const enh = m[3] ?? m[4];
  return `${(m[1] ?? "").toLowerCase()}-${Number(m[2])}${enh ? `.${Number(enh)}` : ""}`;
}

/** Classify a responsibility cell. */
export function classify(v: string): Resp | null {
  const s = norm(v).toLowerCase();
  if (!s) return null;
  if (/not applicable|^n\/?a$/.test(s)) return "na";
  if (/shared|partial|hybrid|joint|both/.test(s)) return "shared";
  // "CSP and Customer", "Provider / Tenant": both parties named means each does part of it.
  const cust = /customer|tenant|agency|consumer|mission owner/.test(s), prov = /\bcsp\b|provider|vendor/.test(s);
  if (cust && prov && !/not inherit/.test(s)) return "shared";
  if (/not inherit|^no\b|customer|tenant|agency|consumer|mission owner|^cust/.test(s)) return "customer";
  if (/inherit|^yes\b|^csp\b|provider|^(aws|azure|microsoft|google|gcp|oracle|ibm|salesforce)\b|service provider|^cloud$|^vendor$/.test(s)) return "inherited";
  return null;
}

/** Combine the responsibility of several rows (control parts) into one for the control. */
export function combine(a: Resp, b: Resp): Resp {
  if (a === b) return a;
  if (a === "na") return b;
  if (b === "na") return a;
  return "shared";
}

const X = (v: string | undefined) => /^\s*(x|✓|✔|yes|y|true|1)\s*$/i.test(v ?? "");

export const isCrmHeader = (row: string[]) => {
  const cells = row.map((c) => norm(c).toLowerCase());
  const id = cells.some((c) => /^(control(\s*(id|identifier|number|#|no\.?))?|nist\s*(control|id)|requirement\s*id|security control)$/.test(c));
  const resp = cells.some((c) => /responsib|inherit|shared|implementation type|designation|provided by|configured by/.test(c));
  return id && resp;
};

/** Read a CRM or CIS worksheet (first row is the header, as found by isCrmHeader). */
export function parseCrm(rows: string[][]): ParsedCrm {
  const top = rows[0];
  if (!top) throw new Error("The file is empty.");
  const head = top.map((c) => norm(c).toLowerCase());
  const find = (re: RegExp, not?: RegExp) => head.findIndex((h) => re.test(h) && !(not && not.test(h)));
  const idCol = find(/^(control(\s*(id|identifier|number|#|no\.?))?|nist\s*(control|id)|requirement\s*id|security control)$/);
  if (idCol < 0) throw new Error('No "Control ID" column was found.');
  const respCol = find(/can be inherited|responsib(le|ility)\s*(party|type|owner)?$|^responsibility|inheritance\s*(type|status)?$|implementation type|designation|^origination/, /customer.*responsib|description|statement|specific/);
  const custCol = find(/customer.*(responsib|implementation|guidance|requirement)|specific inheritance|agency.*responsib|tenant.*responsib/);
  const provCol = find(/(csp|provider|vendor|aws|azure|google|microsoft|oracle).*(implementation|responsib|description|statement)|provider statement|how.*(csp|provider)/, /customer/);
  // FedRAMP CIS-style flags: an "x" under each origination column.
  const flags = {
    inherited: find(/^inherited/), shared: find(/^shared/),
    customer: head.flatMap((h, i) => (/(provided|configured) by customer/.test(h) ? [i] : [])),
    provider: head.flatMap((h, i) => (/^service provider( (corporate|system specific|hybrid))?$/.test(h) ? [i] : [])),
  };
  const usesFlags = respCol < 0 && (flags.inherited >= 0 || flags.shared >= 0 || flags.customer.length > 0);
  if (respCol < 0 && !usesFlags) throw new Error('No responsibility column was found (for example "Can Be Inherited from CSP", "Responsibility", or Inherited/Shared columns).');

  const byId = new Map<string, CrmControl>();
  const skipped: string[] = [];
  for (const r of rows.slice(1)) {
    const rawId = norm(r[idCol]);
    if (!rawId) continue;
    const id = controlKey(rawId);
    let resp: Resp | null = null;
    if (usesFlags) {
      const cust = flags.customer.some((i) => X(r[i])), prov = flags.provider.some((i) => X(r[i]));
      resp = (flags.inherited >= 0 && X(r[flags.inherited])) ? "inherited" : (flags.shared >= 0 && X(r[flags.shared])) || (cust && prov) ? "shared" : cust ? "customer" : prov ? "inherited" : null;
    } else resp = classify(r[respCol] ?? "");
    if (!id || !resp) { if (skipped.length < 50) skipped.push(`${rawId}${resp ? "" : `: responsibility "${norm(r[respCol] ?? "") || "blank"}" not recognized`}`); continue; }
    const customer = custCol >= 0 ? norm(r[custCol]) : "", provider = provCol >= 0 ? norm(r[provCol]) : "";
    const cur = byId.get(id);
    if (!cur) byId.set(id, { id, resp, customer, provider, rows: 1 });
    else {
      cur.resp = combine(cur.resp, resp);
      cur.rows++;
      const part = rawId.replace(/^\s*[A-Za-z]{2}\s*-\s*\d+\s*(\(\s*\d+\s*\))?\s*/, "").trim();
      if (customer && !cur.customer.includes(customer)) cur.customer = [cur.customer, part ? `${part} ${customer}` : customer].filter(Boolean).join("\n");
      if (provider && !cur.provider.includes(provider)) cur.provider = [cur.provider, part ? `${part} ${provider}` : provider].filter(Boolean).join("\n");
    }
  }
  if (!byId.size) throw new Error("No controls with a recognizable responsibility were found.");
  const columns = [top[idCol], respCol >= 0 ? top[respCol] : "Inherited / Shared / Customer columns", custCol >= 0 ? top[custCol] : "", provCol >= 0 ? top[provCol] : ""].map(norm).filter(Boolean);
  return { controls: [...byId.values()].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true })), skipped, columns };
}

export type LocalCtl = { control_id: string; included: number; control_type: string; inherited_from: number | null; provider_id: number | null; impl_status: string };
export type CrmChange = { id: string; action: "Update" | "Unchanged" | "Not selected" | "Not applicable" | "Internal provider"; resp: Resp; type: string | null; fromType: string; setImplemented: boolean; customer: string; provider: string; note: string };

const TYPE: Record<Resp, string | null> = { inherited: "Common", shared: "Hybrid", customer: "System-Specific", na: null };

/**
 * What applying the CRM would change. Only controls selected for the system are touched; controls already inherited from an
 * internal common control provider are left alone. A fully inherited control that is still "Planned" becomes "Implemented"
 * (by the provider).
 */
export function crmPlan(crm: CrmControl[], local: LocalCtl[], providerId: number | null): CrmChange[] {
  const byId = new Map(local.map((l) => [l.control_id, l]));
  return crm.map((c) => {
    const l = byId.get(c.id);
    const base = { id: c.id, resp: c.resp, type: TYPE[c.resp], customer: c.customer, provider: c.provider, setImplemented: false };
    if (!l || !l.included) return { ...base, action: "Not selected" as const, fromType: "", note: "Not in this system's selected controls." };
    if (c.resp === "na") return { ...base, action: "Not applicable" as const, fromType: l.control_type, note: "The provider marks it not applicable; review it yourself." };
    if (l.inherited_from) return { ...base, action: "Internal provider" as const, fromType: l.control_type, note: "Already inherited from an internal common control provider; left as it is." };
    const setImplemented = c.resp === "inherited" && l.impl_status === "Planned";
    const same = l.control_type === base.type && (c.resp === "customer" || l.provider_id === providerId) && !setImplemented;
    return { ...base, setImplemented, action: same ? "Unchanged" as const : "Update" as const, fromType: l.control_type, note: "" };
  });
}

export type InheritedProvider = { id: number; name: string; ato_status: string; ato_expiration: string | null; disposed_at: string | null; controls: number };

/**
 * Internal common control providers this system inherits controls from whose own authorization no longer covers them:
 * decommissioned, never or not currently authorized, or past their authorization's end. The inherited controls rest on it.
 */
export function providerProblems(providers: InheritedProvider[], today: string): string[] {
  const out: string[] = [];
  const n = (k: number, still = false) => `${k} inherited control${k === 1 ? "" : "s"}${still ? " still" : ""} ${k === 1 ? "comes" : "come"} from it`;
  for (const p of providers) {
    if (p.disposed_at) out.push(`${p.name} is decommissioned, but ${n(p.controls, true)}.`);
    else if (!["ATO", "ATO with Conditions", "IATT"].includes(p.ato_status)) out.push(`${p.name} is not authorized (${p.ato_status}), but ${n(p.controls)}.`);
    else if (p.ato_expiration && p.ato_expiration < today) out.push(`${p.name}'s ${p.ato_status} ended ${p.ato_expiration}, but ${n(p.controls)}.`);
  }
  return out;
}
