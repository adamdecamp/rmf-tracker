// CAC/PIV certificate validation: trust bundles (PEM, DER, PKCS#7 .p7b), CRLs, chain building,
// revocation, extended key usage and DoD/PIV identity extraction. Pure: no I/O, no framework imports.
import crypto, { X509Certificate } from "node:crypto";

/* ---------- minimal DER reader ---------- */

type Tlv = { tag: number; start: number; hdr: number; len: number; end: number };

// A byte past the end reads as NaN, which behaves in the arithmetic below as the undefined a plain index gave.
const at8 = (b: Uint8Array, i: number) => b[i] ?? NaN;

function tlv(b: Uint8Array, off: number): Tlv {
  if (off + 2 > b.length) throw new Error("Truncated DER");
  const tag = at8(b, off);
  let len = at8(b, off + 1), hdr = 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 4) throw new Error("Unsupported DER length");
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + at8(b, off + 2 + i);
    hdr += n;
  }
  const end = off + hdr + len;
  if (end > b.length) throw new Error("Truncated DER");
  return { tag, start: off, hdr, len, end };
}
// A DER element the structure needs but the input lacks (kids(...)[n] past the end) is malformed input.
function need(t: Tlv | undefined): Tlv {
  if (!t) throw new Error("Malformed DER: an expected element is missing.");
  return t;
}
function kids(b: Uint8Array, el: Tlv | undefined): Tlv[] {
  const t = need(el);
  const out: Tlv[] = [];
  for (let o = t.start + t.hdr; o < t.end; ) { const c = tlv(b, o); out.push(c); o = c.end; }
  return out;
}
const bytes = (b: Uint8Array, el: Tlv | undefined) => { const t = need(el); return Buffer.from(b.subarray(t.start, t.end)); };
const body = (b: Uint8Array, el: Tlv | undefined) => { const t = need(el); return Buffer.from(b.subarray(t.start + t.hdr, t.end)); };

function oid(v: Buffer): string {
  const parts = [Math.floor(at8(v, 0) / 40), at8(v, 0) % 40];
  let n = 0;
  for (let i = 1; i < v.length; i++) { n = n * 128 + (at8(v, i) & 0x7f); if (!(at8(v, i) & 0x80)) { parts.push(n); n = 0; } }
  return parts.join(".");
}
function time(b: Uint8Array, el: Tlv | undefined): Date {
  const t = need(el);
  const s = body(b, t).toString("ascii");
  const m = t.tag === 0x17 ? s.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/) : s.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/);
  if (!m) throw new Error("Bad time");
  const y = t.tag === 0x17 ? (Number(m[1]) >= 50 ? 1900 : 2000) + Number(m[1]) : Number(m[1]);
  return new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])));
}
export const normSerial = (hex: string) => hex.replace(/[^0-9a-f]/gi, "").toUpperCase().replace(/^0+(?=.)/, "");

/* ---------- certificates ---------- */

/** Issuer/subject Name DER and extensions, which X509Certificate does not expose. */
export function certParts(c: X509Certificate) {
  const b = new Uint8Array(c.raw);
  const tbs = kids(b, tlv(b, 0))[0];
  const f = kids(b, tbs);
  const i = need(f[0]).tag === 0xa0 ? 1 : 0; // optional [0] version
  const exts = new Map<string, Buffer>();
  const extWrap = f.find((x) => x.tag === 0xa3);
  if (extWrap) for (const e of kids(b, kids(b, extWrap)[0])) { const p = kids(b, e); exts.set(oid(body(b, p[0])), body(b, p[p.length - 1])); }
  return { issuer: bytes(b, f[i + 2]), subject: bytes(b, f[i + 4]), exts };
}

/** CRL distribution point URLs (2.5.29.31), used to fetch CRLs in connected mode. */
export function crlUrls(c: X509Certificate): string[] {
  const v = certParts(c).exts.get("2.5.29.31");
  if (!v) return [];
  const out: string[] = [];
  const walk = (b: Uint8Array, t: Tlv) => {
    if (t.tag === 0x86) { const s = body(b, t).toString("ascii"); if (/^https?:\/\//i.test(s)) out.push(s); return; }
    if (t.tag & 0x20) for (const k of kids(b, t)) walk(b, k);
  };
  const b = new Uint8Array(v);
  walk(b, tlv(b, 0));
  return [...new Set(out)];
}

/** Read every certificate from PEM (certs or PKCS#7), DER certificate, or DER PKCS#7 (.p7b/.p7c). */
export function parseCertBundle(data: Buffer | string): X509Certificate[] {
  const buf = typeof data === "string" ? Buffer.from(data, "utf8") : data;
  const text = buf.toString("latin1");
  if (text.includes("-----BEGIN")) {
    const out: X509Certificate[] = [];
    for (const m of text.matchAll(/-----BEGIN (CERTIFICATE|PKCS7|CMS)-----([\s\S]*?)-----END \1-----/g)) {
      const der = Buffer.from((m[2] ?? "").replace(/[^A-Za-z0-9+/=]/g, ""), "base64");
      out.push(...(m[1] === "CERTIFICATE" ? [new X509Certificate(der)] : pkcs7Certs(der)));
    }
    if (!out.length) throw new Error("No certificates found in the PEM file.");
    return out;
  }
  try { return [new X509Certificate(buf)]; } catch { /* not a single DER certificate */ }
  return pkcs7Certs(buf);
}

function pkcs7Certs(der: Buffer): X509Certificate[] {
  const b = new Uint8Array(der);
  const ci = kids(b, tlv(b, 0));
  if (oid(body(b, ci[0])) !== "1.2.840.113549.1.7.2") throw new Error("Not a PKCS#7 SignedData bundle.");
  const sd = kids(b, kids(b, ci[1])[0]);
  const certSet = sd.find((x) => x.tag === 0xa0);
  if (!certSet) throw new Error("The PKCS#7 bundle contains no certificates.");
  return kids(b, certSet).filter((x) => x.tag === 0x30).map((x) => new X509Certificate(bytes(b, x)));
}

/* ---------- CRLs ---------- */

export type Crl = { issuer: Buffer; thisUpdate: Date; nextUpdate: Date | null; revoked: Set<string>; tbs: Buffer; sigOid: string; signature: Buffer; der: Buffer };

export function parseCrl(data: Buffer): Crl {
  let der = data;
  const text = data.toString("latin1");
  if (text.includes("-----BEGIN X509 CRL-----")) der = Buffer.from(((text.split("-----BEGIN X509 CRL-----")[1] ?? "").split("-----END")[0] ?? "").replace(/[^A-Za-z0-9+/=]/g, ""), "base64");
  const b = new Uint8Array(der);
  const [tbsT, algT, sigT] = kids(b, tlv(b, 0));
  const f = kids(b, tbsT);
  let i = need(f[0]).tag === 0x02 ? 1 : 0; // optional version
  i++; // signature algorithm
  const issuer = bytes(b, f[i++]);
  const thisUpdate = time(b, f[i++]);
  let nextUpdate: Date | null = null;
  const next = f[i];
  if (next && (next.tag === 0x17 || next.tag === 0x18)) nextUpdate = time(b, f[i++]);
  const revoked = new Set<string>();
  const list = f[i];
  if (list && list.tag === 0x30) for (const r of kids(b, list)) revoked.add(normSerial(body(b, kids(b, r)[0]).toString("hex")));
  const sig = body(b, sigT);
  return { issuer, thisUpdate, nextUpdate, revoked, tbs: bytes(b, tbsT), sigOid: oid(body(b, kids(b, algT)[0])), signature: sig.subarray(1), der };
}

const SIG_HASH: Record<string, string> = {
  "1.2.840.113549.1.1.5": "sha1", "1.2.840.113549.1.1.11": "sha256", "1.2.840.113549.1.1.12": "sha384", "1.2.840.113549.1.1.13": "sha512",
  "1.2.840.10045.4.1": "sha1", "1.2.840.10045.4.3.2": "sha256", "1.2.840.10045.4.3.3": "sha384", "1.2.840.10045.4.3.4": "sha512",
};
export function crlSignedBy(crl: Crl, issuer: X509Certificate) {
  const alg = SIG_HASH[crl.sigOid];
  if (!alg || !crl.issuer.equals(certParts(issuer).subject)) return false;
  try { return crypto.verify(alg, crl.tbs, issuer.publicKey, crl.signature); } catch { return false; }
}

/* ---------- validation ---------- */

const EKU_OK = new Set(["1.3.6.1.5.5.7.3.2", "1.3.6.1.4.1.311.20.2.2", "2.5.29.37.0", "2.16.840.1.101.3.6.8"]); // clientAuth, smartcardLogon, any, id-PIV-cardAuth
export type Revocation = "require" | "off";
export type CertCheck = { ok: true; chain: X509Certificate[] } | { ok: false; error: string; code?: "no-crl" | "stale-crl"; chain?: X509Certificate[] };

/** `leafGood`: the user's certificate was found not revoked by OCSP, so only the CA certificates above it are checked here. */
export function validateClientCert(leaf: X509Certificate, pool: X509Certificate[], crls: Crl[], revocation: Revocation, now = new Date(), leafGood = false): CertCheck {
  const inDate = (c: X509Certificate) => c.validFromDate <= now && now <= c.validToDate;
  if (!inDate(leaf)) return { ok: false, error: `The certificate is not valid on ${now.toISOString().slice(0, 10)} (valid ${leaf.validFrom} to ${leaf.validTo}).` };
  if (leaf.ca) return { ok: false, error: "A CA certificate cannot be used to sign in." };
  const eku = leaf.keyUsage;
  if (Array.isArray(eku) && eku.length && !eku.some((o) => EKU_OK.has(o))) return { ok: false, error: "This certificate is not an authentication certificate (wrong extended key usage). Choose the authentication (not email) certificate from your card." };
  const chain = [leaf];
  for (let cur = leaf; ; ) {
    if (chain.length > 8) return { ok: false, error: "Certificate chain is too long." };
    const parent = pool.find((c) => c.ca && cur.checkIssued(c) && inDate(c) && cur.verify(c.publicKey));
    if (!parent) return { ok: false, error: `No trusted issuer found for "${cur.issuer.split("\n").find((l) => l.startsWith("CN="))?.slice(3) ?? cur.issuer}". Import that CA under Settings & data → CAC/PIV.` };
    if (parent.fingerprint256 === cur.fingerprint256) break; // reached a self-signed anchor
    chain.push(parent);
    if (parent.checkIssued(parent) && parent.verify(parent.publicKey)) break;
    cur = parent;
  }
  const root = chain.at(-1) ?? leaf; // chain starts with leaf
  if (!(root.checkIssued(root) && root.verify(root.publicKey))) return { ok: false, error: "The certificate chain does not end at an imported root CA." };
  if (revocation === "require") {
    for (let k = leafGood ? 1 : 0; k < chain.length - 1; k++) {
      const cert = chain[k], issuer = chain[k + 1];
      if (!cert || !issuer) continue; // k + 1 < chain.length, so both exist
      const crl = crls.filter((x) => crlSignedBy(x, issuer)).sort((a, b) => b.thisUpdate.getTime() - a.thisUpdate.getTime())[0];
      const who = issuer.subject.split("\n").find((l) => l.startsWith("CN="))?.slice(3) ?? "issuer";
      // The user certificate's CRL is mandatory (fail closed). CA certificates are checked when an
      // authority revocation list for their issuer is loaded.
      if (!crl && k > 0) continue;
      // For the user's own certificate, say why, with the chain, so sign-in can ask an OCSP responder instead.
      if (!crl) return { ok: false, error: `No CRL is loaded for ${who}, so revocation cannot be checked.`, code: "no-crl", chain };
      if (crl.nextUpdate && crl.nextUpdate < now) return { ok: false, error: `The CRL for ${who} expired ${crl.nextUpdate.toISOString().slice(0, 16).replace("T", " ")} UTC. An administrator must load a current CRL.`, ...(k === 0 ? { code: "stale-crl" as const, chain } : {}) };
      if (crl.revoked.has(normSerial(cert.serialNumber))) return { ok: false, error: k === 0 ? "This certificate has been revoked." : `An issuing CA (${cert.subject.split("\n").find((l) => l.startsWith("CN="))?.slice(3)}) has been revoked.` };
    }
  }
  return { ok: true, chain };
}

/* ---------- identity ---------- */

export type CertIdentity = { cn: string; subject: string; issuer: string; serial: string; fingerprint: string; edipi: string | null; upn: string | null; email: string | null; validTo: string };

/** DoD CAC: CN "LAST.FIRST.MIDDLE.1234567890" (EDIPI). PIV: SAN UPN (e.g. 1234567890@mil or user@agency.gov). */
export function certIdentity(c: X509Certificate): CertIdentity {
  const lines = c.subject.split("\n");
  const cn = lines.find((l) => l.startsWith("CN="))?.slice(3) ?? "";
  const san = c.subjectAltName ?? "";
  const upn = san.match(/othername:\s*UPN:+([^,\s]+)/i)?.[1] ?? null;
  const email = san.match(/email:([^,\s]+)/i)?.[1] ?? null;
  const edipi = cn.match(/\.(\d{10})$/)?.[1] ?? upn?.match(/^(\d{10})@mil$/i)?.[1] ?? null;
  return { cn, subject: lines.reverse().join(", "), issuer: c.issuer.split("\n").reverse().join(", "), serial: normSerial(c.serialNumber), fingerprint: c.fingerprint256, edipi, upn: upn?.toLowerCase() ?? null, email: email?.toLowerCase() ?? null, validTo: c.validToDate.toISOString() };
}

/* ---------- header forwarding from the TLS front ---------- */

export const CERT_HEADER = "x-rmf-client-cert";
export const CERT_SIG_HEADER = "x-rmf-client-cert-sig";
export const signCert = (key: string, der: Buffer) => crypto.createHmac("sha256", key).update(der).digest("base64");
export function verifySignedCert(key: string, b64: string, sig: string): Buffer | null {
  const der = Buffer.from(b64, "base64");
  const want = Buffer.from(signCert(key, der)), got = Buffer.from(sig);
  return want.length === got.length && crypto.timingSafeEqual(want, got) ? der : null;
}

/** Reverse-proxy header: base64 DER (IIS ARR X-ARR-ClientCert) or URL-escaped PEM (nginx $ssl_client_escaped_cert). */
export function certFromProxyHeader(v: string): X509Certificate | null {
  try {
    let s = v.trim();
    if (s.startsWith("%2D") || s.startsWith("-----")) s = decodeURIComponent(s);
    if (s.startsWith("-----BEGIN")) return parseCertBundle(s)[0] ?? null;
    return new X509Certificate(Buffer.from(s.replace(/\s+/g, ""), "base64"));
  } catch { return null; }
}

/* ---------- chain check for the certificate inventory ---------- */

export type ChainStatus = "Trusted" | "Chained" | "Incomplete" | "Signature invalid" | "Self-signed" | "Revoked";
const cnOf = (dn: string) => dn.split("\n").find((l) => l.startsWith("CN="))?.slice(3) ?? dn.replace(/\n/g, ", ");

/**
 * Where an inventoried certificate's chain leads, checked once when it is uploaded (the file isn't kept). Unlike sign-in
 * (validateClientCert) it makes no decision about use: it reports whether each signature verifies up to a root, whether
 * that root is in the app's trust store (`trusted`, by SHA-256 fingerprint), and what a loaded CRL from the issuer says.
 * `pool` holds the CA certificates from the same file and the trust store.
 */
export function inventoryChain(leaf: X509Certificate, pool: X509Certificate[], crls: Crl[], trusted: Set<string>, now = new Date()): { status: ChainStatus; detail: string; issuer?: X509Certificate } {
  if (leaf.checkIssued(leaf)) {
    let ok = false; try { ok = leaf.verify(leaf.publicKey); } catch { /* unsupported key */ }
    return ok ? { status: "Self-signed", detail: "Signed by its own key; nothing above it to check." } : { status: "Signature invalid", detail: "Names itself as issuer, but its own key doesn't verify its signature." };
  }
  const chain = [leaf];
  for (let cur = leaf; chain.length <= 8; ) {
    // Candidates by name; the issuer is the one that passes OpenSSL's issuer check (name and key identifiers) and whose
    // key verifies the signature. A same-named CA that fails is reported as such.
    const named = pool.filter((c) => c.ca && c.subject === cur.issuer);
    if (!named.length) return { status: "Incomplete", detail: `No CA certificate for "${cnOf(cur.issuer)}" was in the file or the trust store, so the chain stops ${chain.length === 1 ? "at this certificate" : `at "${cnOf(cur.subject)}"`}.`, ...(chain.length > 1 ? { issuer: chain[1] } : {}) };
    const parent = named.find((c) => { try { return cur.checkIssued(c) && cur.verify(c.publicKey); } catch { return false; } });
    if (!parent) return { status: "Signature invalid", detail: `"${cnOf(cur.issuer)}" is named as issuer, but its key doesn't verify ${chain.length === 1 ? "this certificate's" : `"${cnOf(cur.subject)}"'s`} signature.` };
    chain.push(parent);
    if (parent.checkIssued(parent)) break;
    cur = parent;
  }
  const root = chain.at(-1) ?? leaf; // chain starts with leaf
  if (!root.checkIssued(root)) return { status: "Incomplete", detail: "The chain is longer than eight certificates." };
  const path = chain.slice(1).map((c) => cnOf(c.subject)).join(" → ");
  const expiredCa = chain.slice(1).find((c) => c.validToDate < now);
  // Revocation of the certificate itself, from a CRL its issuer signed, when one is loaded.
  const issuer = chain[1] ?? root; // the loop above only stops once it has added an issuer
  const crl = crls.filter((x) => crlSignedBy(x, issuer)).sort((a, b) => b.thisUpdate.getTime() - a.thisUpdate.getTime())[0];
  const day = (d: Date) => d.toISOString().slice(0, 10);
  if (crl && crl.revoked.has(normSerial(leaf.serialNumber))) return { status: "Revoked", detail: `Listed as revoked on the CRL from "${cnOf(issuer.subject)}" issued ${day(crl.thisUpdate)}.`, issuer };
  const rev = !crl ? `No CRL from "${cnOf(issuer.subject)}" is loaded, so revocation wasn't checked.`
    : crl.nextUpdate && crl.nextUpdate < now ? `Not on the CRL from "${cnOf(issuer.subject)}", but that CRL expired ${day(crl.nextUpdate)}.`
    : `Not revoked on the CRL from "${cnOf(issuer.subject)}" issued ${day(crl.thisUpdate)}.`;
  const ca = expiredCa ? ` "${cnOf(expiredCa.subject)}" in the chain expired ${day(expiredCa.validToDate)}.` : "";
  return trusted.has(root.fingerprint256)
    ? { status: "Trusted", detail: `Chains to ${path}, a root in the app's trust store. ${rev}${ca}`, issuer }
    : { status: "Chained", detail: `Chains to ${path}, which isn't in the app's trust store (Settings & data → CAC/PIV), so the root itself wasn't vouched for. ${rev}${ca}`, issuer };
}

/* ---------- OCSP (RFC 6960) ---------- */

// A minimal DER writer for the request: SEQUENCE, OCTET STRING, INTEGER, OID and NULL.
const derLen = (n: number) => (n < 0x80 ? Buffer.from([n]) : (() => { const out: number[] = []; for (let v = n; v > 0; v = Math.floor(v / 256)) out.unshift(v & 0xff); return Buffer.from([0x80 | out.length, ...out]); })());
const der = (tag: number, ...parts: Buffer[]) => { const v = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag]), derLen(v.length), v]); };
const SHA1_ALG = der(0x30, der(0x06, Buffer.from([0x2b, 0x0e, 0x03, 0x02, 0x1a])), Buffer.from([0x05, 0x00])); // 1.3.14.3.2.26, NULL

/** The issuer's name and key hashes for a CertID (SHA-1, as RFC 6960 responders universally support). */
function certIdHashes(issuer: X509Certificate) {
  const nameHash = crypto.createHash("sha1").update(certParts(issuer).subject).digest();
  const spki = new Uint8Array(issuer.publicKey.export({ type: "spki", format: "der" }));
  const bits = body(spki, kids(spki, tlv(spki, 0))[1]).subarray(1); // subjectPublicKey BIT STRING without the unused-bits byte
  return { nameHash, keyHash: crypto.createHash("sha1").update(bits).digest() };
}
const serialDer = (hex: string) => { let v = Buffer.from(hex.replace(/[^0-9a-f]/gi, "").padStart(2, "0").replace(/^(.(..)*)$/, "0$1"), "hex"); if ((v[0] ?? 0) & 0x80) v = Buffer.concat([Buffer.from([0]), v]); return v; };

/** An OCSP request (DER) for one certificate, without a nonce (DoD responders commonly serve pre-produced responses). */
export function ocspRequest(leaf: X509Certificate, issuer: X509Certificate): Buffer {
  const { nameHash, keyHash } = certIdHashes(issuer);
  const certId = der(0x30, SHA1_ALG, der(0x04, nameHash), der(0x04, keyHash), der(0x02, serialDer(leaf.serialNumber)));
  return der(0x30, der(0x30, der(0x30, der(0x30, certId))));
}

/** OCSP responder URLs from the certificate's Authority Information Access extension. */
export function ocspUrls(c: X509Certificate): string[] {
  return [...new Set([...(c.infoAccess ?? "").matchAll(/OCSP - URI:(https?:\/\/\S+)/gi)].map((m) => m[1] ?? ""))];
}

function genTime(b: Uint8Array, t: Tlv | undefined): Date {
  const m = body(b, t).toString("ascii").match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\.\d+)?Z$/);
  if (!m) throw new Error("Bad time");
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])));
}

export type OcspSingle = { nameHash: Buffer; keyHash: Buffer; serial: string; status: "good" | "revoked" | "unknown"; revokedAt: Date | null; thisUpdate: Date; nextUpdate: Date | null };
export type OcspResponse = { status: number; tbs: Buffer; sigOid: string; signature: Buffer; certs: X509Certificate[]; byName: Buffer | null; byKeyHash: Buffer | null; producedAt: Date; responses: OcspSingle[] };
const OCSP_STATUS = ["successful", "malformedRequest", "internalError", "tryLater", "", "sigRequired", "unauthorized"];

/** Parse an OCSP response (DER). Throws on anything that isn't a basic OCSP response. */
export function parseOcspResponse(data: Buffer): OcspResponse {
  const b = new Uint8Array(data);
  const top = kids(b, tlv(b, 0));
  const status = body(b, top[0])[0];
  if (status !== 0) throw new Error(`The OCSP responder answered ${(status !== undefined && OCSP_STATUS[status]) || `status ${status}`}.`);
  const rb = kids(b, kids(b, top[1])[0]); // [0] EXPLICIT ResponseBytes
  if (oid(body(b, rb[0])) !== "1.3.6.1.5.5.7.48.1.1") throw new Error("Not a basic OCSP response.");
  const inner = body(b, rb[1]);
  const ib = new Uint8Array(inner);
  const basic = kids(ib, tlv(ib, 0));
  const [tbsT, algT, sigT] = basic;
  const f = kids(ib, tbsT);
  let i = need(f[0]).tag === 0xa0 ? 1 : 0; // [0] version
  const rid = need(f[i++]);
  const byName = rid.tag === 0xa1 ? bytes(ib, kids(ib, rid)[0]) : null;
  const byKeyHash = rid.tag === 0xa2 ? body(ib, kids(ib, rid)[0]) : null;
  const producedAt = genTime(ib, f[i++]);
  const responses: OcspSingle[] = kids(ib, f[i]).map((sr) => {
    const p = kids(ib, sr);
    const cid = kids(ib, p[0]);
    const cs = need(p[1]);
    const status = cs.tag === 0x80 ? "good" : cs.tag === 0xa1 ? "revoked" : "unknown";
    const revokedAt = status === "revoked" ? genTime(ib, kids(ib, cs)[0]) : null;
    const nu = p.find((x, k) => k > 2 && x.tag === 0xa0);
    return { nameHash: body(ib, cid[1]), keyHash: body(ib, cid[2]), serial: normSerial(body(ib, cid[3]).toString("hex")), status, revokedAt, thisUpdate: genTime(ib, p[2]), nextUpdate: nu ? genTime(ib, kids(ib, nu)[0]) : null };
  });
  const certWrap = basic.find((x) => x.tag === 0xa0);
  const certs = certWrap ? kids(ib, kids(ib, certWrap)[0]).map((c) => new X509Certificate(bytes(ib, c))) : [];
  return { status, tbs: bytes(ib, tbsT), sigOid: oid(body(ib, kids(ib, algT)[0])), signature: body(ib, sigT).subarray(1), certs, byName, byKeyHash, producedAt, responses };
}

const OCSP_SIGNING = "1.3.6.1.5.5.7.3.9";
/** Allowed clock difference when judging an OCSP response's times. */
export const OCSP_SKEW_MS = 5 * 60_000;

/**
 * What a parsed OCSP response says about `leaf`, after checking it: signed by the issuer or by a responder certificate the
 * issuer issued for OCSP signing (RFC 6960 4.2.2.2), for this certificate's CertID, and current (thisUpdate not in the
 * future, nextUpdate not past).
 */
export function ocspVerdict(r: OcspResponse, leaf: X509Certificate, issuer: X509Certificate, now = new Date()): { ok: true; status: "good" | "revoked" | "unknown"; revokedAt: Date | null; nextUpdate: Date | null } | { ok: false; error: string } {
  const alg = SIG_HASH[r.sigOid];
  if (!alg) return { ok: false, error: "The OCSP response uses a signature algorithm this app doesn't check." };
  const verifies = (k: X509Certificate) => { try { return crypto.verify(alg, r.tbs, k.publicKey, r.signature); } catch { return false; } };
  let signer: X509Certificate | null = null;
  if (verifies(issuer)) signer = issuer;
  else {
    const delegated = r.certs.find((c) => {
      const eku = c.keyUsage;
      return Array.isArray(eku) && eku.includes(OCSP_SIGNING) && c.checkIssued(issuer) && (() => { try { return c.verify(issuer.publicKey); } catch { return false; } })()
        && c.validFromDate.getTime() <= now.getTime() + OCSP_SKEW_MS && now <= c.validToDate && verifies(c);
    });
    signer = delegated ?? null;
  }
  if (!signer) return { ok: false, error: "The OCSP response isn't signed by the issuing CA or a responder it authorized." };
  const { nameHash, keyHash } = certIdHashes(issuer);
  const one = r.responses.find((s) => s.serial === normSerial(leaf.serialNumber) && s.nameHash.equals(nameHash) && s.keyHash.equals(keyHash));
  if (!one) return { ok: false, error: "The OCSP response doesn't cover this certificate." };
  if (one.thisUpdate.getTime() > now.getTime() + OCSP_SKEW_MS) return { ok: false, error: "The OCSP response is dated in the future." };
  if (one.nextUpdate && one.nextUpdate.getTime() < now.getTime() - OCSP_SKEW_MS) return { ok: false, error: `The OCSP response expired ${one.nextUpdate.toISOString().slice(0, 16).replace("T", " ")} UTC.` };
  return { ok: true, status: one.status, revokedAt: one.revokedAt, nextUpdate: one.nextUpdate };
}

/* ---------- scheduled CRL download ---------- */

/** Hours between scheduled CRL downloads; sooner when a loaded CRL is this close to its next update; at most one try an hour. */
export const CRL_REFRESH = { everyHours: 12, beforeNextUpdateHours: 6, retryHours: 1 };

/**
 * Whether a scheduled CRL download is due: none has succeeded in the last 12 hours, or a loaded CRL's next update is within
 * 6 hours (or past). Never more than one attempt an hour, so an unreachable host isn't hammered.
 */
export function crlRefreshDue(lastOk: Date | null, lastTry: Date | null, nextUpdates: (Date | null)[], now = new Date()): boolean {
  const h = 3_600_000;
  if (lastTry && now.getTime() - lastTry.getTime() < CRL_REFRESH.retryHours * h) return false;
  if (!lastOk || now.getTime() - lastOk.getTime() >= CRL_REFRESH.everyHours * h) return true;
  return nextUpdates.some((d) => d && d.getTime() - now.getTime() < CRL_REFRESH.beforeNextUpdateHours * h);
}
