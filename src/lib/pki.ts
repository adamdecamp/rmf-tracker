import "server-only";
import fs from "node:fs";
import path from "node:path";
import { X509Certificate } from "node:crypto";
import { headers } from "next/headers";
import { DATA_DIR, getSetting, setSetting } from "./db";
import { audit } from "./auth";
import { networkMode, pkiFetch } from "./network";
import {
  parseCertBundle, parseCrl, validateClientCert, certIdentity, crlUrls, crlSignedBy, verifySignedCert, certFromProxyHeader,
  ocspUrls, ocspRequest, parseOcspResponse, ocspVerdict, crlRefreshDue,
  CERT_HEADER, CERT_SIG_HEADER, type Crl, type CertIdentity, type Revocation,
} from "./pki-core";

export const PKI_DIR = path.join(DATA_DIR, "pki");
export const TRUST_DIR = path.join(PKI_DIR, "trust");
/** Drop folder: operators (or a scheduled CRL sync job) can copy .crl files here directly. */
export const CRL_DIR = path.resolve(process.env.RMF_CRL_DIR ?? path.join(PKI_DIR, "crls"));

export type PkiConfig = { enabled: boolean; requireForUsers: boolean; revocation: Revocation };
export function pkiConfig(): PkiConfig {
  return {
    enabled: getSetting("cert_login") === "on",
    requireForUsers: getSetting("cert_required") === "1",
    revocation: getSetting("cert_revocation") === "off" ? "off" : "require",
  };
}

/** How client certificates reach the app: signed headers from the built-in TLS front, or a trusted reverse proxy. */
export function transport(): "front" | "proxy" | "none" {
  if (process.env.RMF_CERT_HMAC_KEY) return "front";
  if (process.env.RMF_CLIENT_CERT_HEADER) return "proxy";
  return "none";
}

/* ---------- trust store and CRLs (cached by directory mtime) ---------- */

type Cache = { key: string; pool: X509Certificate[]; crls: (Crl & { file: string })[]; at: number };
type G = typeof globalThis & { __pki?: Cache };

function dirKey(d: string) {
  if (!fs.existsSync(d)) return "none";
  return fs.readdirSync(d).map((f) => { const s = fs.statSync(path.join(d, f)); return `${f}:${s.size}:${s.mtimeMs}`; }).join("|");
}
/**
 * The directories are listed again at most every few seconds: pages that check every system's certificates call this
 * once per system. A change made here (import, removal, a CRL) takes effect at once; a file copied in by hand, within
 * seconds.
 */
const RELIST_MS = 5000;
const forget = () => { delete (globalThis as G).__pki; };
function load(): Cache {
  const was = (globalThis as G).__pki;
  if (was && Date.now() - was.at < RELIST_MS) return was;
  fs.mkdirSync(TRUST_DIR, { recursive: true });
  fs.mkdirSync(CRL_DIR, { recursive: true });
  const key = dirKey(TRUST_DIR) + "#" + dirKey(CRL_DIR);
  const g = globalThis as G;
  if (g.__pki?.key === key) { g.__pki.at = Date.now(); return g.__pki; }
  const pool: X509Certificate[] = [];
  for (const f of fs.readdirSync(TRUST_DIR)) { try { pool.push(...parseCertBundle(fs.readFileSync(path.join(TRUST_DIR, f)))); } catch { /* skip unreadable */ } }
  const crls: (Crl & { file: string })[] = [];
  for (const f of fs.readdirSync(CRL_DIR)) { try { crls.push({ ...parseCrl(fs.readFileSync(path.join(CRL_DIR, f))), file: f }); } catch { /* skip */ } }
  g.__pki = { key, pool, crls, at: Date.now() };
  return g.__pki;
}

/** The trust store's CA certificates, the loaded CRLs, and the trust store's SHA-256 fingerprints. */
export function trustMaterial() {
  const { pool, crls, key } = load();
  return { pool, crls, key, trusted: new Set(pool.map((c) => c.fingerprint256)) };
}

export function trustStore() {
  const { pool, crls } = load();
  return {
    cas: pool.map((c) => ({ subject: certIdentity(c).subject, cn: certIdentity(c).cn, root: c.checkIssued(c), validTo: c.validToDate.toISOString(), fingerprint: c.fingerprint256,
      crl: crls.filter((x) => crlSignedBy(x, c)).sort((a, b) => b.thisUpdate.getTime() - a.thisUpdate.getTime())[0] })),
    crls,
  };
}

const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80);

/** Import CA certificates; only CA certificates are kept. Returns counts. */
export function importTrust(name: string, data: Buffer) {
  const certs = parseCertBundle(data);
  const cas = certs.filter((c) => c.ca);
  if (!cas.length) throw new Error("The file contains no CA certificates.");
  fs.mkdirSync(TRUST_DIR, { recursive: true });
  for (const c of cas) fs.writeFileSync(path.join(TRUST_DIR, `${c.fingerprint256.replace(/:/g, "").slice(0, 32)}.pem`), c.toString());
  forget();
  return { imported: cas.length, skipped: certs.length - cas.length, name };
}
/** Remove a trusted CA by its SHA-256 fingerprint (hex, colons allowed): only a file in the trust store, and only one that is there. */
export function removeTrust(fingerprint: string) {
  const hex = fingerprint.trim().replace(/:/g, "");
  if (!/^[0-9A-Fa-f]{32,64}$/.test(hex)) throw new Error("That is not a certificate fingerprint.");
  const f = path.join(TRUST_DIR, `${hex.slice(0, 32).toUpperCase()}.pem`);
  if (!fs.existsSync(f)) throw new Error("That CA is not in the trust store.");
  fs.unlinkSync(f);
  forget();
}
export function importCrl(_name: string, data: Buffer) {
  const crl = parseCrl(data);
  const issuer = load().pool.find((c) => crlSignedBy(crl, c));
  if (!issuer) throw new Error("No imported CA signed this CRL. Import the issuing CA first.");
  fs.mkdirSync(CRL_DIR, { recursive: true });
  const file = `${safe(certIdentity(issuer).cn)}.crl`;
  fs.writeFileSync(path.join(CRL_DIR, file), crl.der);
  forget();
  return { file, revoked: crl.revoked.size, nextUpdate: crl.nextUpdate };
}

/** Connected mode: download CRLs from the distribution points named in imported CA and recent user certs. */
export async function refreshCrls() {
  if (networkMode() !== "connected") throw new Error("CRL download needs connected mode. In air-gapped mode copy CRLs into the CRL folder or upload them.");
  const urls = new Set<string>();
  for (const c of load().pool) for (const u of crlUrls(c)) urls.add(u);
  for (const u of (getSetting("crl_urls") ?? "").split(/\s+/).filter(Boolean)) urls.add(u);
  const results: string[] = [];
  for (const u of urls) {
    try { const out = importCrl(u, await pkiFetch(u)); results.push(`${out.file}: ok`); }
    catch (e) { results.push(`${u}: ${e instanceof Error ? e.message : e}`); }
  }
  return results;
}

/** Settings for the scheduled CRL download, and how the last one went. */
export function crlAutoState() {
  const d = (k: string) => { const v = getSetting(k); return v ? new Date(v) : null; };
  return { enabled: getSetting("crl_auto") === "1", lastOk: d("crl_auto_ok"), lastTry: d("crl_auto_try"), result: getSetting("crl_auto_result") ?? "" };
}

/** Download CRLs if the schedule says so (connected mode, turned on). Returns what was done, or null when not due. */
export async function scheduledCrlRefresh(now = new Date()) {
  const st = crlAutoState();
  if (!st.enabled || networkMode() !== "connected") return null;
  if (!crlRefreshDue(st.lastOk, st.lastTry, load().crls.map((c) => c.nextUpdate), now)) return null;
  setSetting("crl_auto_try", now.toISOString());
  let results: string[];
  try { results = await refreshCrls(); } catch (e) { results = [e instanceof Error ? e.message : String(e)]; }
  const ok = results.filter((r) => /: ok$/.test(r)).length;
  if (ok) setSetting("crl_auto_ok", now.toISOString());
  const summary = `${now.toISOString().slice(0, 16).replace("T", " ")} UTC: ${ok} of ${results.length} downloaded${results.length - ok ? `; ${results.filter((r) => !/: ok$/.test(r)).join("; ")}` : ""}`;
  setSetting("crl_auto_result", summary.slice(0, 2000));
  audit(null, "Refreshed CRLs (scheduled)", { details: results });
  return { ok, results };
}

type G3 = typeof globalThis & { __rmfCrlTimer?: NodeJS.Timeout };
export function ensureCrlScheduler() {
  const g = globalThis as G3;
  if (g.__rmfCrlTimer || process.env.RMF_DISABLE_SCHEDULER === "1" || process.env.NEXT_PHASE === "phase-production-build") return;
  const tick = () => { scheduledCrlRefresh().catch((e) => console.error("[crl]", e instanceof Error ? e.message : e)); };
  g.__rmfCrlTimer = setInterval(tick, 30 * 60_000);
  g.__rmfCrlTimer.unref?.();
  setTimeout(tick, 60_000).unref?.();
}

/* ---------- reading and validating the presented certificate ---------- */

export type Presented = { cert: X509Certificate; id: CertIdentity; valid: boolean; error?: string | undefined } | null;

export async function presentedCert(): Promise<Presented> {
  const h = await headers();
  let cert: X509Certificate | null = null;
  const mode = transport();
  if (mode === "front") {
    const b64 = h.get(CERT_HEADER), sig = h.get(CERT_SIG_HEADER);
    const der = b64 && sig ? verifySignedCert(process.env.RMF_CERT_HMAC_KEY!, b64, sig) : null;
    if (der) cert = new X509Certificate(der);
  } else if (mode === "proxy") {
    const v = h.get(process.env.RMF_CLIENT_CERT_HEADER!.toLowerCase());
    if (v) cert = certFromProxyHeader(v);
  }
  if (!cert) return null;
  const { pool, crls } = load();
  const r = validateClientCert(cert, pool, crls, pkiConfig().revocation);
  if (!r.ok && r.code && r.chain && r.chain.length > 1) {
    // No current CRL for the user's certificate: ask its OCSP responder, when the app may reach it.
    const o = await ocspStatus(cert, r.chain[1]);
    if (o.status === "good") {
      // OCSP vouches for the user's certificate only; the CA certificates above it are still checked against their CRLs.
      const rest = validateClientCert(cert, pool, crls, pkiConfig().revocation, new Date(), true);
      return { cert, id: certIdentity(cert), valid: rest.ok, error: rest.ok ? undefined : rest.error };
    }
    if (o.status === "revoked") return { cert, id: certIdentity(cert), valid: false, error: "This certificate has been revoked (OCSP)." };
    return { cert, id: certIdentity(cert), valid: false, error: `${r.error} ${"why" in o ? o.why : ""}`.trim() };
  }
  return { cert, id: certIdentity(cert), valid: r.ok, error: r.ok ? undefined : r.error };
}

type G2 = typeof globalThis & { __ocsp?: Map<string, { status: "good" | "revoked" | "undetermined"; why?: string; until: number }> };
/** How long an undetermined OCSP answer is remembered, so an unreachable responder doesn't slow every page that asks. */
const OCSP_RETRY_MS = 2 * 60_000;
/**
 * A certificate's status from its OCSP responder (from the certificate's AIA), in connected mode with the responder's host
 * on the allow list. Answers are cached until the response's nextUpdate (at most an hour). Anything other than a verified
 * good or revoked answer leaves the status undetermined, so sign-in still fails closed.
 */
export async function ocspStatus(leaf: X509Certificate, issuer: X509Certificate, now = new Date()): Promise<{ status: "good" | "revoked" } | { status: "undetermined"; why: string }> {
  const g = globalThis as G2;
  const cache = (g.__ocsp ??= new Map());
  const key = `${issuer.fingerprint256}|${leaf.serialNumber}`;
  const hit = cache.get(key);
  if (hit && hit.until > now.getTime()) return hit.status === "undetermined" ? { status: "undetermined", why: `${hit.why ?? ""} (remembered for up to two minutes)`.trim() } : { status: hit.status };
  const urls = ocspUrls(leaf);
  if (!urls.length) return { status: "undetermined", why: "The certificate names no OCSP responder." };
  if (networkMode() !== "connected") return { status: "undetermined", why: "OCSP needs connected mode." };
  const errors: string[] = [];
  let reached = false; // a responder was actually asked (not refused by the app's own network settings)
  for (const url of urls) {
    try {
      const allowed = (getSetting("allowed_hosts") ?? "").split(/[\s,]+/).includes(new URL(url).hostname);
      if (!allowed) { errors.push(`Outbound host ${new URL(url).hostname} is not on the allow list.`); continue; }
      reached = true;
      const body = await pkiFetch(url, { method: "POST", headers: { "Content-Type": "application/ocsp-request", Accept: "application/ocsp-response" }, body: new Uint8Array(ocspRequest(leaf, issuer)) }, 10_000, 1024 * 1024);
      const v = ocspVerdict(parseOcspResponse(body), leaf, issuer, now);
      if (!v.ok) { errors.push(v.error); continue; }
      if (v.status === "unknown") { errors.push("The OCSP responder doesn't know this certificate."); continue; }
      const until = Math.min(v.nextUpdate?.getTime() ?? now.getTime() + 3_600_000, now.getTime() + 3_600_000);
      cache.set(key, { status: v.status, until });
      return { status: v.status };
    } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); }
  }
  const why = `OCSP: ${errors.join(" ")}`;
  // Remember a responder's failure briefly; a refusal by the app's own settings is not remembered, so fixing it takes effect.
  if (reached) cache.set(key, { status: "undetermined", why, until: now.getTime() + OCSP_RETRY_MS });
  return { status: "undetermined", why };
}
