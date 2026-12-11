// FedRAMP Marketplace data (FedRAMP/marketplace-fedramp-gov-data, data.json): the certification status of cloud service
// offerings, used to check the cloud providers a system inherits from (SA-9, CA-3). Pure.
// Fields read, as data.json publishes them: data.Products[].id (FedRAMP package ID), csp, cso, status, impact_level,
// auth_type, auth_date, annual_assessment, independent_assessor, service_model; meta.last_change.

import { isDate } from "./accred-core.ts";

export const MKT_URL = "https://raw.githubusercontent.com/FedRAMP/marketplace-fedramp-gov-data/main/data.json";

export type MktProduct = { id: string; csp: string; cso: string; status: string; impact: string; authType: string; authDate: string | null; annualAssessment: string; assessor: string; serviceModels: string[] };
export type MktData = { lastChange: string | null; products: MktProduct[] };

const str = (v: unknown, n = 300) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const day = (v: unknown) => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(str(v)); return m && isDate(m[1]) ? m[1] : null; };

/** Parse data.json as FedRAMP publishes it. Products without an ID are skipped. */
export function parseMarketplace(text: string): MktData & { skipped: number } {
  let j: { meta?: { last_change?: unknown }; data?: { Products?: unknown } };
  try { j = JSON.parse(text.replace(/^﻿/, "")); } catch { throw new Error("That file is not valid JSON."); }
  const list = j?.data?.Products;
  if (!Array.isArray(list)) throw new Error("No data.Products list found; is this the FedRAMP Marketplace data.json?");
  let skipped = 0;
  const by = new Map<string, MktProduct>();
  for (const p of list as Record<string, unknown>[]) {
    const id = str(p?.id, 40);
    if (!id) { skipped++; continue; }
    by.set(id, { id, csp: str(p.csp), cso: str(p.cso), status: str(p.status, 80), impact: str(p.impact_level, 40), authType: str(p.auth_type, 40), authDate: day(p.auth_date),
      annualAssessment: str(p.annual_assessment, 20), assessor: str(p.independent_assessor), serviceModels: Array.isArray(p.service_model) ? p.service_model.map((x) => str(x, 20)).filter(Boolean) : [] });
  }
  if (!by.size) throw new Error("The Marketplace data lists no products.");
  return { lastChange: str(j.meta?.last_change, 40) || null, products: [...by.values()], skipped };
}

/** FedRAMP impact levels as FIPS 199 levels: LI-SaaS and 20x Low are Low; 20x Moderate is Moderate. */
export function mktLevel(impact: string): "Low" | "Moderate" | "High" | null {
  const i = impact.replace(/^20x\s+/i, "").trim().toLowerCase();
  return i === "low" || i === "li-saas" ? "Low" : i === "moderate" ? "Moderate" : i === "high" ? "High" : null;
}
const RANK = { Low: 0, Moderate: 1, High: 2 } as const;

export type MktCheck = { state: "No FedRAMP ID" | "No Marketplace data" | "Not found" | "Authorized" | "Not authorized" | "Below impact"; tone: "" | "ok" | "warn" | "bad"; text: string };

/**
 * How a cloud provider a system relies on stands in the loaded Marketplace data. "Not found" means only that the ID isn't in
 * the loaded copy (pending verification), not that the offering lacks an authorization.
 */
export function mktCheck(fedrampId: string, p: MktProduct | undefined, loaded: boolean, systemImpact: string | null, asOf: string | null): MktCheck {
  const id = fedrampId.trim();
  const of = asOf ? ` (Marketplace data of ${asOf.slice(0, 10)})` : "";
  if (!id) return { state: "No FedRAMP ID", tone: "", text: "No FedRAMP package ID recorded." };
  if (!loaded) return { state: "No Marketplace data", tone: "", text: "No FedRAMP Marketplace data is loaded; an administrator loads it under Settings." };
  if (!p) return { state: "Not found", tone: "warn", text: `${id} isn't in the loaded Marketplace data${of}; check the ID on marketplace.fedramp.gov.` };
  const name = `${p.cso} (${p.csp})`;
  if (p.status !== "FedRAMP Authorized") return { state: "Not authorized", tone: "warn", text: `${name} is "${p.status}" in the Marketplace${of}, not FedRAMP Authorized.` };
  const lv = mktLevel(p.impact), sys = systemImpact as keyof typeof RANK | null;
  if (lv && sys && sys in RANK && RANK[lv] < RANK[sys]) return { state: "Below impact", tone: "bad", text: `${name} is authorized at ${p.impact}${of}, below this ${sys} system.` };
  return { state: "Authorized", tone: "ok", text: `${name}: FedRAMP Authorized at ${p.impact || "an unstated level"}${p.authDate ? ` since ${p.authDate}` : ""}${p.authType ? `, ${p.authType}` : ""}${of}.` };
}

