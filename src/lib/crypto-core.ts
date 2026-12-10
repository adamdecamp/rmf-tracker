// Cryptographic inventory: where a system uses cryptography, with which algorithms and modules, whether the modules are
// validated, and which uses rely on public-key algorithms that a cryptographically relevant quantum computer could break.
// Pure logic: checks, the SC-13 suggestion, CSV rows and reminders. No database access.
// Sources: NIST SP 800-53 Rev 5 SC-13 (cryptographic protection); SP 800-171 Rev 2 3.13.11 (FIPS-validated cryptography to
// protect CUI); FIPS 140-2 and 140-3 and the NIST Cryptographic Module Validation Program (CMVP), whose Historical list is
// not for new procurements; SP 800-131A (algorithm and key-length transitions); SP 800-52 (TLS 1.2 or later); FIPS 203, 204
// and 205 (ML-KEM, ML-DSA, SLH-DSA); NSM-10 and OMB M-23-02 (inventories of quantum-vulnerable cryptography).
import type { Reminder } from "./reminder-core.ts";
import { componentsByName, matchComponent } from "./component-match-core.ts";

export const USES = ["Data in transit", "Data at rest", "Remote access", "Digital signatures", "Authentication", "Key establishment and management", "Hashing and integrity", "Other"] as const;
export const VALIDATIONS = ["FIPS 140-3", "FIPS 140-2", "NSA-approved", "Not validated", "Unknown"] as const;
export const CERT_STATUSES = ["", "Active", "Historical", "Revoked"] as const;
export const STATUSES = ["In use", "Planned", "Retired"] as const;
export const QUANTUM = ["Quantum-vulnerable", "Hybrid", "Post-quantum", "No public-key"] as const;
export type Quantum = (typeof QUANTUM)[number];
/** A validation sunset this close is flagged so a replacement module can be planned. */
export const SUNSET_SOON_DAYS = 180;

export type CryptoItem = {
  id: number; component_id: number | null; name: string; use: string; protects_cui: number; algorithms: string; module: string; vendor: string;
  validation: string; cmvp_cert: string; cert_status: string; sunset_date: string | null; quantum: string; pq_plan: string; pq_target: string | null;
  status: string; notes: string;
};
export type CryptoDraft = Omit<CryptoItem, "id">;

/* ---------------- what the algorithms say ---------------- */

// Post-quantum algorithms (FIPS 203/204/205, draft FIPS 206, and the stateful hash-based signatures of SP 800-208).
const PQ = /\b(?:ML-?KEM|ML-?DSA|SLH-?DSA|FN-?DSA|Kyber|Dilithium|SPHINCS\+?|Falcon|LMS|HSS|XMSS(?:\^?MT)?)(?:-\w+)*/gi;
// Named hybrid key exchanges (a classical and a post-quantum key share together).
const HYBRID = /\b(?:X25519MLKEM768|SecP256r1MLKEM768|SecP384r1MLKEM1024|X25519Kyber768\w*)\b/gi;
// Public-key algorithms based on factoring or discrete logarithms.
const CLASSICAL = /\b(?:RSA\w*|DSA|ECDSA|EdDSA|Ed25519|Ed448|ECDHE?|DHE?|FFDHE?\d*|Diffie-?Hellman|X25519|X448|Curve25519|Curve448|ECMQV|ECIES|ECC|ElGamal|P-?(?:192|224|256|384|521)|secp\d+[rk]1|brainpool\w*)\b/i;
// Protocols that establish keys with public-key cryptography unless told otherwise.
const PK_PROTOCOL = /\b(?:TLS|SSL|DTLS|SSH|IKEv?\d?|IPsec|S\/MIME|OpenPGP|PGP|X\.509|PKI|CAC|PIV)\b/i;

const LEGACY: [RegExp, string][] = [
  [/\bMD5\b/i, "MD5"],
  [/\bSHA-?1\b/i, "SHA-1"],
  [/\b(?:3DES|TDES|TDEA|Triple[- ]?DES|DES-?EDE\d?)\b/i, "TDEA (3DES)"],
  [/\bDES\b/i, "DES"],
  [/\bRC4\b/i, "RC4"],
  [/\b(?:RSA|DSA|DHE?)[- ]?(?:512|768|1024|1536)\b/i, "keys under 2048 bits"],
  [/\bSSL\s?v?[23](?:\.0)?\b/i, "SSL"],
  [/\bTLS\s?v?1\.[01]\b/i, "TLS 1.0 or 1.1"],
];

// Names below the CNSA suite that CNSSP 15 calls for on national security systems: CNSA 1.0 is AES-256, SHA-384, ECDH and
// ECDSA on P-384, and RSA or DH of 3072 bits or more; CNSA 2.0 adds ML-KEM-1024 and ML-DSA-87.
// From NSA's CNSA 2.0 FAQ (U/OO/6072712-26, Ver. 2.2, October 2026): LMS and XMSS (any parameters; LMS SHA-256/192
// recommended) for firmware and software signing, but not the multi-tree HSS or XMSS^MT; SLH-DSA is "not approved for any
// use in NSS"; FN-DSA isn't in CNSA 2.0; SHA-3 and SHAKE aren't approved as general-purpose hashes (SHA3-384 or SHA3-512
// only inside hardware, such as boot-up integrity checks); Kyber or Dilithium that don't follow FIPS 203 or 204 aren't compliant.
const BELOW_CNSA: [RegExp, string][] = [
  [/\bAES-?128\b/i, "AES-128"],
  [/\bAES-?192\b/i, "AES-192"],
  // LMS's SHA-256/192 parameter set is NSA's recommended choice, not a general-purpose SHA-256.
  [/\b(?:SHA-?256|SHA2-256)\b(?!\s*\/\s*192)/i, "SHA-256"],
  [/\bHSS\b|\bXMSS(?:\^|-|_)?MT\b/i, "HSS or XMSS^MT (only single-tree LMS and XMSS are allowed)"],
  [/\bSLH-?DSA\b|\bSPHINCS\+?/i, "SLH-DSA (not approved for any use in NSS)"],
  [/\bFN-?DSA\b|\bFalcon\b/i, "FN-DSA (not in CNSA 2.0)"],
  [/\bSHA-?3\b|\bSHA3-?\d{3}\b|\bSHAKE-?\d{3}\b/i, "SHA-3 or SHAKE (allowed only inside hardware, as SHA3-384 or SHA3-512)"],
  [/\b(?:CRYSTALS-?)?(?:Kyber|Dilithium)\w*/i, "Kyber or Dilithium by name (CNSA 2.0 needs FIPS 203 ML-KEM or FIPS 204 ML-DSA)"],
  [/\bP-?(?:192|224|256)\b|\bsecp(?:192|224|256)[rk]1\b|\bprime256v1\b/i, "curves below P-384"],
  [/\b(?:X|Ed|Curve)(?:25519|448)\b/i, "Curve25519 or Curve448"],
  [/\b(?:RSA|DHE?|DSA)[- ]?(?:512|768|1024|1536|2048)\b/i, "RSA or DH under 3072 bits"],
  [/\bML-?KEM-?(?:512|768)\b/i, "ML-KEM below ML-KEM-1024"],
  [/\bML-?DSA-?(?:44|65)\b/i, "ML-DSA below ML-DSA-87"],
];
/** Algorithm names below CNSA, for national security systems. */
export const belowCnsa = (algorithms: string) => BELOW_CNSA.filter(([re]) => re.test(algorithms ?? "")).map(([, l]) => l);

/**
 * How exposed the algorithms are to a quantum computer, read from their names: classical public-key algorithms (RSA, DH,
 * elliptic curves) are vulnerable; a named post-quantum algorithm alongside one is a hybrid. A protocol that normally
 * establishes keys with public-key cryptography (TLS, SSH, IPsec) counts as classical unless a post-quantum algorithm is
 * named. Also lists legacy algorithms and protocol versions NIST has deprecated or disallowed for federal use.
 */
export function classify(algorithms: string): { quantum: Quantum; legacy: string[] } {
  const s = algorithms ?? "";
  const hybrid = HYBRID.test(s); HYBRID.lastIndex = 0;
  const rest = s.replace(HYBRID, " ");
  const pq = PQ.test(rest); PQ.lastIndex = 0;
  const classical = CLASSICAL.test(rest.replace(PQ, " ")) || (!pq && PK_PROTOCOL.test(rest));
  const quantum: Quantum = hybrid || (pq && classical) ? "Hybrid" : pq ? "Post-quantum" : classical ? "Quantum-vulnerable" : "No public-key";
  return { quantum, legacy: LEGACY.filter(([re]) => re.test(s)).map(([, l]) => l) };
}

/** The exposure recorded for the item, or the one read from its algorithms. */
export const quantumOf = (c: Pick<CryptoItem, "quantum" | "algorithms">): Quantum => ((QUANTUM as readonly string[]).includes(c.quantum) ? (c.quantum as Quantum) : classify(c.algorithms).quantum);

/* ---------------- checks ---------------- */

const day = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);
const daysUntil = (today: string, d: string) => Math.round((day(d) - day(today)) / 86_400_000);
export const isValidated = (v: string) => v === "FIPS 140-3" || v === "FIPS 140-2";

export type CryptoCheck = { issues: string[]; warnings: string[]; quantum: Quantum; legacy: string[]; lapsed: boolean };

/**
 * What is wrong (issues) or needs attention (warnings) with one cryptographic use on a given day. Retired uses are not
 * judged. On a national security system (`nss`), algorithm names below CNSA are flagged too.
 */
export function checkCrypto(c: CryptoItem, today: string, opts: { nss?: boolean } = {}): CryptoCheck {
  const { legacy } = classify(c.algorithms);
  const quantum = quantumOf(c);
  const issues: string[] = [], warnings: string[] = [];
  if (c.status === "Retired") return { issues, warnings, quantum, legacy, lapsed: false };
  const validated = isValidated(c.validation);
  if (c.protects_cui && !validated) issues.push("Protects CUI without FIPS-validated cryptography (SP 800-171 3.13.11).");
  else if (!c.validation || c.validation === "Unknown") warnings.push("Validation status is not recorded.");
  if (validated && !c.cmvp_cert.trim()) warnings.push("No CMVP certificate number is recorded for the module.");
  if (validated && c.cert_status === "Revoked") issues.push(`CMVP certificate ${c.cmvp_cert || "(no number)"} was revoked; the module no longer counts as validated.`);
  const sunsetPassed = !!c.sunset_date && c.sunset_date < today;
  const lapsed = validated && (c.cert_status === "Historical" || sunsetPassed);
  if (lapsed && c.cert_status !== "Revoked")
    warnings.push(`The module's validation is historical${c.sunset_date ? ` (sunset ${c.sunset_date})` : ""}: not for new procurements, so record the risk decision for continued use or plan a replacement.`);
  else if (validated && c.sunset_date && !sunsetPassed && daysUntil(today, c.sunset_date) <= SUNSET_SOON_DAYS)
    warnings.push(`The module's validation sunsets ${c.sunset_date}; plan a replacement or record the decision to keep using it.`);
  if (legacy.length) warnings.push(`Names ${legacy.join(", ")}; confirm each is still allowed for this use (NIST SP 800-131A, SP 800-52).`);
  const weak = opts.nss ? belowCnsa(c.algorithms) : [];
  if (weak.length) warnings.push(`National security system: names ${weak.join(", ")}, below the CNSA suite that CNSSP 15 calls for (AES-256, SHA-384 or SHA-512, P-384, RSA or DH of 3072 bits or more; under CNSA 2.0, ML-KEM-1024 and ML-DSA-87, and LMS or XMSS for firmware and software signing).`);
  if (quantum === "Quantum-vulnerable") {
    if (!c.pq_plan.trim()) warnings.push("Relies on quantum-vulnerable public-key cryptography with no migration plan.");
    else if (c.pq_target && c.pq_target < today) issues.push(`The planned post-quantum migration date (${c.pq_target}) has passed.`);
  }
  return { issues, warnings, quantum, legacy, lapsed };
}

export function cryptoSummary(list: CryptoItem[], today: string, opts: { nss?: boolean } = {}) {
  const live = list.filter((c) => c.status !== "Retired");
  const checks = live.map((c) => ({ c, k: checkCrypto(c, today, opts) }));
  return {
    total: live.length, inUse: live.filter((c) => c.status === "In use").length, planned: live.filter((c) => c.status === "Planned").length,
    cui: live.filter((c) => c.protects_cui).length,
    notValidated: live.filter((c) => !isValidated(c.validation) && c.validation !== "NSA-approved").length,
    cuiNotValidated: live.filter((c) => c.protects_cui && !isValidated(c.validation)).length,
    lapsing: checks.filter(({ c, k }) => k.lapsed || c.cert_status === "Revoked" || (!!c.sunset_date && c.sunset_date >= today && daysUntil(today, c.sunset_date) <= SUNSET_SOON_DAYS)).length,
    vulnerable: checks.filter(({ k }) => k.quantum === "Quantum-vulnerable").length,
    planned_pq: checks.filter(({ c, k }) => k.quantum === "Quantum-vulnerable" && c.pq_plan.trim()).length,
    issues: checks.filter(({ k }) => k.issues.length).length,
  };
}

export type CryptoResult = { control: "sc-13"; result: "Satisfied" | "Other Than Satisfied"; evidence: string; finding: string; severity: "Low" | "Moderate" | "High" | null };

/**
 * SC-13 from the inventory. DoD assigns SC-13 FIPS-validated or NSA-approved cryptography, so every use in service must be
 * one or the other, with no revoked certificate. Planned uses are listed but not judged; null when nothing is in use.
 */
export function cryptoControlResult(list: CryptoItem[], today: string): CryptoResult | null {
  const used = list.filter((c) => c.status === "In use");
  if (!used.length) return null;
  const bad = used.filter((c) => (!isValidated(c.validation) && c.validation !== "NSA-approved") || (isValidated(c.validation) && c.cert_status === "Revoked"));
  const by = (v: string) => used.filter((c) => c.validation === v).length;
  const hist = used.filter((c) => checkCrypto(c, today).lapsed).length;
  const vuln = used.filter((c) => quantumOf(c) === "Quantum-vulnerable");
  return {
    control: "sc-13",
    result: bad.length ? "Other Than Satisfied" : "Satisfied",
    evidence: `${used.length} cryptographic use(s) in service: ${by("FIPS 140-3")} FIPS 140-3, ${by("FIPS 140-2")} FIPS 140-2${hist ? ` (${hist} historical)` : ""}, ${by("NSA-approved")} NSA-approved, ${used.length - by("FIPS 140-3") - by("FIPS 140-2") - by("NSA-approved")} other. ${vuln.length} rely on quantum-vulnerable public-key algorithms (${vuln.filter((c) => c.pq_plan.trim()).length} with a migration plan).`,
    finding: bad.map((c) => `${c.name}: ${c.validation === "Not validated" || c.validation === "Unknown" || !c.validation ? `${c.validation || "validation not recorded"}${c.module ? ` (${c.module})` : ""}` : `CMVP certificate ${c.cmvp_cert || "(no number)"} revoked`}${c.protects_cui ? "; protects CUI" : ""}.`).join("\n"),
    severity: bad.length ? (bad.some((c) => c.protects_cui) ? "High" : "Moderate") : null,
  };
}

/**
 * The POA&M weakness a use in service calls for, the most severe one first, or null: CUI without FIPS-validated
 * cryptography, a revoked certificate, cryptography that is neither FIPS-validated nor NSA-approved (what fails the SC-13
 * suggestion), or a missed post-quantum migration date.
 */
export function cryptoWeakness(c: CryptoItem, today: string): { weakness: string; severity: "High" | "Moderate" | "Low"; plan: string } | null {
  if (c.status !== "In use") return null;
  const validated = isValidated(c.validation);
  if (c.protects_cui && !validated) return { weakness: "CUI not protected by FIPS-validated cryptography", severity: "High", plan: "Use FIPS-validated cryptography (a module with an active CMVP certificate, operated in its approved mode) and record the certificate." };
  if (validated && c.cert_status === "Revoked") return { weakness: "CMVP certificate revoked", severity: "Moderate", plan: "Move to a module with an active CMVP certificate, or document the risk decision for continued use." };
  if (c.validation === "Not validated") return { weakness: "not FIPS-validated or NSA-approved", severity: "Moderate", plan: "Use FIPS-validated or NSA-approved cryptography, or record why this use falls outside the SC-13 assignment." };
  if (!validated && c.validation !== "NSA-approved") return { weakness: "validation not established", severity: "Low", plan: "Identify the cryptographic module and record its CMVP certificate or NSA approval." };
  if (c.pq_target && c.pq_target < today && quantumOf(c) === "Quantum-vulnerable") return { weakness: "post-quantum migration overdue", severity: "Low", plan: c.pq_plan.trim() || "Complete the planned move to post-quantum or hybrid algorithms, or set a new date with the reason." };
  return null;
}

// Scan plugins about cryptography: SSL/TLS and SSH protocol versions, ciphers, key exchange, certificates and hashing,
// and vulnerabilities in the common cryptographic libraries.
const CRYPTO_SCAN = /\b(?:SSL|TLS|DTLS|SSH|ciphers?|RC4|SWEET32|POODLE|BEAST|FREAK|Logjam|DROWN|Heartbleed|ROBOT|Diffie-?Hellman|MD5|SHA-?1)\b|\b(?:Open|Boring|Libre|wolf)SSL\b|\bGnuTLS\b/i;
/** Whether a vulnerability scan plugin is about cryptography, from its name. */
export const isCryptoPlugin = (name: string) => CRYPTO_SCAN.test(name);

/** Figures for organization security metrics, over uses in service. */
export function cryptoMetricFacts(list: CryptoItem[], today: string) {
  const used = list.filter((c) => c.status === "In use");
  const vul = used.filter((c) => quantumOf(c) === "Quantum-vulnerable");
  return {
    uses: used.length,
    validated: used.filter((c) => (isValidated(c.validation) && c.cert_status !== "Revoked") || c.validation === "NSA-approved").length,
    cui: used.filter((c) => c.protects_cui).length,
    cuiNotValidated: used.filter((c) => c.protects_cui && !isValidated(c.validation)).length,
    lapsed: used.filter((c) => isValidated(c.validation) && (c.cert_status === "Revoked" || checkCrypto(c, today).lapsed)).length,
    vulnerable: vul.length,
    vulnerablePlanned: vul.filter((c) => c.pq_plan.trim()).length,
  };
}

/** Counts for roll-ups (portfolio, ConMon), over uses in service. */
export function cryptoPosture(list: CryptoItem[], today: string) {
  const used = list.filter((c) => c.status === "In use");
  return {
    cui: used.filter((c) => c.protects_cui && !isValidated(c.validation)).length,
    revoked: used.filter((c) => isValidated(c.validation) && c.cert_status === "Revoked").length,
    lapsed: used.filter((c) => c.cert_status !== "Revoked" && checkCrypto(c, today).lapsed).length,
    pqOverdue: used.filter((c) => !!c.pq_target && c.pq_target < today && quantumOf(c) === "Quantum-vulnerable").length,
  };
}

/* ---------------- import from a spreadsheet ---------------- */

const pickOne = (list: readonly string[], v: string) => list.find((x) => x.toLowerCase() === v.trim().toLowerCase());
const yes = (v: string) => /^(y|yes|true|1|x)$/i.test(v.trim());

/**
 * Cryptographic uses from a spreadsheet whose first row is its header: the columns this inventory exports (other columns
 * are ignored, and the computed ones are recomputed), or the obvious variants. Components are matched by name to the
 * system's inventory; an unknown name is left unlinked and noted.
 */
export function cryptoFromRows(rows: string[][], components: { id: number; name: string }[], isoDate: (v: string) => string | null): { items: CryptoDraft[]; errors: string[]; notes: string[] } {
  const [head, ...body] = rows;
  if (!head) return { items: [], errors: ["The file is empty."], notes: [] };
  const h = head.map((x) => (x ?? "").trim().toLowerCase());
  const col = (...res: RegExp[]) => { for (const re of res) { const i = h.findIndex((x) => re.test(x)); if (i >= 0) return i; } return -1; };
  const c = {
    name: col(/^name$/, /^where/, /^(cryptographic )?use name$/), use: col(/^use$/, /^purpose$/), status: col(/^status$/), cui: col(/cui/), component: col(/^component/, /^host/, /^asset/),
    algorithms: col(/^algorithms?/, /cipher/), module: col(/^(cryptographic )?module/, /^product/), vendor: col(/^vendor/, /manufacturer/), validation: col(/^validation$/, /^fips/, /validation status/),
    cert: col(/cmvp/, /^certificate( number| #)?$/), certStatus: col(/certificate status/, /cert status/), sunset: col(/sunset/), plan: col(/migration plan/, /^plan$/), target: col(/planned migration/, /migration date/, /target/),
    notes: col(/^notes?$/, /comment/),
  };
  if (c.name < 0) return { items: [], errors: ['Need a "Name" column in the first row (where the cryptography is used).'], notes: [] };
  const byName = componentsByName(components);
  const items: CryptoDraft[] = [], errors: string[] = [], notes: string[] = [];
  body.forEach((r, i) => {
    const g = (k: number, max = 300) => (k < 0 ? "" : (r[k] ?? "").trim().slice(0, max));
    const row = i + 2;
    const name = g(c.name);
    if (!name) { errors.push(`Row ${row}: no name.`); return; }
    const date = (k: number, label: string) => { try { return isoDate(g(k)); } catch { notes.push(`Row ${row}: ${label} "${g(k)}" is not a date; left blank.`); return null; } };
    const validation = pickOne(VALIDATIONS, g(c.validation)) ?? (/140-3/.test(g(c.validation)) ? "FIPS 140-3" : /140-2/.test(g(c.validation)) ? "FIPS 140-2" : /nsa/i.test(g(c.validation)) ? "NSA-approved" : /^not\b|^no$/i.test(g(c.validation)) ? "Not validated" : "Unknown");
    const fips = isValidated(validation);
    const compName = g(c.component);
    const hit = compName ? matchComponent(byName, compName) : null;
    const component_id = hit && "id" in hit ? hit.id : null;
    if (hit && "why" in hit) notes.push(`Row ${row}: component "${compName}" ${hit.why === "ambiguous" ? "matches more than one component in the inventory" : "is not in the inventory"}; left unlinked.`);
    items.push({
      component_id, name, use: pickOne(USES, g(c.use)) ?? "Other", protects_cui: yes(g(c.cui)) ? 1 : 0, algorithms: g(c.algorithms, 1000), module: g(c.module), vendor: g(c.vendor, 200),
      validation, cmvp_cert: fips ? g(c.cert, 100) : "", cert_status: fips ? pickOne(CERT_STATUSES, g(c.certStatus)) ?? "" : "", sunset_date: fips ? date(c.sunset, "Validation sunset") : null,
      quantum: "", pq_plan: g(c.plan, 2000), pq_target: date(c.target, "Planned migration"), status: pickOne(STATUSES, g(c.status)) ?? "In use", notes: g(c.notes, 4000),
    });
  });
  return { items, errors, notes };
}

/* ---------------- export and reminders ---------------- */

export const CRYPTO_CSV_HEAD = ["Name", "Use", "Status", "Protects CUI", "Component", "Algorithms", "Quantum Exposure", "Legacy Algorithms", "Module", "Vendor", "Validation", "CMVP Certificate", "Certificate Status", "Validation Sunset", "Migration Plan", "Planned Migration", "Issues", "Warnings", "Notes"];
export function cryptoCsvRow(c: CryptoItem & { component_name?: string | null }, k: CryptoCheck): string[] {
  return [c.name, c.use, c.status, c.protects_cui ? "Yes" : "No", c.component_name ?? "", c.algorithms, k.quantum, k.legacy.join("; "), c.module, c.vendor, c.validation, c.cmvp_cert, c.cert_status,
    c.sunset_date ?? "", c.pq_plan, c.pq_target ?? "", k.issues.join(" "), k.warnings.join(" "), c.notes];
}

/** Digest items: uses protecting CUI without validated cryptography, revoked certificates, passed migration dates, and validations about to sunset. */
export function cryptoReminders(s: { id: number; name: string }, list: CryptoItem[], today: string): Reminder[] {
  const base = { system_id: s.id, system: s.name, kind: "Cryptography" as const, path: `/systems/${s.id}/crypto`, roles: ["ISSM", "ISSO", "SO"] };
  const out: Reminder[] = [];
  for (const c of list.filter((x) => x.status === "In use")) {
    if (c.protects_cui && !isValidated(c.validation)) out.push({ ...base, urgency: "Overdue", due: null, title: `${c.name} protects CUI without FIPS-validated cryptography (3.13.11).` });
    if (isValidated(c.validation) && c.cert_status === "Revoked") out.push({ ...base, urgency: "Overdue", due: null, title: `${c.name}: CMVP certificate ${c.cmvp_cert || "(no number)"} was revoked; replace the module.` });
    if (c.pq_target && c.pq_target < today && quantumOf(c) === "Quantum-vulnerable") out.push({ ...base, urgency: "Overdue", due: c.pq_target, title: `${c.name}: the post-quantum migration planned for ${c.pq_target} has not happened.` });
    if (isValidated(c.validation) && c.cert_status !== "Historical" && c.cert_status !== "Revoked" && c.sunset_date && c.sunset_date >= today && daysUntil(today, c.sunset_date) <= 90)
      out.push({ ...base, urgency: "Due soon", due: c.sunset_date, title: `${c.name}: the module's FIPS validation sunsets ${c.sunset_date}.` });
  }
  return out;
}

/* ---------------- across systems ---------------- */

export type CryptoAcross = ReturnType<typeof cryptoSummary> & { nss: boolean };
/** Quantum-vulnerable uses with no recorded post-quantum migration plan. */
export const unplannedPq = (s: CryptoAcross) => s.vulnerable - s.planned_pq;

export const CRYPTO_FILTERS = [["attention", "Need attention"], ["issues", "Issues"], ["cui", "CUI without FIPS"], ["lapsing", "Validation lapsing"], ["pq", "No post-quantum plan"], ["empty", "No inventory"], ["all", "All systems"]] as const;
export type CryptoFilter = (typeof CRYPTO_FILTERS)[number][0];
export const cryptoFilterOf = (v: string | null | undefined): CryptoFilter => (CRYPTO_FILTERS.some(([k]) => k === v) ? v as CryptoFilter : "attention");

/** Whether a system's summary shows under a filter. Need attention: any issue, a lapsing validation, no post-quantum plan, or no inventory. */
export function cryptoMatches(s: CryptoAcross, f: CryptoFilter): boolean {
  if (f === "all") return true;
  if (f === "issues") return s.issues > 0;
  if (f === "cui") return s.cuiNotValidated > 0;
  if (f === "lapsing") return s.lapsing > 0;
  if (f === "pq") return unplannedPq(s) > 0;
  if (f === "empty") return s.total === 0;
  return s.issues > 0 || s.lapsing > 0 || unplannedPq(s) > 0 || s.total === 0;
}

const cryptoRank = (s: CryptoAcross) => (s.issues ? 0 : s.lapsing ? 1 : unplannedPq(s) ? 2 : s.total === 0 ? 3 : 4);
/** Issues first (most first), then lapsing validations, then no post-quantum plan, then no inventory, then the rest. */
export const cryptoOrder = (a: CryptoAcross, b: CryptoAcross) => cryptoRank(a) - cryptoRank(b) || b.issues - a.issues || b.lapsing - a.lapsing || unplannedPq(b) - unplannedPq(a);

export const CRYPTO_ACROSS_CSV_HEAD = ["National security system", "Uses (not retired)", "In use", "Planned", "Protect CUI", "CUI without FIPS", "Not validated", "Validation lapsing", "Quantum-vulnerable", "With post-quantum plan", "Uses with issues"];
export const cryptoAcrossCsvRow = (s: CryptoAcross) => [s.nss ? "Yes" : "No", ...[s.total, s.inUse, s.planned, s.cui, s.cuiNotValidated, s.notValidated, s.lapsing, s.vulnerable, s.planned_pq, s.issues].map(String)];
