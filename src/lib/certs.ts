import "server-only";
import { X509Certificate } from "node:crypto";
import crypto from "node:crypto";
import { all, get, run, tx, getSetting, setSetting } from "./db";
import { perSystem, bySystemId } from "./org-batch";
import { audit } from "./auth";
import { checkCert, certSummary, guessIssuerType, type Cert, type CertCheck } from "./certs-core";
import { registration, isDod } from "./registration";
import { visibleSystemIds, type User } from "./auth";
import { trustMaterial, ocspStatus } from "./pki";
import { networkMode } from "./network";
import { inventoryChain, parseCertBundle, ocspUrls } from "./pki-core";
export * from "./certs-core";

export type CertRow = Cert & { id: number; system_id: number; component_id: number | null; component_name: string | null; source: string; created_at: string; owner_name: string | null };
export type ParsedCert = Omit<Cert, "name" | "use" | "status" | "notes"> & { cn: string; ca: boolean; x: X509Certificate };

const today = () => new Date().toISOString().slice(0, 10);

/** The distinguished name most-specific first ("CN=..., OU=..., O=..., C=US"), from Node's one-attribute-per-line form. */
const dn = (s: string) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).reverse().join(", ");

/**
 * Read the certificates in an uploaded file: PEM (one or more, such as a chain) or a single DER certificate. A file
 * holding a private key is refused whole, so a key never reaches the server's storage or logs. Only the fields are
 * kept; the file itself is not stored.
 */
export function parseCertFile(buf: Buffer): ParsedCert[] {
  const text = buf.toString("latin1");
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)) throw new Error("The file holds a private key. Upload only the certificate; the key stays on the system that uses it.");
  const blocks = [...text.matchAll(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)].map((m) => m[0]);
  const xs: X509Certificate[] = [];
  try {
    if (blocks.length) for (const b of blocks) xs.push(new X509Certificate(b));
    else xs.push(new X509Certificate(buf));
  } catch {
    throw new Error("That isn't a certificate this app can read. Upload a PEM (.pem, .crt) or DER (.cer, .der) certificate.");
  }
  return xs.map((x) => {
    const k = x.publicKey, d = k.asymmetricKeyDetails ?? {};
    const subject = dn(x.subject), issuer = dn(x.issuer);
    const cn = /(?:^|, )CN=([^,]+)/.exec(subject)?.[1] ?? "";
    return {
      cn, ca: x.ca, subject, issuer, issuer_type: guessIssuerType(subject, issuer), serial: x.serialNumber,
      not_before: new Date(x.validFrom).toISOString().slice(0, 10), not_after: new Date(x.validTo).toISOString().slice(0, 10),
      key_alg: k.asymmetricKeyType ?? "", key_size: d.modulusLength ?? null, curve: d.namedCurve ?? "",
      sans: (x.subjectAltName ?? "").slice(0, 2000), sha256: x.fingerprint256, x,
    };
  });
}

/**
 * Each certificate's chain, checked at upload against the CA certificates in the same upload and the app's trust store,
 * with the loaded CRLs (the file isn't kept, so this is the only time it can be checked).
 */
export function chainChecks(parsed: ParsedCert[], leaves: ParsedCert[]) {
  const tm = trustMaterial();
  const pool = [...parsed.filter((p) => p.ca).map((p) => p.x), ...tm.pool];
  return new Map(leaves.map((p) => [p.sha256, inventoryChain(p.x, pool, tm.crls, tm.trusted)]));
}

/**
 * Check the kept certificates again against the current trust store and CRLs. Runs when either has changed since the last
 * check (`systemId` runs it now for that system's certificates only); a certificate newly found revoked is written to the
 * audit log.
 */
export function recheckChains(systemId: number | null = null, u: User | null = null) {
  const tm = trustMaterial();
  const key = crypto.createHash("sha256").update(tm.key).digest("hex");
  if (systemId == null && getSetting("cert_chain_key") === key) return null;
  const rows = all<{ id: number; system_id: number; name: string; pem: string; chain_status: string; chain_detail: string }>(
    `SELECT id, system_id, name, pem, chain_status, chain_detail FROM certificates WHERE pem <> '' AND status = 'In use'${systemId == null ? "" : " AND system_id = ?"}`, ...(systemId == null ? [] : [systemId]));
  let changed = 0;
  const revoked: { id: number; system_id: number; name: string; detail: string }[] = [];
  tx(() => {
    for (const r of rows) {
      let xs: X509Certificate[];
      try { xs = parseCertBundle(r.pem); } catch { continue; }
      if (!xs.length) continue;
      const ch = inventoryChain(xs[0], [...xs.slice(1).filter((x) => x.ca), ...tm.pool], tm.crls, tm.trusted);
      const detail = ch.detail.slice(0, 1000);
      run("UPDATE certificates SET chain_checked = datetime('now') WHERE id = ?", r.id);
      if (ch.status === r.chain_status && detail === r.chain_detail) continue;
      run("UPDATE certificates SET chain_status = ?, chain_detail = ? WHERE id = ?", ch.status, detail, r.id);
      changed++;
      if (ch.status === "Revoked" && r.chain_status !== "Revoked") revoked.push({ id: r.id, system_id: r.system_id, name: r.name, detail });
    }
    if (systemId == null) setSetting("cert_chain_key", key);
  });
  for (const x of revoked) audit(u, "Certificate found revoked", { system: x.system_id, entity: "certificate", id: x.id, details: { name: x.name, detail: x.detail } });
  return { checked: rows.length, changed, revoked: revoked.map((x) => x.name) };
}

/**
 * Ask the certificate's OCSP responder (from its AIA), in connected mode with the responder's host on the allow list. Null
 * when there's nothing to ask: air-gapped, no responder named, or no issuer found to build the request.
 */
export async function inventoryOcsp(leaf: X509Certificate, issuer: X509Certificate | undefined): Promise<{ status: "Good" | "Revoked" | "Undetermined"; detail: string } | null> {
  if (!issuer || networkMode() !== "connected" || !ocspUrls(leaf).length) return null;
  const o = await ocspStatus(leaf, issuer);
  if (o.status === "good") return { status: "Good", detail: "Not revoked, per its CA's OCSP responder." };
  if (o.status === "revoked") return { status: "Revoked", detail: "Revoked, per its CA's OCSP responder." };
  return { status: "Undetermined", detail: "why" in o ? o.why : "" };
}

/** A manual recheck for one system: chains and CRLs, then OCSP where it can be asked. Newly revoked ones are audited. */
export async function recheckChainsNow(systemId: number, u: User | null) {
  const r = recheckChains(systemId, u)!;
  const tm = trustMaterial();
  const rows = all<{ id: number; name: string; pem: string; ocsp_status: string }>("SELECT id, name, pem, ocsp_status FROM certificates WHERE system_id = ? AND pem <> '' AND status = 'In use'", systemId);
  const ocspRevoked: string[] = [];
  let asked = 0;
  for (const row of rows) {
    let xs: X509Certificate[] = [];
    try { xs = parseCertBundle(row.pem); } catch { continue; }
    if (!xs.length) continue;
    const ch = inventoryChain(xs[0], [...xs.slice(1).filter((x) => x.ca), ...tm.pool], tm.crls, tm.trusted);
    const o = await inventoryOcsp(xs[0], ch.issuer);
    if (!o) continue;
    asked++;
    run("UPDATE certificates SET ocsp_status = ?, ocsp_detail = ?, ocsp_checked = datetime('now') WHERE id = ?", o.status, o.detail.slice(0, 1000), row.id);
    if (o.status === "Revoked" && row.ocsp_status !== "Revoked") {
      ocspRevoked.push(row.name);
      audit(u, "Certificate found revoked", { system: systemId, entity: "certificate", id: row.id, details: { name: row.name, detail: o.detail } });
    }
  }
  return { ...r, ocspAsked: asked, revoked: [...r.revoked, ...ocspRevoked] };
}

const certSql = (where: string, by: string) => `SELECT c.*, k.name AS component_name, o.display_name AS owner_name, o.active AS owner_active FROM certificates c LEFT JOIN components k ON k.id = c.component_id LEFT JOIN users o ON o.id = c.owner_id ${where}
   ORDER BY ${by}c.status = 'Retired', c.not_after IS NULL, c.not_after, c.name COLLATE NOCASE`;
export const certificates = (systemId: number) => (recheckChains(), perSystem("certificates", systemId, () => all<CertRow>(certSql("WHERE c.system_id = ?", ""), systemId),
  () => bySystemId(all<CertRow>(certSql("", "c.system_id, "))), []));

export const certificate = (systemId: number, id: number) => get<CertRow>("SELECT c.*, NULL AS component_name, NULL AS owner_name FROM certificates c WHERE c.system_id = ? AND c.id = ?", systemId, id);

export const systemIsDod = (systemId: number) => isDod(registration(systemId));
export const systemIsNss = (systemId: number) => !!registration(systemId).nss;

export function certPicture(systemId: number) {
  const dod = systemIsDod(systemId), day = today();
  const nss = systemIsNss(systemId);
  const rows = certificates(systemId).map((c) => ({ c, k: checkCert(c, day, dod, nss) as CertCheck }));
  return { dod, rows, summary: certSummary(rows.map((r) => r.k)) };
}

/** Certificates in use on every active system the user can see, soonest expiry first. */
export function certsAcross(u: User) {
  const day = today();
  // The same visibility rule as the portfolio, read here so certs.ts and portfolio.ts don't import each other.
  const ids = visibleSystemIds(u);
  const systems = all<{ id: number; name: string; acronym: string | null }>("SELECT id, name, acronym FROM systems WHERE disposed_at IS NULL ORDER BY name").filter((s) => ids === "all" || ids.includes(s.id));
  return systems.flatMap((s) => {
    const dod = systemIsDod(s.id);
    const nss = systemIsNss(s.id);
    return certificates(s.id).map((c) => ({ s: { id: s.id, name: s.name, acronym: s.acronym }, c, k: checkCert(c, day, dod, nss) }));
  }).filter((x) => x.k.state !== "Retired")
    .sort((a, b) => (a.k.daysLeft ?? Infinity) - (b.k.daysLeft ?? Infinity) || a.s.name.localeCompare(b.s.name));
}

/** Certificates in use that the user owns and that need attention, for My work. */
export function myCertificates(u: User) {
  const day = today();
  recheckChains();
  return all<CertRow & { system: string; acronym: string | null }>(
    `SELECT c.*, NULL AS component_name, NULL AS owner_name, s.name AS system, s.acronym FROM certificates c JOIN systems s ON s.id = c.system_id
     WHERE c.owner_id = ? AND c.status = 'In use' AND s.disposed_at IS NULL`, u.id)
    .map((c) => ({ c, k: checkCert(c, day, systemIsDod(c.system_id), systemIsNss(c.system_id)) }))
    .filter(({ k }) => k.tone !== "ok")
    .sort((a, b) => (a.k.daysLeft ?? Infinity) - (b.k.daysLeft ?? Infinity));
}
