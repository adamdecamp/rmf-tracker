// CISA Known Exploited Vulnerabilities (KEV) catalog (BOD 22-01): parse the catalog (JSON or CSV) and match scan
// findings' CVEs to it. Pure.
import { parseCsv } from "./table-core.ts";
import { isDate } from "./accred-core.ts";

export const KEV_URL = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";

export type KevEntry = { cve: string; vendor: string; product: string; name: string; added: string; due: string; action: string; ransomware: boolean };
export type Catalog = { version: string; released: string | null; entries: KevEntry[] };

const CVE = /^CVE-\d{4}-\d{4,}$/;
export const normCve = (v: string) => { const c = v.trim().toUpperCase(); return CVE.test(c) ? c : null; };
const day = (v: unknown) => { const m = String(v ?? "").trim().match(/^(\d{4}-\d{2}-\d{2})/); return m && isDate(m[1]) ? m[1] : null; };

function entry(r: Record<string, unknown>): KevEntry | null {
  const cve = normCve(String(r.cveID ?? r.cveId ?? ""));
  const due = day(r.dueDate), added = day(r.dateAdded);
  if (!cve || !due || !added) return null;
  const t = (k: string) => String(r[k] ?? "").trim().slice(0, 500);
  return { cve, vendor: t("vendorProject"), product: t("product"), name: t("vulnerabilityName"), added, due, action: t("requiredAction"), ransomware: /^known$/i.test(String(r.knownRansomwareCampaignUse ?? "").trim()) };
}

/** Parse the catalog as CISA publishes it: the JSON feed, or the CSV with the same column names. */
export function parseKev(text: string): Catalog & { skipped: number } {
  const t = text.replace(/^﻿/, "").trim();
  let rows: Record<string, unknown>[], version = "", released: string | null = null;
  if (t.startsWith("{")) {
    let j: { catalogVersion?: string; dateReleased?: string; vulnerabilities?: unknown };
    try { j = JSON.parse(t); } catch { throw new Error("That file is not valid JSON."); }
    if (!Array.isArray(j.vulnerabilities)) throw new Error("No vulnerabilities list found; is this the CISA KEV catalog?");
    rows = j.vulnerabilities as Record<string, unknown>[];
    version = String(j.catalogVersion ?? "");
    released = day(j.dateReleased);
  } else {
    const csv = parseCsv(t);
    const head = (csv[0] ?? []).map((h) => h.trim());
    if (!head.includes("cveID") || !head.includes("dueDate")) throw new Error("The CSV needs the KEV columns cveID and dueDate.");
    rows = csv.slice(1).filter((r) => r.some((c) => c.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
  }
  const by = new Map<string, KevEntry>();
  let skipped = 0;
  for (const r of rows) { const e = entry(r); if (e) by.set(e.cve, e); else skipped++; }
  if (!by.size) throw new Error("No catalog entries with a CVE ID, date added and due date were found.");
  if (!released) released = [...by.values()].reduce((m, e) => (e.added > m ? e.added : m), "");
  return { version: version || released || "", released, entries: [...by.values()], skipped };
}

/** The KEV entries a finding's CVEs match, earliest due date first. */
export function kevMatches(cves: string[], kev: Map<string, KevEntry>): KevEntry[] {
  return [...new Set(cves.map((c) => normCve(c)).filter((c): c is string => !!c))].map((c) => kev.get(c)).filter((e): e is KevEntry => !!e).sort((a, b) => a.due.localeCompare(b.due));
}

/** Whether the scheduled KEV download is due: none has succeeded in 24 hours, and no attempt in the last hour. */
export function kevRefreshDue(lastOk: Date | null, lastTry: Date | null, now = new Date()): boolean {
  const h = 3_600_000;
  if (lastTry && now.getTime() - lastTry.getTime() < h) return false;
  return !lastOk || now.getTime() - lastOk.getTime() >= 24 * h;
}
