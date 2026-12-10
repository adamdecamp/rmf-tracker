import "server-only";
import { all, get, run, tx, getSetting, setSetting } from "./db";
import { systemRows } from "./org-batch";
import { MKT_URL, parseMarketplace, mktCheck, type MktData, type MktProduct } from "./fedramp-mkt-core";
import { kevRefreshDue } from "./kev-core";
import { networkMode, outboundFetch } from "./network";
import { audit } from "./auth";
export * from "./fedramp-mkt-core";

type Row = { id: string; csp: string; cso: string; status: string; impact: string; auth_type: string; auth_date: string | null; annual_assessment: string; assessor: string; service_models: string };
const toProduct = (r: Row): MktProduct => ({ id: r.id, csp: r.csp, cso: r.cso, status: r.status, impact: r.impact, authType: r.auth_type, authDate: r.auth_date,
  annualAssessment: r.annual_assessment, assessor: r.assessor, serviceModels: JSON.parse(r.service_models || "[]") });

export const mktProduct = (id: string) => { const r = get<Row>("SELECT * FROM fedramp_marketplace WHERE id = ?", id.trim()); return r ? toProduct(r) : undefined; };
/** Offerings for the ID picker: ID, offering and provider. */
export const mktOptions = () => all<{ id: string; cso: string; csp: string; status: string }>("SELECT id, cso, csp, status FROM fedramp_marketplace ORDER BY csp, cso");

export function mktStatus() {
  const n = get<{ n: number }>("SELECT COUNT(*) AS n FROM fedramp_marketplace")!.n;
  return { n, lastChange: getSetting("mkt_last_change") || null, imported: getSetting("mkt_imported_at") || null, source: getSetting("mkt_source") || null };
}

/** Replace the loaded data: FedRAMP publishes the whole list, so offerings that disappear are dropped. */
export function saveMarketplace(d: MktData, source: string) {
  tx(() => {
    run("DELETE FROM fedramp_marketplace");
    for (const p of d.products) run("INSERT INTO fedramp_marketplace(id, csp, cso, status, impact, auth_type, auth_date, annual_assessment, assessor, service_models) VALUES (?,?,?,?,?,?,?,?,?,?)",
      p.id, p.csp, p.cso, p.status, p.impact, p.authType, p.authDate, p.annualAssessment, p.assessor, JSON.stringify(p.serviceModels));
    setSetting("mkt_last_change", d.lastChange ?? "");
    setSetting("mkt_imported_at", new Date().toISOString().slice(0, 19).replace("T", " "));
    setSetting("mkt_source", source.slice(0, 200));
  });
  return d.products.length;
}

export function clearMarketplace() {
  tx(() => { run("DELETE FROM fedramp_marketplace"); for (const k of ["mkt_last_change", "mkt_imported_at", "mkt_source"]) setSetting(k, ""); });
}

/** Download data.json from FedRAMP's repository now (connected mode, raw.githubusercontent.com allowed). */
export async function downloadMarketplace(source: string) {
  const d = parseMarketplace(await (await outboundFetch(MKT_URL)).text());
  return { n: saveMarketplace(d, source), lastChange: d.lastChange };
}

/** Each cloud provider of a system, with its check against the loaded data. */
export function providerMarketplace(systemId: number, systemImpact: string | null) {
  const st = mktStatus();
  return systemRows<{ id: number; name: string; fedramp_id: string }>("mktProviders", systemId, "system_id", (where, by) => `SELECT id, name, fedramp_id${by ? ", system_id" : ""} FROM external_providers WHERE ${where} ORDER BY ${by}name`, true)
    .map((p) => ({ ...p, product: p.fedramp_id ? mktProduct(p.fedramp_id) : undefined, check: mktCheck(p.fedramp_id, p.fedramp_id ? mktProduct(p.fedramp_id) : undefined, st.n > 0, systemImpact, st.lastChange) }));
}

export function mktAutoState() {
  const d = (k: string) => { const v = getSetting(k); return v ? new Date(v) : null; };
  return { enabled: getSetting("mkt_auto") === "1", lastOk: d("mkt_auto_ok"), lastTry: d("mkt_auto_try"), result: getSetting("mkt_auto_result") ?? "" };
}

/** The daily download, on the KEV schedule (daily; a failure is retried after an hour). Null when not due. */
export async function scheduledMarketplaceRefresh(now = new Date()) {
  const st = mktAutoState();
  if (!st.enabled || networkMode() !== "connected" || !kevRefreshDue(st.lastOk, st.lastTry, now)) return null;
  setSetting("mkt_auto_try", now.toISOString());
  const at = now.toISOString().slice(0, 16).replace("T", " ") + " UTC";
  try {
    const d = parseMarketplace(await (await outboundFetch(MKT_URL)).text());
    const before = getSetting("mkt_last_change") ?? "";
    const changed = (d.lastChange ?? "") !== before || !mktStatus().n;
    if (changed) saveMarketplace(d, "FedRAMP Marketplace data (scheduled)");
    setSetting("mkt_auto_ok", now.toISOString());
    setSetting("mkt_auto_result", `${at}: ${changed ? `loaded ${d.products.length} offerings (data of ${d.lastChange ?? "unstated date"})` : "data unchanged"}`);
    if (changed) audit(null, "Loaded FedRAMP Marketplace data (scheduled)", { details: { offerings: d.products.length, lastChange: d.lastChange } });
    return { changed, n: d.products.length };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    setSetting("mkt_auto_result", `${at}: failed: ${msg}`.slice(0, 1000));
    audit(null, "FedRAMP Marketplace download failed (scheduled)", { details: { error: msg } });
    return { changed: false, error: msg };
  }
}

type G = typeof globalThis & { __rmfMktTimer?: NodeJS.Timeout };
export function ensureMarketplaceScheduler() {
  const g = globalThis as G;
  if (g.__rmfMktTimer || process.env.RMF_DISABLE_SCHEDULER === "1" || process.env.NEXT_PHASE === "phase-production-build") return;
  const tick = () => { scheduledMarketplaceRefresh().catch((e) => console.error("[marketplace]", e instanceof Error ? e.message : e)); };
  g.__rmfMktTimer = setInterval(tick, 30 * 60_000);
  g.__rmfMktTimer.unref?.();
  setTimeout(tick, 120_000).unref?.();
}
