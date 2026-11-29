import "server-only";
import { all, get, run, tx, getSetting, setSetting } from "./db";
import type { Catalog, KevEntry } from "./kev-core";
export * from "./kev-core";

type Row = Omit<KevEntry, "ransomware"> & { ransomware: number };

/** The loaded catalog by CVE ID; empty when none is loaded. */
export const kevMap = () => new Map(all<Row>("SELECT cve, vendor, product, name, added, due, action, ransomware FROM kev_catalog").map((r) => [r.cve, { ...r, ransomware: !!r.ransomware }]));

export function kevStatus() {
  const n = get<{ n: number }>("SELECT COUNT(*) AS n FROM kev_catalog")!.n;
  return { n, version: getSetting("kev_version") || null, released: getSetting("kev_released") || null, imported: getSetting("kev_imported_at") || null, source: getSetting("kev_source") || null };
}

/** Replace the catalog: CISA publishes it whole, so entries that disappear are dropped. */
export function saveKev(c: Catalog, source: string) {
  tx(() => {
    run("DELETE FROM kev_catalog");
    for (const e of c.entries) run("INSERT INTO kev_catalog(cve, vendor, product, name, added, due, action, ransomware) VALUES (?,?,?,?,?,?,?,?)", e.cve, e.vendor, e.product, e.name, e.added, e.due, e.action, e.ransomware ? 1 : 0);
    setSetting("kev_version", c.version);
    setSetting("kev_released", c.released ?? "");
    setSetting("kev_imported_at", new Date().toISOString().slice(0, 19).replace("T", " "));
    setSetting("kev_source", source.slice(0, 200));
  });
  return c.entries.length;
}

export function clearKev() {
  tx(() => { run("DELETE FROM kev_catalog"); for (const k of ["kev_version", "kev_released", "kev_imported_at", "kev_source"]) setSetting(k, ""); });
}
