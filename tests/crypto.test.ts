import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, quantumOf, checkCrypto, cryptoSummary, cryptoControlResult, cryptoReminders, cryptoCsvRow, CRYPTO_CSV_HEAD, type CryptoItem } from "../src/lib/crypto-core.ts";

const c = (o: Partial<CryptoItem>): CryptoItem => ({
  id: 1, component_id: null, name: "Portal TLS", use: "Data in transit", protects_cui: 0, algorithms: "AES-256-GCM", module: "OpenSSL 3.0 FIPS provider", vendor: "OpenSSL",
  validation: "FIPS 140-3", cmvp_cert: "4282", cert_status: "Active", sunset_date: null, quantum: "", pq_plan: "", pq_target: null, status: "In use", notes: "", ...o,
});
const today = "2026-11-29";

test("quantum exposure is read from the algorithm names", () => {
  const q = (s: string) => classify(s).quantum;
  assert.equal(q("AES-256-GCM, SHA-384"), "No public-key");
  assert.equal(q("BitLocker XTS-AES-256"), "No public-key");
  assert.equal(q("TLS 1.3: ECDHE P-384, AES-256-GCM; RSA-3072 server certificate"), "Quantum-vulnerable");
  assert.equal(q("SSH (ssh-ed25519, curve25519-sha256)"), "Quantum-vulnerable");
  assert.equal(q("TLS 1.2"), "Quantum-vulnerable", "TLS establishes keys with public-key cryptography unless a post-quantum algorithm is named");
  assert.equal(q("RSASSA-PSS code signing"), "Quantum-vulnerable");
  assert.equal(q("ML-KEM-1024, ML-DSA-87, AES-256"), "Post-quantum", "the DSA in ML-DSA is not classical DSA");
  assert.equal(q("SLH-DSA-SHA2-128s firmware signatures"), "Post-quantum");
  assert.equal(q("LMS (SP 800-208) boot image signing"), "Post-quantum");
  assert.equal(q("TLS 1.3 with X25519MLKEM768, AES-256-GCM"), "Hybrid");
  assert.equal(q("ML-KEM-768 + X25519 key exchange"), "Hybrid");
  assert.equal(q("TLS 1.3 with ML-KEM-768"), "Post-quantum");
});

test("legacy algorithms and protocol versions are named", () => {
  assert.deepEqual(classify("TLS 1.0, 3DES, SHA-1 signatures, RSA-1024").legacy, ["SHA-1", "TDEA (3DES)", "keys under 2048 bits", "TLS 1.0 or 1.1"]);
  assert.deepEqual(classify("MD5 checksums; RC4; SSLv3; DES").legacy, ["MD5", "DES", "RC4", "SSL"]);
  assert.deepEqual(classify("TLS 1.2, AES-256-GCM, SHA-256, RSA-2048").legacy, []);
  assert.deepEqual(classify("TLS 1.3").legacy, []);
});

test("a recorded exposure overrides the one read from the algorithms", () => {
  assert.equal(quantumOf(c({ algorithms: "TLS 1.3", quantum: "Hybrid" })), "Hybrid");
  assert.equal(quantumOf(c({ algorithms: "TLS 1.3", quantum: "" })), "Quantum-vulnerable");
});

test("checks: CUI needs FIPS-validated cryptography; certificates and sunsets; migration plans", () => {
  assert.deepEqual(checkCrypto(c({ algorithms: "AES-256" }), today), { issues: [], warnings: [], quantum: "No public-key", legacy: [], lapsed: false });
  assert.deepEqual(checkCrypto(c({ protects_cui: 1, validation: "Not validated" }), today).issues, ["Protects CUI without FIPS-validated cryptography (SP 800-171 3.13.11)."]);
  assert.deepEqual(checkCrypto(c({ protects_cui: 1, validation: "NSA-approved" }), today).issues.length, 1, "3.13.11 asks for FIPS-validated cryptography");
  assert.deepEqual(checkCrypto(c({ validation: "Unknown" }), today).warnings, ["Validation status is not recorded."]);
  assert.deepEqual(checkCrypto(c({ cmvp_cert: " " }), today).warnings, ["No CMVP certificate number is recorded for the module."]);
  assert.match(checkCrypto(c({ cert_status: "Revoked" }), today).issues[0], /^CMVP certificate 4282 was revoked/);
  const hist = checkCrypto(c({ validation: "FIPS 140-2", cert_status: "Historical", sunset_date: "2026-09-21" }), today);
  assert.equal(hist.lapsed, true);
  assert.match(hist.warnings[0], /historical \(sunset 2026-09-21\): not for new procurements/);
  assert.equal(checkCrypto(c({ sunset_date: "2026-11-01" }), today).lapsed, true, "a passed sunset date is historical even if the status was not updated");
  assert.match(checkCrypto(c({ sunset_date: "2027-03-01" }), today).warnings[0], /sunsets 2027-03-01/);
  assert.deepEqual(checkCrypto(c({ sunset_date: "2028-03-01" }), today).warnings, []);
  assert.deepEqual(checkCrypto(c({ algorithms: "TLS 1.2, ECDHE" }), today).warnings, ["Relies on quantum-vulnerable public-key cryptography with no migration plan."]);
  assert.deepEqual(checkCrypto(c({ algorithms: "TLS 1.2, ECDHE", pq_plan: "Move to ML-KEM hybrid when the load balancer supports it", pq_target: "2027-06-30" }), today), { issues: [], warnings: [], quantum: "Quantum-vulnerable", legacy: [], lapsed: false });
  assert.deepEqual(checkCrypto(c({ algorithms: "TLS 1.2, ECDHE", pq_plan: "Upgrade", pq_target: "2026-10-01" }), today).issues, ["The planned post-quantum migration date (2026-10-01) has passed."]);
  assert.deepEqual(checkCrypto(c({ status: "Retired", protects_cui: 1, validation: "Not validated" }), today).issues, [], "retired uses are not judged");
});

test("SC-13 suggestion: FIPS-validated or NSA-approved for every use in service", () => {
  assert.equal(cryptoControlResult([c({ status: "Planned", validation: "Not validated" })], today), null);
  const ok = cryptoControlResult([c({}), c({ id: 2, validation: "FIPS 140-2", cert_status: "Historical", algorithms: "TLS 1.2" }), c({ id: 3, validation: "NSA-approved", algorithms: "Type 1 HAIPE" })], today)!;
  assert.equal(ok.result, "Satisfied");
  assert.equal(ok.evidence, "3 cryptographic use(s) in service: 1 FIPS 140-3, 1 FIPS 140-2 (1 historical), 1 NSA-approved, 0 other. 1 rely on quantum-vulnerable public-key algorithms (0 with a migration plan).");
  const bad = cryptoControlResult([c({}), c({ id: 2, name: "Backup encryption", validation: "Not validated", module: "VendorCrypt 2.1", protects_cui: 1 }), c({ id: 3, name: "Signing", cert_status: "Revoked", cmvp_cert: "3911" })], today)!;
  assert.equal(bad.result, "Other Than Satisfied");
  assert.equal(bad.severity, "High");
  assert.equal(bad.finding, "Backup encryption: Not validated (VendorCrypt 2.1); protects CUI.\nSigning: CMVP certificate 3911 revoked.");
  assert.equal(cryptoControlResult([c({ validation: "Unknown" })], today)!.severity, "Moderate");
});

test("the POA&M weakness for a use in service, most severe first", async () => {
  const { cryptoWeakness } = await import("../src/lib/crypto-core.ts");
  const w = (o: Partial<CryptoItem>) => { const x = cryptoWeakness(c(o), today); return x ? `${x.severity} | ${x.weakness}` : null; };
  assert.equal(w({}), null);
  assert.equal(w({ protects_cui: 1, validation: "Not validated", pq_target: "2026-01-01", algorithms: "RSA-2048" }), "High | CUI not protected by FIPS-validated cryptography");
  assert.equal(w({ cert_status: "Revoked" }), "Moderate | CMVP certificate revoked");
  assert.equal(w({ validation: "Not validated" }), "Moderate | not FIPS-validated or NSA-approved");
  assert.equal(w({ validation: "Unknown" }), "Low | validation not established");
  assert.equal(w({ validation: "NSA-approved" }), null);
  assert.equal(w({ algorithms: "TLS 1.2", pq_plan: "Hybrid KEM", pq_target: "2026-11-01" }), "Low | post-quantum migration overdue");
  assert.equal(cryptoWeakness(c({ algorithms: "TLS 1.2", pq_plan: "Hybrid KEM", pq_target: "2026-11-01" }), today)!.plan, "Hybrid KEM");
  assert.equal(w({ status: "Planned", validation: "Not validated" }), null, "planned uses are not on a POA&M yet");
});

test("summary counts", () => {
  const s = cryptoSummary([c({}), c({ id: 2, protects_cui: 1, validation: "Not validated", algorithms: "RSA-2048" }), c({ id: 3, status: "Planned", sunset_date: "2027-01-15" }), c({ id: 4, status: "Retired", validation: "Not validated" })], today);
  assert.deepEqual(s, { total: 3, inUse: 2, planned: 1, cui: 1, notValidated: 1, cuiNotValidated: 1, lapsing: 1, vulnerable: 1, planned_pq: 0, issues: 1 });
});

test("reminders and CSV", () => {
  const out = cryptoReminders({ id: 5, name: "DMA" }, [
    c({ protects_cui: 1, validation: "Not validated", name: "Backups" }),
    c({ id: 2, name: "VPN", cert_status: "Revoked", cmvp_cert: "3911" }),
    c({ id: 3, name: "Portal", algorithms: "TLS 1.2", pq_plan: "Hybrid KEM", pq_target: "2026-11-01" }),
    c({ id: 4, name: "Disk", sunset_date: "2027-01-10" }),
    c({ id: 5, name: "Old", status: "Retired", protects_cui: 1, validation: "Not validated" }),
  ], today);
  assert.deepEqual(out.map((r) => `${r.urgency} | ${r.title}`), [
    "Overdue | Backups protects CUI without FIPS-validated cryptography (3.13.11).",
    "Overdue | VPN: CMVP certificate 3911 was revoked; replace the module.",
    "Overdue | Portal: the post-quantum migration planned for 2026-11-01 has not happened.",
    "Due soon | Disk: the module's FIPS validation sunsets 2027-01-10.",
  ]);
  assert.ok(out.every((r) => r.kind === "Cryptography" && r.path === "/systems/5/crypto"));
  const row = cryptoCsvRow({ ...c({ algorithms: "TLS 1.0, RSA-2048" }), component_name: "web01" }, checkCrypto(c({ algorithms: "TLS 1.0, RSA-2048" }), today));
  assert.equal(row.length, CRYPTO_CSV_HEAD.length);
  assert.deepEqual([row[4], row[6], row[7]], ["web01", "Quantum-vulnerable", "TLS 1.0 or 1.1"]);
});

test("roll-up counts over uses in service", async () => {
  const { cryptoPosture } = await import("../src/lib/crypto-core.ts");
  assert.deepEqual(cryptoPosture([
    c({ protects_cui: 1, validation: "Not validated" }),
    c({ id: 2, cert_status: "Revoked" }),
    c({ id: 3, validation: "FIPS 140-2", cert_status: "Historical" }),
    c({ id: 4, algorithms: "TLS 1.2", pq_plan: "x", pq_target: "2026-01-01" }),
    c({ id: 5, status: "Planned", protects_cui: 1, validation: "Not validated" }),
    c({ id: 6, status: "Retired", cert_status: "Revoked" }),
  ], today), { cui: 1, revoked: 1, lapsed: 1, pqOverdue: 1 });
});

test("scan plugins about cryptography are recognized by name", async () => {
  const { isCryptoPlugin } = await import("../src/lib/crypto-core.ts");
  for (const n of ["TLS Version 1.0 Protocol Detection", "SSL Version 2 and 3 Protocol Detection", "SSH Weak Algorithms Supported", "SSL Certificate Signed Using Weak Hashing Algorithm",
    "SSL Medium Strength Cipher Suites Supported (SWEET32)", "SSL RC4 Cipher Suites Supported (Bar Mitzvah)", "OpenSSL 3.0.0 < 3.0.12 Multiple Vulnerabilities", "SSH Server CBC Mode Ciphers Enabled",
    "SSL/TLS Diffie-Hellman Modulus <= 1024 Bits (Logjam)", "TLS Version 1.1 Deprecated Protocol"]) assert.ok(isCryptoPlugin(n), n);
  for (const n of ["Apache Tomcat 9.0.0.M1 < 9.0.83 Multiple Vulnerabilities", "Microsoft Windows SMB Server (2017-03) Multiple Vulnerabilities", "KB5034441: Windows 10 Security Update", "Oracle Java SE Multiple Vulnerabilities (January 2024 CPU)", "Sshd configuration"]) assert.ok(!isCryptoPlugin(n), n);
});

test("national security systems: names below CNSA are flagged", async () => {
  const { belowCnsa } = await import("../src/lib/crypto-core.ts");
  assert.deepEqual(belowCnsa("TLS 1.3: ECDHE P-384, AES-256-GCM, SHA-384; RSA-3072 certificate"), []);
  assert.deepEqual(belowCnsa("TLS 1.2: ECDHE P-256, AES-128-GCM, SHA-256; RSA-2048"), ["AES-128", "SHA-256", "curves below P-384", "RSA or DH under 3072 bits"]);
  assert.deepEqual(belowCnsa("SSH: curve25519-sha256, ssh-ed25519"), ["SHA-256", "Curve25519 or Curve448"]);
  assert.deepEqual(belowCnsa("ML-KEM-768 hybrid, ML-DSA-65"), ["ML-KEM below ML-KEM-1024", "ML-DSA below ML-DSA-87"]);
  assert.deepEqual(belowCnsa("ML-KEM-1024, ML-DSA-87, AES-256, SHA-512"), []);
  // NSA's CNSA 2.0 FAQ (Ver. 2.2): single-tree LMS and XMSS allowed, LMS SHA-256/192 recommended; HSS, XMSS^MT, SLH-DSA,
  // FN-DSA and general-purpose SHA-3 are not; Kyber or Dilithium by name may not be FIPS 203 or 204.
  assert.deepEqual(belowCnsa("Firmware signing: LMS SHA-256/192, XMSS"), []);
  assert.deepEqual(belowCnsa("Firmware signing: HSS"), ["HSS or XMSS^MT (only single-tree LMS and XMSS are allowed)"]);
  assert.deepEqual(belowCnsa("XMSS^MT"), ["HSS or XMSS^MT (only single-tree LMS and XMSS are allowed)"]);
  assert.deepEqual(belowCnsa("SLH-DSA-SHA2-256s"), ["SLH-DSA (not approved for any use in NSS)"]);
  assert.deepEqual(belowCnsa("SPHINCS+ signatures"), ["SLH-DSA (not approved for any use in NSS)"]);
  assert.deepEqual(belowCnsa("Falcon-1024"), ["FN-DSA (not in CNSA 2.0)"]);
  assert.deepEqual(belowCnsa("SHA3-384 checksums"), ["SHA-3 or SHAKE (allowed only inside hardware, as SHA3-384 or SHA3-512)"]);
  assert.deepEqual(belowCnsa("CRYSTALS-Kyber1024"), ["Kyber or Dilithium by name (CNSA 2.0 needs FIPS 203 ML-KEM or FIPS 204 ML-DSA)"]);
  const k = (nss: boolean) => checkCrypto(c({ algorithms: "TLS 1.2: ECDHE P-256, AES-128-GCM", pq_plan: "x" }), today, { nss }).warnings;
  assert.deepEqual(k(false), []);
  assert.match(k(true)[0], /^National security system: names AES-128, curves below P-384, below the CNSA suite that CNSSP 15 calls for/);
});

test("a spreadsheet import reads the inventory's own CSV back", async () => {
  const { cryptoFromRows } = await import("../src/lib/crypto-core.ts");
  const { isoDate } = await import("../src/lib/inventory-core.ts");
  const src = [
    c({ name: "Portal TLS", component_id: 7, protects_cui: 1, algorithms: "TLS 1.3, ECDHE P-384", pq_plan: "Hybrid ML-KEM", pq_target: "2028-06-30", notes: "Load balancer" }),
    c({ id: 2, name: "Backups", use: "Data at rest", validation: "Not validated", cmvp_cert: "", cert_status: "", status: "Planned", algorithms: "AES-256" }),
    c({ id: 3, name: "Old VPN", use: "Remote access", validation: "FIPS 140-2", cmvp_cert: "1234", cert_status: "Historical", sunset_date: "2026-09-21", status: "Retired" }),
  ];
  const rows = [CRYPTO_CSV_HEAD, ...src.map((x) => cryptoCsvRow({ ...x, component_name: x.component_id === 7 ? "web01" : null }, checkCrypto(x, today)))];
  const { items, errors, notes } = cryptoFromRows(rows, [{ id: 7, name: "WEB01" }], isoDate);
  assert.deepEqual([errors, notes], [[], []]);
  const strip = ({ id: _id, quantum: _q, ...rest }: CryptoItem) => rest;
  assert.deepEqual(items, src.map((x) => ({ ...strip(x), quantum: "" })));
});

test("import: header variants, defaults and notes", async () => {
  const { cryptoFromRows } = await import("../src/lib/crypto-core.ts");
  const { isoDate } = await import("../src/lib/inventory-core.ts");
  const r = cryptoFromRows([
    ["Where it is used", "Algorithm", "FIPS validation", "CMVP", "Host", "Planned migration date"],
    ["SSH", "curve25519", "FIPS 140-3 validated", "4321", "nohost", "06/30/2027"],
    ["", "AES", "", "", "", ""],
    ["Disk", "XTS-AES-256", "no", "", "", "soon"],
  ], [], isoDate);
  assert.deepEqual(r.errors, ["Row 3: no name."]);
  assert.deepEqual(r.notes, ['Row 2: component "nohost" is not in the inventory; left unlinked.', 'Row 4: Planned migration "soon" is not a date; left blank.']);
  assert.deepEqual(r.items.map((x) => [x.name, x.use, x.status, x.validation, x.cmvp_cert, x.pq_target]), [["SSH", "Other", "In use", "FIPS 140-3", "4321", "2027-06-30"], ["Disk", "Other", "In use", "Not validated", "", null]]);
  assert.deepEqual(cryptoFromRows([["Algorithms"], ["AES"]], [], isoDate).errors, ['Need a "Name" column in the first row (where the cryptography is used).']);
});

test("across systems: filters, most urgent first, and the CSV row", async () => {
  const { cryptoMatches, cryptoOrder, cryptoFilterOf, cryptoAcrossCsvRow, unplannedPq } = await import("../src/lib/crypto-core.ts");
  const S = (list: CryptoItem[], nss = false) => ({ ...cryptoSummary(list, today, { nss }), nss });
  const fine = S([c({})]), empty = S([]), retiredOnly = S([c({ status: "Retired", protects_cui: 1, validation: "Not validated" })]);
  const cui = S([c({ protects_cui: 1, validation: "Not validated" }), c({ id: 2, protects_cui: 1, validation: "Not validated" })]);
  const lapsing = S([c({ sunset_date: "2027-03-01" })]), pq = S([c({ algorithms: "TLS 1.2, ECDHE" })]), pqPlanned = S([c({ algorithms: "TLS 1.2, ECDHE", pq_plan: "ML-KEM hybrid", pq_target: "2027-06-30" })]);
  assert.equal(retiredOnly.total, 0, "retired uses are left out, as on the system's tab");
  assert.deepEqual([unplannedPq(pq), unplannedPq(pqPlanned)], [1, 0]);
  const list = [fine, empty, cui, lapsing, pq, pqPlanned];
  const m = (k: Parameters<typeof cryptoMatches>[1]) => list.map((x) => cryptoMatches(x, k));
  assert.deepEqual(m("attention"), [false, true, true, true, true, false]);
  assert.deepEqual(m("issues"), [false, false, true, false, false, false]);
  assert.deepEqual(m("cui"), [false, false, true, false, false, false]);
  assert.deepEqual(m("lapsing"), [false, false, false, true, false, false]);
  assert.deepEqual(m("pq"), [false, false, false, false, true, false]);
  assert.deepEqual(m("empty"), [false, true, false, false, false, false]);
  assert.ok(m("all").every(Boolean));
  assert.deepEqual([cryptoFilterOf(null), cryptoFilterOf("bogus"), cryptoFilterOf("pq")], ["attention", "attention", "pq"]);
  const oneIssue = S([c({ protects_cui: 1, validation: "Not validated" })]);
  assert.deepEqual([fine, empty, pq, lapsing, oneIssue, cui].sort(cryptoOrder), [cui, oneIssue, lapsing, pq, empty, fine], "issues (most first), lapsing, no post-quantum plan, no inventory, then the rest");
  assert.deepEqual(cryptoAcrossCsvRow(S([c({ protects_cui: 1, validation: "Not validated", algorithms: "RSA-2048" })], true)), ["Yes", "1", "1", "0", "1", "1", "1", "0", "1", "0", "1"]);
});
