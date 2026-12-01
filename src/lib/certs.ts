import "server-only";
import { X509Certificate } from "node:crypto";
import { all, get } from "./db";
import { checkCert, certSummary, guessIssuerType, type Cert, type CertCheck } from "./certs-core";
import { registration, isDod } from "./registration";
import { visibleSystemIds, type User } from "./auth";
import { trustMaterial } from "./pki";
import { inventoryChain } from "./pki-core";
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

export const certificates = (systemId: number) => all<CertRow>(
  `SELECT c.*, k.name AS component_name, o.display_name AS owner_name, o.active AS owner_active FROM certificates c LEFT JOIN components k ON k.id = c.component_id LEFT JOIN users o ON o.id = c.owner_id WHERE c.system_id = ?
   ORDER BY c.status = 'Retired', c.not_after IS NULL, c.not_after, c.name COLLATE NOCASE`, systemId);

export const certificate = (systemId: number, id: number) => get<CertRow>("SELECT c.*, NULL AS component_name, NULL AS owner_name FROM certificates c WHERE c.system_id = ? AND c.id = ?", systemId, id);

export const systemIsDod = (systemId: number) => isDod(registration(systemId));

export function certPicture(systemId: number) {
  const dod = systemIsDod(systemId), day = today();
  const rows = certificates(systemId).map((c) => ({ c, k: checkCert(c, day, dod) as CertCheck }));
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
    return certificates(s.id).map((c) => ({ s: { id: s.id, name: s.name, acronym: s.acronym }, c, k: checkCert(c, day, dod) }));
  }).filter((x) => x.k.state !== "Retired")
    .sort((a, b) => (a.k.daysLeft ?? Infinity) - (b.k.daysLeft ?? Infinity) || a.s.name.localeCompare(b.s.name));
}

/** Certificates in use that the user owns and that need attention, for My work. */
export function myCertificates(u: User) {
  const day = today();
  return all<CertRow & { system: string; acronym: string | null }>(
    `SELECT c.*, NULL AS component_name, NULL AS owner_name, s.name AS system, s.acronym FROM certificates c JOIN systems s ON s.id = c.system_id
     WHERE c.owner_id = ? AND c.status = 'In use' AND s.disposed_at IS NULL`, u.id)
    .map((c) => ({ c, k: checkCert(c, day, systemIsDod(c.system_id)) }))
    .filter(({ k }) => k.tone !== "ok")
    .sort((a, b) => (a.k.daysLeft ?? Infinity) - (b.k.daysLeft ?? Infinity));
}
