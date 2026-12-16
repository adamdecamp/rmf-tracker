import "server-only";
import { all, getSetting } from "./db";
import { pkiConfig, trustMaterial } from "./pki";
import { crlUrls, ocspUrls, parseCertBundle } from "./pki-core";
import { hostNeeds, hostsOf, refusedHosts } from "./hosts-core";
import { KEV_URL } from "./kev-core";
import { MKT_URL } from "./fedramp-mkt-core";
import { fixedConnectorUrls } from "./integ-connectors";
import { upstreamSource } from "./posture-pull";
import { targetUrls, COLLAB_KINDS } from "./collab-core";
import { isOneOf } from "./guards-core";

const allowList = () => (getSetting("allowed_hosts") ?? "").split(/[\s,]+/).filter(Boolean);

/**
 * The outbound hosts the current configuration needs (from what is turned on, the trust store's certificates, kept
 * inventory certificates and ServiceNow pulls) plus hosts refused recently (connector errors, scheduled downloads).
 */
export function outboundNeeds() {
  const needs: { host: string; why: string }[] = [];
  const need = (urls: string[], why: string) => { for (const h of hostsOf(urls)) needs.push({ host: h, why }); };
  if (getSetting("kev_auto") === "1") need([KEV_URL], "CISA KEV daily download");
  if (getSetting("mkt_auto") === "1") need([MKT_URL], "FedRAMP Marketplace daily download");
  const pk = pkiConfig();
  const crlAuto = getSetting("crl_auto") === "1";
  const { pool } = trustMaterial();
  if (pk.enabled || crlAuto) {
    for (const c of pool) need(crlUrls(c), "CRL download (a trusted CA's distribution point)");
    need((getSetting("crl_urls") ?? "").split(/\s+/).filter(Boolean), "CRL download (extra address)");
  }
  if (pk.enabled && pk.revocation === "require") for (const c of pool) need(ocspUrls(c), "OCSP at CAC/PIV sign-in (named in a trusted CA's certificate)");
  for (const r of all<{ pem: string }>("SELECT pem FROM certificates WHERE pem <> '' AND status = 'In use'")) {
    try { const [leaf] = parseCertBundle(r.pem); if (leaf) need(ocspUrls(leaf), "OCSP for the certificate inventory"); } catch { /* unreadable copy */ }
  }
  // Enabled connectors: addresses in their settings (base URLs, instances), and the vendor hosts they call for the
  // chosen cloud or region (Microsoft sign-in and APIs, Mimecast gateways).
  for (const c of all<{ name: string; impl: string; config: string }>("SELECT name, impl, config FROM integ_connectors WHERE enabled = 1")) {
    try {
      const cfg = JSON.parse(c.config) as Record<string, string | undefined>;
      need([...Object.values(cfg).filter((v): v is string => typeof v === "string" && /^https?:\/\//i.test(v)), ...fixedConnectorUrls(c.impl, cfg)], `Connector: ${c.name}`);
    } catch { /* bad config */ }
  }
  for (const p of all<{ source: string; config: string }>("SELECT source, config FROM grc_pulls")) {
    try { need([JSON.parse(p.config).instance], `ServiceNow pull (${p.source})`); } catch { /* bad config */ }
  }
  for (const s of all<{ name: string; url: string; enabled: number }>("SELECT name, url, enabled FROM posture_sources")) if (s.enabled) need([s.url], `Posture report pull: ${s.name}`);
  // Collaboration tools: the Teams webhook's host is read from its environment variable (the URL itself is a secret).
  for (const t of all<{ kind: string; name: string; config: string }>("SELECT kind, name, config FROM collab_targets WHERE enabled = 1")) {
    try { const cfg = JSON.parse(t.config) as Record<string, string>; if (isOneOf(COLLAB_KINDS, t.kind)) need(targetUrls(t.kind, cfg, t.kind === "teams" ? process.env[cfg.webhookEnv ?? ""] : undefined), `Collaboration tool: ${t.name}`); } catch { /* bad config */ }
  }
  const up = upstreamSource();
  if (up) need([up.url], "Posture targets pull from the organization above");
  const refused: { host: string; why: string }[] = [];
  for (const c of all<{ name: string; last_error: string | null }>("SELECT name, last_error FROM integ_connectors WHERE enabled = 1 AND last_error IS NOT NULL"))
    for (const h of refusedHosts([c.last_error ?? ""])) refused.push({ host: h, why: `Connector: ${c.name}` });
  for (const h of refusedHosts([getSetting("crl_auto_result") ?? ""])) refused.push({ host: h, why: "Scheduled CRL download" });
  for (const h of refusedHosts([getSetting("kev_auto_result") ?? ""])) refused.push({ host: h, why: "CISA KEV daily download" });
  for (const h of refusedHosts([getSetting("mkt_auto_result") ?? ""])) refused.push({ host: h, why: "FedRAMP Marketplace daily download" });
  for (const h of refusedHosts([getSetting("fr26_latest_error") ?? ""])) refused.push({ host: h, why: "FedRAMP rules release check" });
  for (const s of all<{ name: string; last_result: string }>("SELECT name, last_result FROM posture_sources WHERE last_result LIKE '%failed%'"))
    for (const h of refusedHosts([s.last_result])) refused.push({ host: h, why: `Posture report pull: ${s.name}` });
  if (up && /failed/.test(up.last_result)) for (const h of refusedHosts([up.last_result])) refused.push({ host: h, why: "Posture targets pull from the organization above" });
  return hostNeeds(needs, refused, allowList());
}
