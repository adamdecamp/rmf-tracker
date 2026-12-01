import "server-only";
import fs from "node:fs";
import path from "node:path";
import { X509Certificate } from "node:crypto";
import { headers } from "next/headers";
import { DATA_DIR, getSetting } from "./db";
import { networkMode, outboundFetch } from "./network";
import {
  parseCertBundle, parseCrl, validateClientCert, certIdentity, crlUrls, crlSignedBy, verifySignedCert, certFromProxyHeader,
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

type Cache = { key: string; pool: X509Certificate[]; crls: (Crl & { file: string })[] };
type G = typeof globalThis & { __pki?: Cache };

function dirKey(d: string) {
  if (!fs.existsSync(d)) return "none";
  return fs.readdirSync(d).map((f) => { const s = fs.statSync(path.join(d, f)); return `${f}:${s.size}:${s.mtimeMs}`; }).join("|");
}
function load(): Cache {
  fs.mkdirSync(TRUST_DIR, { recursive: true });
  fs.mkdirSync(CRL_DIR, { recursive: true });
  const key = dirKey(TRUST_DIR) + "#" + dirKey(CRL_DIR);
  const g = globalThis as G;
  if (g.__pki?.key === key) return g.__pki;
  const pool: X509Certificate[] = [];
  for (const f of fs.readdirSync(TRUST_DIR)) { try { pool.push(...parseCertBundle(fs.readFileSync(path.join(TRUST_DIR, f)))); } catch { /* skip unreadable */ } }
  const crls: (Crl & { file: string })[] = [];
  for (const f of fs.readdirSync(CRL_DIR)) { try { crls.push({ ...parseCrl(fs.readFileSync(path.join(CRL_DIR, f))), file: f }); } catch { /* skip */ } }
  g.__pki = { key, pool, crls };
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
  return { imported: cas.length, skipped: certs.length - cas.length, name };
}
export function removeTrust(fingerprint: string) {
  const f = path.join(TRUST_DIR, `${fingerprint.replace(/:/g, "").slice(0, 32)}.pem`);
  if (fs.existsSync(f)) fs.unlinkSync(f);
}
export function importCrl(name: string, data: Buffer) {
  const crl = parseCrl(data);
  const issuer = load().pool.find((c) => crlSignedBy(crl, c));
  if (!issuer) throw new Error("No imported CA signed this CRL. Import the issuing CA first.");
  fs.mkdirSync(CRL_DIR, { recursive: true });
  const file = `${safe(certIdentity(issuer).cn)}.crl`;
  fs.writeFileSync(path.join(CRL_DIR, file), crl.der);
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
    try { const r = await outboundFetch(u); const out = importCrl(u, Buffer.from(await r.arrayBuffer())); results.push(`${out.file}: ok`); }
    catch (e) { results.push(`${u}: ${e instanceof Error ? e.message : e}`); }
  }
  return results;
}

/* ---------- reading and validating the presented certificate ---------- */

export type Presented = { cert: X509Certificate; id: CertIdentity; valid: boolean; error?: string } | null;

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
  return { cert, id: certIdentity(cert), valid: r.ok, error: r.ok ? undefined : r.error };
}
