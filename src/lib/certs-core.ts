// PKI certificates a system presents or relies on (SC-12, SC-17): when they expire, who issued them and how strong
// their keys are. Pure: parsing a certificate file happens on the server (certs.ts).
import type { Reminder } from "./reminder-core.ts";
import { isoDate } from "./inventory-core.ts";

export const ISSUER_TYPES = ["DoD PKI", "DoD ECA", "Federal PKI", "Commercial", "Internal CA", "Self-signed"] as const;
export const CERT_USES = ["TLS server", "TLS client", "Code signing", "Email (S/MIME)", "Device or VPN", "Other"] as const;
export const CERT_STATUSES = ["In use", "Retired"] as const;
/** Days before expiry when a certificate shows as expiring, and when that becomes urgent. */
export const EXPIRY_WARN_DAYS = 60, EXPIRY_URGENT_DAYS = 30;

export type Cert = {
  name: string; use: string; status: string; subject: string; issuer: string; issuer_type: string; serial: string;
  not_before: string | null; not_after: string | null; key_alg: string; key_size: number | null; curve: string;
  sans: string; sha256: string; notes: string;
  owner_id?: number | null;
  owner_active?: number | null;  // 0 when the owner's account is disabled
  source?: string;               // "Uploaded" when the fields were read from the file
  chain_status?: string;         // checked at upload: Trusted | Chained | Incomplete | Signature invalid | Self-signed | Revoked
  chain_detail?: string;
  chain_checked?: string | null;
  ocsp_status?: string;          // from the CA's OCSP responder, connected mode: Good | Revoked | Undetermined
  ocsp_detail?: string;
  ocsp_checked?: string | null;
};
export type CertCheck = { state: "OK" | "Expiring" | "Expired" | "Attention" | "Retired"; tone: "ok" | "warn" | "bad" | ""; problems: string[]; warnings: string[]; daysLeft: number | null };

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const APPROVED_CURVES = ["prime256v1", "secp384r1", "secp521r1", "P-256", "P-384", "P-521"];

/**
 * Read who issued a certificate from its issuer and subject names: the DoD PKI and ECA issuing CAs carry
 * "O=U.S. Government" with "OU=DoD" and "OU=PKI" or "OU=ECA". Returns "" when the names don't say (commercial or internal).
 */
export function guessIssuerType(subject: string, issuer: string): string {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  if (subject && norm(subject) === norm(issuer)) return "Self-signed";
  const i = norm(issuer);
  if (!/o=u\.s\. government/.test(i)) return "";
  if (/ou=eca\b/.test(i)) return "DoD ECA";
  if (/ou=dod\b/.test(i) && /ou=pki\b/.test(i)) return "DoD PKI";
  return "Federal PKI";
}

/**
 * Where one certificate stands on `today`. `dod`: the system is a DoD system; `nss`: a national security system, whose
 * keys are held to CNSA (CNSSP 15). Both from the registration profile.
 */
export function checkCert(c: Cert, today: string, dod: boolean, nss = false): CertCheck {
  const out: CertCheck = { state: "OK", tone: "ok", problems: [], warnings: [], daysLeft: null };
  if (c.status === "Retired") return { ...out, state: "Retired", tone: "" };
  if (!c.not_after) out.warnings.push("No expiry date recorded.");
  else {
    const left = days(today, c.not_after.slice(0, 10));
    out.daysLeft = left;
    if (left < 0) out.problems.push(`Expired ${c.not_after.slice(0, 10)}. Replace it, or retire the entry if it is no longer used.`);
    else if (left <= EXPIRY_URGENT_DAYS) out.problems.push(`Expires in ${left} day${left === 1 ? "" : "s"} (${c.not_after.slice(0, 10)}).`);
    else if (left <= EXPIRY_WARN_DAYS) out.warnings.push(`Expires in ${left} days (${c.not_after.slice(0, 10)}).`);
  }
  if (c.not_before && c.not_before.slice(0, 10) > today) out.warnings.push(`Not valid until ${c.not_before.slice(0, 10)}.`);
  if (c.not_before && c.not_after && c.not_before.slice(0, 10) > c.not_after.slice(0, 10)) out.warnings.push(`The valid-from date ${c.not_before.slice(0, 10)} is after the expiry date.`);
  const alg = c.key_alg.toLowerCase();
  if ((alg === "rsa" || alg === "rsa-pss") && c.key_size && c.key_size < 2048) out.problems.push(`RSA key of ${c.key_size} bits; use 2048 bits or more (SC-12; SP 800-131A).`);
  if (alg === "dsa") out.problems.push("DSA key: no longer approved for generating signatures (SP 800-131A); replace the certificate.");
  if (alg === "ec" && c.curve && !APPROVED_CURVES.includes(c.curve)) out.warnings.push(`Elliptic curve ${c.curve} is not one of the NIST curves P-256, P-384 or P-521.`);
  // National security systems: CNSA 1.0, as CNSSP 15 calls for, is RSA of 3072 bits or more, or ECDSA on P-384 (the same
  // rule the cryptographic inventory applies to algorithm names).
  if (nss && (alg === "rsa" || alg === "rsa-pss") && c.key_size && c.key_size >= 2048 && c.key_size < 3072)
    out.warnings.push(`RSA key of ${c.key_size} bits on a national security system: below CNSA, which CNSSP 15 calls for (RSA 3072 bits or more, or ECDSA P-384).`);
  if (nss && alg === "ec" && c.curve && !["secp384r1", "P-384"].includes(c.curve))
    out.warnings.push(`Elliptic curve ${c.curve} on a national security system: CNSA, which CNSSP 15 calls for, uses P-384.`);
  if (nss && (alg === "ed25519" || alg === "ed448"))
    out.warnings.push(`${alg === "ed25519" ? "Ed25519" : "Ed448"} key on a national security system: not in CNSA, which CNSSP 15 calls for (RSA 3072 bits or more, or ECDSA P-384).`);
  if (c.issuer_type === "Self-signed") out.warnings.push("Self-signed: clients can't validate it against a trusted CA (SC-17). Use a certificate from an approved provider, or record why it is acceptable here.");
  if (dod && ["Commercial", "Internal CA"].includes(c.issuer_type))
    out.warnings.push(`${c.issuer_type} issuer on a DoD system: DoD systems use DoD PKI certificates, or DoD ECA for external partners, unless an exception is approved (SC-17; DoDI 8520.02). Record the approval in the notes.`);
  if (!c.issuer_type) out.warnings.push("Record who issued it.");
  // The chain as checked at upload (pki-core inventoryChain).
  const when = c.chain_checked ? ` (checked ${c.chain_checked.slice(0, 10)})` : "";
  if (c.ocsp_status === "Revoked" && c.chain_status !== "Revoked") out.problems.push(`Revoked${c.ocsp_checked ? ` (OCSP, checked ${c.ocsp_checked.slice(0, 10)})` : " (OCSP)"}: ${c.ocsp_detail ?? ""} Replace it (SC-17).`);
  if (c.chain_status === "Revoked") out.problems.push(`Revoked${when}: ${c.chain_detail ?? ""} Replace it (SC-17).`);
  else if (c.chain_status === "Signature invalid") out.problems.push(`Signature doesn't verify${when}: ${c.chain_detail ?? ""}`);
  else if (c.chain_status === "Incomplete") out.warnings.push(`Chain not validated${when}: ${c.chain_detail ?? ""} Upload it with its issuing CA certificates, or import them to the trust store.`);
  if (c.owner_id && c.owner_active === 0) out.warnings.push("The owner's account is disabled, so its reminders go to the ISSM, ISSO and system owner; choose a new owner.");
  // Read from the file, so an empty list means the certificate has none; clients match the host name only against SANs.
  if (c.source === "Uploaded" && c.use === "TLS server" && !c.sans.trim())
    out.warnings.push("No subject alternative names: browsers and most TLS clients match the host name only against them, so they will reject it.");
  if (c.issuer_type === "Commercial" && c.use === "TLS server" && c.not_before && c.not_after && days(c.not_before.slice(0, 10), c.not_after.slice(0, 10)) > 398)
    out.warnings.push(`Valid for ${days(c.not_before.slice(0, 10), c.not_after.slice(0, 10))} days: public CAs issue TLS certificates for at most 398 days, and browsers reject longer ones.`);
  out.tone = out.problems.length ? "bad" : out.warnings.length ? "warn" : "ok";
  out.state = out.daysLeft !== null && out.daysLeft < 0 ? "Expired" : out.daysLeft !== null && out.daysLeft <= EXPIRY_WARN_DAYS ? "Expiring" : out.tone === "ok" ? "OK" : "Attention";
  return out;
}

export function certSummary(checks: CertCheck[]) {
  const live = checks.filter((c) => c.state !== "Retired");
  return { inUse: live.length, expired: live.filter((c) => c.state === "Expired").length, expiring: live.filter((c) => c.state === "Expiring").length, attention: live.filter((c) => c.tone !== "ok").length };
}

/** Reminder digest entries: certificates in use that have expired, or expire within the urgent window. */
export function certReminders(s: { id: number; name: string }, rows: Cert[], today: string, dod: boolean): Reminder[] {
  const base = { system_id: s.id, system: s.name, kind: "Cryptography" as const, path: `/systems/${s.id}/crypto/certificates`, roles: ["ISSM", "ISSO", "SO"] };
  return rows.map((c) => ({ c, k: checkCert(c, today, dod) }))
    .filter(({ k }) => k.state !== "Retired" && k.daysLeft !== null && k.daysLeft <= EXPIRY_URGENT_DAYS)
    .map(({ c, k }) => {
      // A named owner gets it instead of the system's ISSM, ISSO and SO.
      const owned = !!c.owner_id && c.owner_active !== 0;
      const who = owned ? { users: [c.owner_id!], roles: [] as string[] } : {};
      const pre = owned ? "Assigned to you: certificate" : "Certificate";
      return k.daysLeft! < 0
        ? { ...base, ...who, urgency: "Overdue" as const, due: c.not_after!.slice(0, 10), title: `${pre} ${c.name} expired ${c.not_after!.slice(0, 10)}.` }
        : { ...base, ...who, urgency: "Due soon" as const, due: c.not_after!.slice(0, 10), title: `${pre} ${c.name} expires ${c.not_after!.slice(0, 10)} (${k.daysLeft} day${k.daysLeft === 1 ? "" : "s"}).` };
    });
}

export const CERT_CSV_HEAD = ["Where Used", "Use", "Status", "Component", "Subject", "Issuer", "Issued By", "Serial", "Valid From", "Expires", "Days Left",
  "Key", "Subject Alternative Names", "SHA-256 Fingerprint", "Source", "Where It Stands", "Problems", "Warnings", "Notes", "Owner", "Chain at Upload", "OCSP"];
export function certCsvRow(c: Cert & { component_name: string | null; source: string; owner_name?: string | null }, k: CertCheck): (string | number)[] {
  const key = [c.key_alg, c.key_size ? `${c.key_size} bits` : "", c.curve].filter(Boolean).join(" ");
  return [c.name, c.use, c.status, c.component_name ?? "", c.subject, c.issuer, c.issuer_type, c.serial, c.not_before ?? "", c.not_after ?? "", k.daysLeft ?? "",
    key, c.sans, c.sha256, c.source, k.state, k.problems.join(" "), k.warnings.join(" "), c.notes, c.owner_name ?? "",
    c.chain_status ? `${c.chain_status}${c.chain_checked ? ` (${c.chain_checked.slice(0, 10)})` : ""}: ${c.chain_detail ?? ""}` : "",
    c.ocsp_status ? `${c.ocsp_status}${c.ocsp_checked ? ` (${c.ocsp_checked.slice(0, 10)})` : ""}: ${c.ocsp_detail ?? ""}` : ""];
}

export const CERT_CONTROLS = ["sc-12", "sc-17"] as const;
export function certControlLine(s: { inUse: number; expired: number; expiring: number; attention: number }): string {
  if (!s.inUse) return "No PKI certificates recorded in use.";
  return `${s.inUse} certificate${s.inUse === 1 ? "" : "s"} in use; ${s.expired} expired, ${s.expiring} expiring within 60 days, ${s.attention} needing attention.`;
}

export const CERT_FILTERS = [["attention", "Needs attention"], ["expired", "Expired"], ["expiring", "Expiring within 60 days"], ["unowned", "No owner"], ["all", "All in use"]] as const;
export type CertFilter = (typeof CERT_FILTERS)[number][0];
export const certFilterOf = (v: string | null | undefined): CertFilter => (CERT_FILTERS.some(([k]) => k === v) ? (v as CertFilter) : "attention");
/** Whether a certificate in use belongs under the filter. Retired certificates are never listed. "unowned" needs the certificate's owner fields. */
export function certMatches(k: CertCheck, f: CertFilter, c?: Pick<Cert, "owner_id" | "owner_active">): boolean {
  if (k.state === "Retired") return false;
  if (f === "unowned") return !c?.owner_id || c.owner_active === 0;
  return f === "all" ? true : f === "expired" ? k.state === "Expired" : f === "expiring" ? k.state === "Expiring" : k.tone !== "ok";
}

/** Find a column by any of its header names (case and spacing ignored). */
const colOf = (head: string[], ...names: RegExp[]) => head.findIndex((h) => names.some((re) => re.test(h.trim())));

export type CertImport = Omit<Cert, "owner_id" | "owner_active"> & { owner_text: string; component_text: string; line: number };
/**
 * Certificates from a spreadsheet, such as a CMDB export or this app's own CSV. Where Used and Expires are required;
 * Use, Status and Issued By must be the listed values when given; Key reads "rsa 2048 bits" or "ec prime256v1". Every
 * problem is reported and the caller imports nothing when there are any.
 */
export function parseCertRows(rows: string[][]): { entries: CertImport[]; errors: string[] } {
  const errors: string[] = [], entries: CertImport[] = [];
  const hi = rows.findIndex((r) => r.some((c) => /^(where used|name|certificate)$/i.test((c ?? "").trim())));
  if (hi < 0) return { entries, errors: ["No header row with a Where Used column."] };
  const head = (rows[hi] ?? []).map((c) => (c ?? "").trim());
  const i = {
    name: colOf(head, /^(where used|name|certificate)$/i), use: colOf(head, /^use$/i), status: colOf(head, /^status$/i), subject: colOf(head, /^subject( dn)?$/i),
    issuer: colOf(head, /^issuer( dn)?$/i), type: colOf(head, /^(issued by|issuer type)$/i), serial: colOf(head, /^serial( number)?$/i),
    from: colOf(head, /^(valid from|not before)$/i), to: colOf(head, /^(expires|valid to|not after|expiry|expiration)$/i), key: colOf(head, /^key$/i),
    sans: colOf(head, /^(subject alternative names|sans?)$/i), sha: colOf(head, /^(sha-?256( fingerprint)?|fingerprint)$/i), notes: colOf(head, /^notes?$/i),
    owner: colOf(head, /^owner$/i), component: colOf(head, /^component$/i),
  };
  if (i.to < 0) return { entries, errors: ["No Expires column."] };
  const pick = (list: readonly string[], v: string) => list.find((x) => x.toLowerCase() === v.trim().toLowerCase());
  rows.slice(hi + 1).forEach((r, k) => {
    const line = hi + k + 2, cell = (j: number) => (j >= 0 ? (r[j] ?? "").trim() : "");
    if (!r.some((c) => (c ?? "").trim())) return;
    const name = cell(i.name);
    if (!name) { errors.push(`Row ${line}: no Where Used.`); return; }
    const date = (j: number, label: string) => { try { return isoDate(cell(j)); } catch { errors.push(`Row ${line}: ${label} "${cell(j)}" is not a date.`); return null; } };
    const not_after = date(i.to, "Expires"), not_before = date(i.from, "Valid From");
    if (!not_after && !errors.some((e) => e.startsWith(`Row ${line}:`))) errors.push(`Row ${line}: no Expires date.`);
    const use = cell(i.use) ? pick(CERT_USES, cell(i.use)) : "TLS server", status = cell(i.status) ? pick(CERT_STATUSES, cell(i.status)) : "In use";
    const issuer_type = cell(i.type) ? pick(ISSUER_TYPES, cell(i.type)) : "";
    if (!use) errors.push(`Row ${line}: use "${cell(i.use)}" is not one of ${CERT_USES.join(", ")}.`);
    if (!status) errors.push(`Row ${line}: status "${cell(i.status)}" is not In use or Retired.`);
    if (issuer_type === undefined) errors.push(`Row ${line}: issued by "${cell(i.type)}" is not one of ${ISSUER_TYPES.join(", ")}.`);
    const key = cell(i.key).toLowerCase();
    const alg = /^(rsa|ec|ed25519|dsa)\b/.exec(key)?.[1] ?? "", size = Number(/(\d{3,5})\s*bits?/.exec(key)?.[1]) || null, curve = alg === "ec" ? (key.split(/\s+/)[1] ?? "") : "";
    if (not_before && not_after && not_before > not_after) errors.push(`Row ${line}: valid from is after expires.`);
    entries.push({ name: name.slice(0, 300), use: use ?? "TLS server", status: status ?? "In use", subject: cell(i.subject).slice(0, 1000), issuer: cell(i.issuer).slice(0, 1000),
      issuer_type: issuer_type ?? "", serial: cell(i.serial).slice(0, 200), not_before, not_after, key_alg: alg, key_size: size, curve, sans: cell(i.sans).slice(0, 2000),
      sha256: cell(i.sha).toUpperCase().slice(0, 200), notes: cell(i.notes).slice(0, 4000), owner_text: cell(i.owner), component_text: cell(i.component), line });
  });
  if (!entries.length && !errors.length) errors.push("No rows to import.");
  return { entries, errors };
}
