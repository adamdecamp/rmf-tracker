import "server-only";
import { all, get, run, tx, getSetting, setSetting } from "./db";
import { parseKev, kevRefreshDue, KEV_URL, type Catalog, type KevEntry } from "./kev-core";
import { networkMode, outboundFetch } from "./network";
import { audit } from "./auth";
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

/** The scheduled download's setting and how the last one went. */
export function kevAutoState() {
  const d = (k: string) => { const v = getSetting(k); return v ? new Date(v) : null; };
  return { enabled: getSetting("kev_auto") === "1", lastOk: d("kev_auto_ok"), lastTry: d("kev_auto_try"), result: getSetting("kev_auto_result") ?? "" };
}

/**
 * Download the catalog from CISA if the schedule says so (connected mode, turned on, www.cisa.gov on the allow list). The
 * stored catalog is replaced only when CISA's version differs. Returns what happened, or null when not due.
 */
export async function scheduledKevRefresh(now = new Date()) {
  const st = kevAutoState();
  if (!st.enabled || networkMode() !== "connected" || !kevRefreshDue(st.lastOk, st.lastTry, now)) return null;
  setSetting("kev_auto_try", now.toISOString());
  const at = now.toISOString().slice(0, 16).replace("T", " ") + " UTC";
  try {
    const res = await outboundFetch(KEV_URL);
    const c = parseKev(await res.text());
    const before = getSetting("kev_version") ?? "";
    const changed = c.version !== before;
    if (changed) saveKev(c, "CISA feed (scheduled)");
    setSetting("kev_auto_ok", now.toISOString());
    setSetting("kev_auto_result", `${at}: ${changed ? `loaded catalog ${c.version}, ${c.entries.length} entries` : `catalog ${c.version} already loaded`}`);
    if (changed) audit(null, "Loaded CISA KEV catalog (scheduled)", { details: { version: c.version, entries: c.entries.length, previous: before || undefined } });
    return { changed, version: c.version };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    setSetting("kev_auto_result", `${at}: failed: ${msg}`.slice(0, 1000));
    audit(null, "CISA KEV download failed (scheduled)", { details: { error: msg } });
    return { changed: false, error: msg };
  }
}

type G = typeof globalThis & { __rmfKevTimer?: NodeJS.Timeout };
export function ensureKevScheduler() {
  const g = globalThis as G;
  if (g.__rmfKevTimer || process.env.RMF_DISABLE_SCHEDULER === "1" || process.env.NEXT_PHASE === "phase-production-build") return;
  const tick = () => { scheduledKevRefresh().catch((e) => console.error("[kev]", e instanceof Error ? e.message : e)); };
  g.__rmfKevTimer = setInterval(tick, 30 * 60_000);
  g.__rmfKevTimer.unref?.();
  setTimeout(tick, 90_000).unref?.();
}
