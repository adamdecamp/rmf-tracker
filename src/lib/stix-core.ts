// STIX 2.1 bundles (OASIS STIX Version 2.1), imported from file for threat-intelligence enrichment. Pure.
//
// Bundles are untrusted data. Indicator patterns are stored as text and never evaluated; nothing in a bundle changes a
// finding's status, severity or risk score. CVE references link intelligence to findings as context, with the
// object's source and dates. TAXII collection (a live feed) is not implemented: import exported bundles instead.

export const SPEC_VERSION = "2.1";
/** The STIX domain object types this app reads; others are counted and skipped. */
export const READ_TYPES = ["indicator", "vulnerability", "malware", "threat-actor", "intrusion-set", "campaign", "attack-pattern", "tool", "report"] as const;

/** The four TLP 1.0 marking definitions fixed by the STIX 2.1 specification (section 7.2.1.4). */
const TLP_IDS: Record<string, string> = {
  "marking-definition--613f2e26-407d-48c7-9eca-b8e91df99dc9": "TLP:WHITE",
  "marking-definition--34098fce-860f-48ae-8e50-ebd3cc5e41da": "TLP:GREEN",
  "marking-definition--f88d31f6-486f-44da-b317-01333bde0b82": "TLP:AMBER",
  "marking-definition--5e57c739-391a-4eb3-b6be-7d15ca92d5ed": "TLP:RED",
};

export type TiObject = {
  stix_id: string; type: string; spec_version: string; name: string; description: string;
  created: string | null; modified: string | null; valid_from: string | null; valid_until: string | null;
  cves: string[]; attack_ids: string[]; pattern: string; pattern_type: string; confidence: number | null; labels: string[]; marking: string;
};

const str = (v: unknown, max = 4000) => (typeof v === "string" ? v.slice(0, max) : "");
const ts = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) ? v.slice(0, 24) : null);
const CVE = /^CVE-\d{4}-\d{4,}$/i;

/* eslint-disable @typescript-eslint/no-explicit-any */
export function parseStixBundle(doc: any): { objects: TiObject[]; skipped: Record<string, number>; errors: string[]; bundleId: string } {
  const errors: string[] = [], skipped: Record<string, number> = {};
  if (!doc || doc.type !== "bundle" || !Array.isArray(doc.objects)) return { objects: [], skipped, errors: ["Not a STIX bundle: expected {\"type\": \"bundle\", \"objects\": [...]}."], bundleId: "" };
  // Markings defined inside the bundle (TLP 1.0 "definition_type: tlp", or a TLP 2.0 extension giving a name).
  const markings = new Map<string, string>(Object.entries(TLP_IDS));
  for (const o of doc.objects) if (o?.type === "marking-definition" && typeof o.id === "string") {
    const n = o.definition_type === "tlp" && o.definition?.tlp ? `TLP:${String(o.definition.tlp).toUpperCase()}` : str(o.name, 100);
    if (n) markings.set(o.id, n);
  }
  const objects: TiObject[] = [];
  for (const o of doc.objects) {
    if (!o || typeof o !== "object" || typeof o.type !== "string") { errors.push("An object without a type was skipped."); continue; }
    if (!(READ_TYPES as readonly string[]).includes(o.type)) { skipped[o.type] = (skipped[o.type] ?? 0) + 1; continue; }
    if (typeof o.id !== "string" || !o.id.startsWith(`${o.type}--`)) { errors.push(`A ${o.type} has no valid id; skipped.`); continue; }
    const sv = str(o.spec_version, 10);
    if (sv && sv !== SPEC_VERSION) { errors.push(`${o.id}: spec_version ${sv} is not 2.1; skipped.`); continue; }
    const refs: any[] = Array.isArray(o.external_references) ? o.external_references : [];
    const cves = new Set<string>(), attack = new Set<string>();
    for (const r of refs) {
      const id = str(r?.external_id, 40), src = str(r?.source_name, 60).toLowerCase();
      if (src === "cve" && CVE.test(id)) cves.add(id.toUpperCase());
      if (src === "mitre-attack" && /^T\d{4}(\.\d{3})?$|^TA\d{4}$|^S\d{4}$|^G\d{4}$/.test(id)) attack.add(id);
    }
    if (o.type === "vulnerability" && CVE.test(str(o.name, 40))) cves.add(str(o.name, 40).toUpperCase());
    const marks = (Array.isArray(o.object_marking_refs) ? o.object_marking_refs : []).map((m: unknown) => (typeof m === "string" ? markings.get(m) ?? `Unrecognized marking ${m.slice(0, 60)}` : "")).filter(Boolean);
    const conf = Number.isInteger(o.confidence) && o.confidence >= 0 && o.confidence <= 100 ? o.confidence : null;
    objects.push({
      stix_id: o.id.slice(0, 120), type: o.type, spec_version: sv || SPEC_VERSION, name: str(o.name, 300), description: str(o.description),
      created: ts(o.created), modified: ts(o.modified), valid_from: ts(o.valid_from), valid_until: ts(o.valid_until),
      cves: [...cves], attack_ids: [...attack],
      // Kept as text for the analyst; never evaluated.
      pattern: o.type === "indicator" ? str(o.pattern, 4000) : "", pattern_type: o.type === "indicator" ? str(o.pattern_type, 40) : "",
      confidence: conf, labels: [...(Array.isArray(o.labels) ? o.labels : []), ...(Array.isArray(o.indicator_types) ? o.indicator_types : []), ...(Array.isArray(o.malware_types) ? o.malware_types : [])].filter((x) => typeof x === "string").slice(0, 20),
      marking: [...new Set(marks)].join(", "),
    });
  }
  if (!objects.length && !errors.length) errors.push("The bundle has no objects this app reads (indicators, vulnerabilities, malware, threat actors, intrusion sets, campaigns, attack patterns, tools or reports).");
  return { objects, skipped, errors, bundleId: str(doc.id, 120) };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** A newer version of a STIX object (same id) replaces an older one; an older or equal one is ignored. */
export const isNewer = (incoming: string | null, stored: string | null) => !stored || (!!incoming && incoming > stored);
