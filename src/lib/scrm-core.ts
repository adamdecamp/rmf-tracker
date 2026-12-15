// Supply chain risk management (SR-3, SR-4, SR-5, SR-6, SR-11; CM-8; EO 14028): SBOM parsing, SBOM quality against the
// NTIA minimum elements, vulnerability data carried in the SBOM (CycloneDX VEX), and prohibited-source checks. Pure.
import { parseXml, kids, kid, textOf, type XNode } from "./xml-core.ts";
import { addMonths } from "./reviews-core.ts";

export type Pkg = { ref: string; name: string; version: string; supplier: string; purl: string; cpe: string; licenses: string; hash: string };
export type Vuln = { id: string; source: string; severity: string; state: string; affects: string[]; detail: string };
export type Sbom = { format: "CycloneDX" | "SPDX"; specVersion: string; serial: string; created: string; authors: string; subject: string; packages: Pkg[]; vulns: Vuln[] };

const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const noAssert = (s: string) => (/^(NOASSERTION|NONE)$/i.test(s) ? "" : s);
/** SPDX "Organization: Acme Corp (x@y)" / "Person: ..." → "Acme Corp". */
const spdxActor = (s: string) => noAssert(s).replace(/^(Organization|Person|Tool):\s*/i, "").replace(/\s*\([^)]*\)\s*$/, "").trim();

function cdxLicenses(c: Record<string, unknown>) {
  return arr(c.licenses).map((l) => { const o = obj(l), lic = obj(o.license); return str(o.expression) || str(lic.id) || str(lic.name); }).filter(Boolean).join(" OR ");
}

function parseCycloneDx(d: Record<string, unknown>): Sbom {
  const meta = obj(d.metadata);
  const tools = meta.tools;
  const toolNames = (Array.isArray(tools) ? tools : arr(obj(tools).components)).map((t) => [str(obj(t).vendor), str(obj(t).name), str(obj(t).version)].filter(Boolean).join(" ")).filter(Boolean);
  const authors = [...arr(meta.authors).map((a) => str(obj(a).name)), ...toolNames].filter(Boolean).join("; ") || str(obj(meta.manufacture).name) || str(obj(meta.supplier).name);
  const subj = obj(meta.component);
  const packages: Pkg[] = [];
  const walk = (list: unknown[]) => {
    for (const x of list) {
      const c = obj(x);
      if (!str(c.name)) continue;
      const hashes = arr(c.hashes).map((h) => obj(h)).find((h) => /SHA-?(256|384|512)/i.test(str(h.alg)));
      packages.push({
        ref: str(c["bom-ref"]) || str(c.purl) || `${str(c.name)}@${str(c.version)}`, name: str(c.name), version: str(c.version),
        supplier: str(obj(c.supplier).name) || str(c.publisher) || str(obj(c.manufacturer).name) || str(c.author), purl: str(c.purl), cpe: str(c.cpe),
        licenses: cdxLicenses(c), hash: hashes ? `${str(hashes.alg)}:${str(hashes.content)}` : "",
      });
      walk(arr(c.components));
    }
  };
  walk(arr(d.components));
  const vulns: Vuln[] = arr(d.vulnerabilities).map((x) => {
    const v = obj(x), a = obj(v.analysis);
    const sev = arr(v.ratings).map((r) => str(obj(r).severity).toLowerCase()).filter(Boolean);
    const order = ["critical", "high", "medium", "low", "info", "none", "unknown"];
    return {
      id: str(v.id), source: str(obj(v.source).name), severity: sev.sort((p, q) => order.indexOf(p) - order.indexOf(q))[0] ?? "unknown",
      state: str(a.state) || "in_triage", affects: arr(v.affects).map((r) => str(obj(r).ref)).filter(Boolean), detail: str(a.detail) || str(v.description).slice(0, 500),
    };
  }).filter((v) => v.id);
  return { format: "CycloneDX", specVersion: str(d.specVersion), serial: str(d.serialNumber), created: str(meta.timestamp), authors, subject: [str(subj.name), str(subj.version)].filter(Boolean).join(" "), packages, vulns };
}

/**
 * A CycloneDX XML BOM (schema 1.0 to 1.6) in the shape of its JSON form, so both are read the same way: components and
 * their nesting, suppliers, hashes, licenses, package URLs and CPEs, tools in either the old <tool> or the newer
 * <components> form, and vulnerabilities with their VEX analysis.
 */
function cdxXmlToJson(bom: XNode): Record<string, unknown> {
  const t = (n: XNode | undefined, k: string) => textOf(n, k);
  const named = (n: XNode | undefined) => (n ? { name: t(n, "name") } : undefined);
  const comp = (c: XNode): Record<string, unknown> => ({
    "bom-ref": c.attrs["bom-ref"] ?? "", type: c.attrs.type ?? "", group: t(c, "group"), name: t(c, "name"), version: t(c, "version"),
    supplier: named(kid(c, "supplier")), manufacturer: named(kid(c, "manufacturer")), publisher: t(c, "publisher"), author: t(c, "author"),
    purl: t(c, "purl"), cpe: t(c, "cpe"),
    hashes: kids(kid(c, "hashes"), "hash").map((h) => ({ alg: h.attrs.alg ?? "", content: h.text.trim() })),
    licenses: (kid(c, "licenses")?.children ?? []).map((l) => (l.name === "expression" ? { expression: l.text.trim() } : { license: { id: t(l, "id"), name: t(l, "name") } })),
    components: kids(kid(c, "components"), "component").map(comp),
  });
  const meta = kid(bom, "metadata"), tools = kid(meta, "tools"), subject = kid(meta, "component");
  const spec = Object.entries(bom.attrs).filter(([k]) => k === "xmlns" || k.startsWith("xmlns:")).map(([, v]) => /cyclonedx\.org\/schema\/bom\/(\d+(?:\.\d+)*)/.exec(v)?.[1]).find(Boolean) ?? "";
  return {
    bomFormat: "CycloneDX", specVersion: spec, serialNumber: bom.attrs.serialNumber ?? "", version: bom.attrs.version ?? "",
    metadata: {
      timestamp: t(meta, "timestamp"),
      tools: [...kids(tools, "tool").map((x) => ({ vendor: t(x, "vendor"), name: t(x, "name"), version: t(x, "version") })),
        ...kids(kid(tools, "components"), "component").map((x) => ({ name: t(x, "name"), version: t(x, "version") }))],
      authors: kids(kid(meta, "authors"), "author").map((a) => ({ name: t(a, "name") })),
      manufacture: named(kid(meta, "manufacture")), supplier: named(kid(meta, "supplier")), component: subject ? comp(subject) : {},
    },
    components: kids(kid(bom, "components"), "component").map(comp),
    vulnerabilities: kids(kid(bom, "vulnerabilities"), "vulnerability").map((v) => ({
      id: t(v, "id"), source: named(kid(v, "source")), description: t(v, "description"),
      ratings: kids(kid(v, "ratings"), "rating").map((r) => ({ severity: t(r, "severity") })),
      analysis: { state: t(kid(v, "analysis"), "state"), detail: t(kid(v, "analysis"), "detail") },
      affects: kids(kid(v, "affects"), "target").map((x) => ({ ref: t(x, "ref") })),
    })),
  };
}

function spdxRefs(refs: unknown[]) {
  let purl = "", cpe = "";
  for (const r of refs) { const o = obj(r), t = str(o.referenceType).toLowerCase(); if (t === "purl") purl ||= str(o.referenceLocator); else if (t.startsWith("cpe")) cpe ||= str(o.referenceLocator); }
  return { purl, cpe };
}

function parseSpdxJson(d: Record<string, unknown>): Sbom {
  const ci = obj(d.creationInfo);
  const describes = new Set(arr(d.documentDescribes).map(str));
  const pkgs = arr(d.packages).map((x) => obj(x));
  const subject = pkgs.find((p) => describes.has(str(p.SPDXID)));
  const packages: Pkg[] = pkgs.filter((p) => str(p.name)).map((p) => {
    const { purl, cpe } = spdxRefs(arr(p.externalRefs));
    const ck = arr(p.checksums).map((c) => obj(c)).find((c) => /SHA(256|384|512)/i.test(str(c.algorithm)));
    return {
      ref: str(p.SPDXID) || `${str(p.name)}@${str(p.versionInfo)}`, name: str(p.name), version: noAssert(str(p.versionInfo)), supplier: spdxActor(str(p.supplier)) || spdxActor(str(p.originator)),
      purl, cpe, licenses: noAssert(str(p.licenseConcluded)) || noAssert(str(p.licenseDeclared)), hash: ck ? `${str(ck.algorithm)}:${str(ck.checksumValue)}` : "",
    };
  });
  return { format: "SPDX", specVersion: str(d.spdxVersion), serial: str(d.documentNamespace), created: str(ci.created), authors: arr(ci.creators).map((c) => spdxActor(str(c))).filter(Boolean).join("; "), subject: subject ? [str(subject.name), noAssert(str(subject.versionInfo))].filter(Boolean).join(" ") : str(d.name), packages, vulns: [] };
}

function parseSpdxTagValue(text: string): Sbom {
  const doc: Record<string, string> = {}, creators: string[] = [];
  const packages: Pkg[] = [];
  let cur: Pkg | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const m = /^([A-Za-z]+):\s?(.*)$/.exec(raw.trim());
    if (!m) continue;
    const [, k = "", v = ""] = m;
    if (k === "PackageName") { cur = { ref: "", name: v.trim(), version: "", supplier: "", purl: "", cpe: "", licenses: "", hash: "" }; packages.push(cur); continue; }
    if (!cur) { if (k === "Creator") creators.push(spdxActor(v)); else doc[k] ??= v.trim(); continue; }
    if (k === "SPDXID") cur.ref = v.trim();
    else if (k === "PackageVersion") cur.version = noAssert(v.trim());
    else if (k === "PackageSupplier") cur.supplier = spdxActor(v);
    else if (k === "PackageOriginator" && !cur.supplier) cur.supplier = spdxActor(v);
    else if (k === "PackageLicenseConcluded" || (k === "PackageLicenseDeclared" && !cur.licenses)) cur.licenses = noAssert(v.trim()) || cur.licenses;
    else if (k === "PackageChecksum" && /^SHA(256|384|512):/i.test(v.trim()) && !cur.hash) cur.hash = v.trim().replace(/:\s*/, ":");
    else if (k === "ExternalRef") { const [, type, loc] = v.trim().split(/\s+/); if (/^purl$/i.test(type ?? "")) cur.purl ||= loc ?? ""; else if (/^cpe/i.test(type ?? "")) cur.cpe ||= loc ?? ""; }
  }
  for (const p of packages) p.ref ||= `${p.name}@${p.version}`;
  return { format: "SPDX", specVersion: doc.SPDXVersion ?? "", serial: doc.DocumentNamespace ?? "", created: doc.Created ?? "", authors: creators.filter(Boolean).join("; "), subject: doc.DocumentName ?? "", packages, vulns: [] };
}

/** Read a CycloneDX (JSON or XML) or SPDX 2.x (JSON or tag-value) SBOM. */
export function parseSbom(text: string): Sbom {
  const t = text.replace(/^﻿/, "").trim();
  if (t.startsWith("{")) {
    let d: Record<string, unknown>;
    try { d = JSON.parse(t); } catch { throw new Error("The file is not valid JSON."); }
    if (str(d.bomFormat) === "CycloneDX") return parseCycloneDx(d);
    if (str(d.spdxVersion).startsWith("SPDX-")) return parseSpdxJson(d);
    throw new Error("This JSON is neither a CycloneDX nor an SPDX document.");
  }
  if (/^SPDXVersion:/m.test(t)) return parseSpdxTagValue(t);
  if (t.startsWith("<")) {
    if (/spdx\.org\/rdf/i.test(t)) throw new Error("SPDX RDF/XML is not supported: export the SBOM as SPDX JSON or tag-value.");
    const root = parseXml(t);
    if (root.name === "bom" && Object.entries(root.attrs).some(([k, v]) => (k === "xmlns" || k.startsWith("xmlns:")) && /cyclonedx\.org\/schema\/bom/.test(v))) return parseCycloneDx(cdxXmlToJson(root));
    throw new Error("This XML isn't a CycloneDX BOM.");
  }
  throw new Error("Not a recognized SBOM. Use CycloneDX (JSON or XML), or SPDX 2.x as JSON or tag-value.");
}

/** NTIA minimum elements (2021): per package supplier, name, version and a unique identifier; per document author and timestamp. */
export function sbomQuality(s: Sbom) {
  const n = s.packages.length;
  const noSupplier = s.packages.filter((p) => !p.supplier).length, noVersion = s.packages.filter((p) => !p.version).length, noId = s.packages.filter((p) => !p.purl && !p.cpe && !p.hash).length;
  const issues: string[] = [];
  if (!s.authors) issues.push("No SBOM author or generating tool.");
  if (!s.created) issues.push("No creation timestamp.");
  if (!n) issues.push("No packages listed.");
  if (noSupplier) issues.push(`${noSupplier} of ${n} packages have no supplier.`);
  if (noVersion) issues.push(`${noVersion} of ${n} packages have no version.`);
  if (noId) issues.push(`${noId} of ${n} packages have no unique identifier (purl, CPE or hash).`);
  return { packages: n, noSupplier, noVersion, noId, issues, meetsMinimum: !issues.length };
}

/** VEX analysis states that mean the vulnerability needs no action. Anything else (exploitable, in triage, unstated) is open. */
export const CLOSED_STATES = new Set(["resolved", "resolved_with_pedigree", "false_positive", "not_affected"]);
export const isOpenVuln = (v: Pick<Vuln, "state">) => !CLOSED_STATES.has(v.state);

/* ---------- prohibited sources ---------- */

export type Prohibited = { name: string; pattern: string; basis: string };
/** Covered entities under federal law. Defaults only: administrators add their own (for example agency or FCC Covered List entries). */
export const DEFAULT_PROHIBITED: Prohibited[] = [
  { name: "Huawei", pattern: "huawei", basis: "FY2019 NDAA §889; FAR 52.204-25" },
  { name: "ZTE", pattern: "zte", basis: "FY2019 NDAA §889; FAR 52.204-25" },
  { name: "Hytera", pattern: "hytera", basis: "FY2019 NDAA §889; FAR 52.204-25" },
  { name: "Hikvision", pattern: "hikvision", basis: "FY2019 NDAA §889; FAR 52.204-25" },
  { name: "Dahua", pattern: "dahua", basis: "FY2019 NDAA §889; FAR 52.204-25" },
  { name: "Kaspersky", pattern: "kaspersky", basis: "FY2018 NDAA §1634; FAR 52.204-23" },
];

/** Whole-word, case-insensitive match of a vendor or supplier against the list. */
export function prohibitedMatch(text: string, list: Prohibited[]): Prohibited | null {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  return list.find((p) => p.pattern.trim() && t.includes(` ${p.pattern.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `)) ?? null;
}

export function parseProhibited(json: string | undefined): Prohibited[] {
  try {
    const v = json ? JSON.parse(json) : null;
    if (Array.isArray(v)) return v.filter((p) => p && typeof p.name === "string" && typeof p.pattern === "string").map((p) => ({ name: p.name, pattern: p.pattern, basis: String(p.basis ?? "") }));
  } catch { /* defaults */ }
  return DEFAULT_PROHIBITED;
}

/* ---------- supplier assessments (SR-6) ---------- */

export const CRITICALITY = ["High", "Moderate", "Low"] as const;
export const ASSESSMENT_RESULTS = ["Acceptable", "Acceptable with conditions", "Not acceptable", "Not assessed"] as const;
/** How often a supplier is reassessed, by criticality. */
export const REASSESS_MONTHS: Record<string, number> = { High: 12, Moderate: 24, Low: 36 };

/* ---------- across systems ---------- */

export type ScrmFacts = {
  software: { id: number }[]; sbomComponentIds: (number | null)[]; sboms: number;
  vulns: { severity: string; state: string; poam_id: number | null }[];
  suppliers: { name: string; criticality: string; last_assessed: string | null }[];
  vendors: string[]; prohibited: number;
};
export type ScrmSummary = {
  prohibited: number; sboms: number; openVulns: number; openSevere: number; openSevereUntracked: number;
  softwareWithoutSbom: number; suppliers: number; suppliersOverdue: number; vendorsNotInRegister: number;
};

/**
 * The counts a system's supply chain tab shows, from its facts: software components with no SBOM, open SBOM vulnerabilities
 * (critical and high, and those not on the POA&M), suppliers of High or Moderate criticality never assessed or past their
 * reassessment date, and inventory vendors (as recorded, blank ones left out) missing from the supplier register.
 */
export function scrmSummary(f: ScrmFacts, today: string): ScrmSummary {
  const covered = new Set(f.sbomComponentIds.filter(Boolean));
  const open = f.vulns.filter(isOpenVuln), severe = open.filter((v) => v.severity === "critical" || v.severity === "high");
  const registered = new Set(f.suppliers.map((s) => s.name.toLowerCase()));
  const vendors = [...new Set(f.vendors.map((v) => v.trim()))];
  return {
    prohibited: f.prohibited, sboms: f.sboms, openVulns: open.length, openSevere: severe.length, openSevereUntracked: severe.filter((v) => !v.poam_id).length,
    softwareWithoutSbom: f.software.filter((c) => !covered.has(c.id)).length, suppliers: f.suppliers.length,
    suppliersOverdue: f.suppliers.filter((s) => s.criticality !== "Low" && (!s.last_assessed || addMonths(s.last_assessed, REASSESS_MONTHS[s.criticality] ?? 24) < today)).length,
    vendorsNotInRegister: vendors.filter((v) => !registered.has(v.toLowerCase())).length,
  };
}

export const SCRM_FILTERS = [["attention", "Need attention"], ["prohibited", "Prohibited sources"], ["severe", "Critical or high vulnerabilities"], ["suppliers", "Supplier reassessment due"], ["nosbom", "Software without an SBOM"], ["register", "Vendors not in the register"], ["all", "All systems"]] as const;
export type ScrmFilter = (typeof SCRM_FILTERS)[number][0];
export const scrmFilterOf = (v: string | null | undefined): ScrmFilter => (SCRM_FILTERS.some(([k]) => k === v) ? v as ScrmFilter : "attention");

/** Whether a system's summary shows under a filter. Need attention: a prohibited source, a critical or high vulnerability off the POA&M, or a supplier reassessment due. */
export function scrmMatches(s: ScrmSummary, f: ScrmFilter): boolean {
  if (f === "all") return true;
  if (f === "prohibited") return s.prohibited > 0;
  if (f === "severe") return s.openSevere > 0;
  if (f === "suppliers") return s.suppliersOverdue > 0;
  if (f === "nosbom") return s.softwareWithoutSbom > 0;
  if (f === "register") return s.vendorsNotInRegister > 0;
  return s.prohibited > 0 || s.openSevereUntracked > 0 || s.suppliersOverdue > 0;
}

const scrmRank = (s: ScrmSummary) => (s.prohibited ? 0 : s.openSevereUntracked ? 1 : s.suppliersOverdue ? 2 : 3);
/** Prohibited sources first, then critical or high vulnerabilities off the POA&M, then supplier reassessments due; most first within each. */
export const scrmOrder = (a: ScrmSummary, b: ScrmSummary) =>
  scrmRank(a) - scrmRank(b) || b.prohibited - a.prohibited || b.openSevereUntracked - a.openSevereUntracked || b.suppliersOverdue - a.suppliersOverdue || b.openSevere - a.openSevere;

export const SCRM_CSV_HEAD = ["Prohibited sources", "SBOMs", "Open vulnerabilities", "Critical or high open", "Critical or high not on the POA&M", "Software without an SBOM", "Suppliers", "Supplier reassessments due", "Vendors not in the register"];
export const scrmCsvRow = (s: ScrmSummary) => [s.prohibited, s.sboms, s.openVulns, s.openSevere, s.openSevereUntracked, s.softwareWithoutSbom, s.suppliers, s.suppliersOverdue, s.vendorsNotInRegister].map(String);
