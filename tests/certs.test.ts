import { test } from "node:test";
import assert from "node:assert/strict";
import { checkCert, certSummary, certReminders, guessIssuerType, certCsvRow, certMatches, certFilterOf, parseCertRows, CERT_CSV_HEAD, type Cert } from "../src/lib/certs-core.ts";

const today = "2026-11-29";
const c = (o: Partial<Cert> = {}): Cert => ({
  name: "Portal TLS", use: "TLS server", status: "In use", subject: "CN=portal.example.mil", issuer: "CN=DOD SW CA-75, OU=PKI, OU=DoD, O=U.S. Government, C=US",
  issuer_type: "DoD PKI", serial: "01", not_before: "2026-01-01", not_after: "2027-06-01", key_alg: "rsa", key_size: 2048, curve: "", sans: "", sha256: "", notes: "", ...o,
});

test("the issuer is read from DoD PKI, ECA and federal names, or left for the user", () => {
  assert.equal(guessIssuerType("CN=a", "CN=DOD SW CA-75, OU=PKI, OU=DoD, O=U.S. Government, C=US"), "DoD PKI");
  assert.equal(guessIssuerType("CN=a", "CN=ORC ECA SW 7, OU=ECA, O=U.S. Government, C=US"), "DoD ECA");
  assert.equal(guessIssuerType("CN=a", "CN=Some Agency CA, OU=Certification Authorities, O=U.S. Government, C=US"), "Federal PKI");
  assert.equal(guessIssuerType("CN=a", "CN=R11, O=Let's Encrypt, C=US"), "");
  assert.equal(guessIssuerType("CN=box.local", "CN=box.local"), "Self-signed");
});

test("expiry: expired and within 30 days are problems, within 60 days a warning", () => {
  assert.equal(checkCert(c(), today, true).tone, "ok");
  const gone = checkCert(c({ not_after: "2026-11-01" }), today, true);
  assert.equal(gone.state, "Expired");
  assert.match(gone.problems[0], /Expired 2026-11-01/);
  const soon = checkCert(c({ not_after: "2026-12-20" }), today, true);
  assert.equal(soon.state, "Expiring");
  assert.equal(soon.tone, "bad");
  assert.match(soon.problems[0], /Expires in 21 days/);
  const later = checkCert(c({ not_after: "2027-01-20" }), today, true);
  assert.equal(later.tone, "warn");
  assert.equal(later.daysLeft, 52);
  assert.equal(checkCert(c({ not_after: "2026-11-01", status: "Retired" }), today, true).state, "Retired", "retired entries aren't judged");
});

test("keys and issuers", () => {
  assert.match(checkCert(c({ key_size: 1024 }), today, false).problems.join(), /RSA key of 1024 bits/);
  assert.match(checkCert(c({ key_alg: "dsa", key_size: 2048 }), today, false).problems.join(), /DSA key/);
  assert.equal(checkCert(c({ key_alg: "ec", key_size: null, curve: "prime256v1" }), today, false).tone, "ok");
  assert.match(checkCert(c({ key_alg: "ec", key_size: null, curve: "secp256k1" }), today, false).warnings.join(), /not one of the NIST curves/);
  assert.match(checkCert(c({ issuer_type: "Self-signed" }), today, false).warnings.join(), /Self-signed/);
  assert.match(checkCert(c({ issuer_type: "Commercial" }), today, true).warnings.join(), /Commercial issuer on a DoD system/);
  assert.equal(checkCert(c({ issuer_type: "Commercial", not_before: "2026-06-01" }), today, false).tone, "ok", "only DoD systems");
  assert.match(checkCert(c({ issuer_type: "" }), today, false).warnings.join(), /Record who issued it/);
});

test("summary and reminders skip retired certificates", () => {
  const rows = [c({ not_after: "2026-11-01" }), c({ name: "VPN", not_after: "2026-12-10" }), c({ name: "Old", status: "Retired", not_after: "2020-01-01" }), c({ name: "Fine" })];
  assert.deepEqual(certSummary(rows.map((r) => checkCert(r, today, true))), { inUse: 3, expired: 1, expiring: 1, attention: 2 });
  const rs = certReminders({ id: 3, name: "DMA" }, rows, today, true);
  assert.deepEqual(rs.map((r) => [r.urgency, r.title, r.path]), [
    ["Overdue", "Certificate Portal TLS expired 2026-11-01.", "/systems/3/crypto/certificates"],
    ["Due soon", "Certificate VPN expires 2026-12-10 (11 days).", "/systems/3/crypto/certificates"],
  ]);
});

test("the CSV row carries the check", () => {
  const x = c({ not_after: "2026-12-10" });
  const row = certCsvRow({ ...x, component_name: "web01", source: "Uploaded" }, checkCert(x, today, true));
  assert.equal(row.length, CERT_CSV_HEAD.length);
  assert.deepEqual([row[0], row[3], row[9], row[10], row[15]], ["Portal TLS", "web01", "2026-12-10", 11, "Expiring"]);
  assert.match(String(row[16]), /Expires in 11 days/);
});

test("the cross-system filter", () => {
  const k = (o: Partial<Cert>) => checkCert(c(o), today, true);
  const gone = k({ not_after: "2026-11-01" }), soon = k({ not_after: "2026-12-20" }), weak = k({ key_size: 1024 }), fine = k({}), retired = k({ status: "Retired" });
  assert.deepEqual([gone, soon, weak, fine, retired].map((x) => certMatches(x, "attention")), [true, true, true, false, false]);
  assert.deepEqual([gone, soon, weak, fine, retired].map((x) => certMatches(x, "expired")), [true, false, false, false, false]);
  assert.deepEqual([gone, soon, weak, fine, retired].map((x) => certMatches(x, "expiring")), [false, true, false, false, false]);
  assert.deepEqual([gone, soon, weak, fine, retired].map((x) => certMatches(x, "all")), [true, true, true, true, false]);
  assert.equal(certFilterOf("expired"), "expired");
  assert.equal(certFilterOf("bogus"), "attention");
  assert.equal(certFilterOf(null), "attention");
});

test("a valid-from date after the expiry date is flagged", () => {
  assert.match(checkCert(c({ not_before: "2027-08-01", not_after: "2027-06-01" }), today, false).warnings.join(), /valid-from date 2027-08-01 is after the expiry date/);
});

test("a certificate's owner gets its reminder instead of the system's leads", () => {
  const rows = [c({ name: "Owned", not_after: "2026-12-10", owner_id: 7 }), c({ name: "Unowned", not_after: "2026-12-10" })];
  const [owned, unowned] = certReminders({ id: 3, name: "DMA" }, rows, today, true);
  assert.deepEqual([owned.users, owned.roles, owned.title], [[7], [], "Assigned to you: certificate Owned expires 2026-12-10 (11 days)."]);
  assert.deepEqual([unowned.users, unowned.roles], [undefined, ["ISSM", "ISSO", "SO"]]);
  const row = certCsvRow({ ...rows[0], component_name: null, source: "Entered", owner_name: "Pat Lee" }, checkCert(rows[0], today, true));
  assert.equal(row[CERT_CSV_HEAD.indexOf("Owner")], "Pat Lee");
});

test("a disabled owner's certificate reminders go back to the system's leads", () => {
  const [r] = certReminders({ id: 3, name: "DMA" }, [c({ not_after: "2026-12-10", owner_id: 7, owner_active: 0 })], today, true);
  assert.deepEqual([r.users, r.roles], [undefined, ["ISSM", "ISSO", "SO"]]);
  assert.match(r.title, /^Certificate /);
});

test("certificates from a spreadsheet, including this app's own CSV", () => {
  const x = c({ not_after: "2027-06-01", not_before: "2026-01-01", sha256: "AB:CD" });
  const row = certCsvRow({ ...x, component_name: null, source: "Uploaded" }, checkCert(x, today, true));
  const back = parseCertRows([CERT_CSV_HEAD, row as string[]]);
  assert.deepEqual(back.errors, []);
  assert.deepEqual([back.entries[0].name, back.entries[0].not_after, back.entries[0].key_alg, back.entries[0].key_size, back.entries[0].issuer_type, back.entries[0].sha256], ["Portal TLS", "2027-06-01", "rsa", 2048, "DoD PKI", "AB:CD"]);
  const bad = parseCertRows([["Where Used", "Expires", "Use", "Issued By"], ["", "2027-01-01", "", ""], ["VPN", "soon", "", ""], ["Web", "2027-01-01", "Teleport", "Acme"]]);
  assert.deepEqual(bad.errors, ["Row 2: no Where Used.", 'Row 3: Expires "soon" is not a date.', 'Row 4: use "Teleport" is not one of TLS server, TLS client, Code signing, Email (S/MIME), Device or VPN, Other.', 'Row 4: issued by "Acme" is not one of DoD PKI, DoD ECA, Federal PKI, Commercial, Internal CA, Self-signed.']);
  assert.deepEqual(parseCertRows([["Where Used"], ["x"]]).errors, ["No Expires column."]);
  const ec = parseCertRows([["Name", "Expires", "Key"], ["Portal", "06/01/2027", "ec prime256v1"]]).entries[0];
  assert.deepEqual([ec.key_alg, ec.curve, ec.not_after], ["ec", "prime256v1", "2027-06-01"]);
});

test("a certificate list passes Owner and Component through for the import to resolve", () => {
  const e = parseCertRows([["Where Used", "Expires", "Owner", "Component"], ["Portal", "2027-01-01", "pat.lee", "web01"]]).entries[0];
  assert.deepEqual([e.owner_text, e.component_text, e.line], ["pat.lee", "web01", 2]);
});

test("an uploaded TLS server certificate without SANs is flagged; entered ones are not", () => {
  assert.ok(checkCert(c({ source: "Uploaded" }), today, true).warnings.some((x) => x.includes("subject alternative names")));
  assert.ok(!checkCert(c({ source: "Uploaded", sans: "DNS:portal.example.mil" }), today, true).warnings.length);
  assert.ok(!checkCert(c(), today, true).warnings.length, "entered by hand: SANs may just not be recorded");
  assert.ok(!checkCert(c({ source: "Uploaded", use: "Code signing" }), today, true).warnings.some((x) => x.includes("subject alternative")));
});

test("a commercial TLS certificate valid for more than 398 days is flagged", () => {
  const long = c({ issuer_type: "Commercial", not_before: "2026-01-01", not_after: "2027-06-01" });
  assert.ok(checkCert(long, today, false).warnings.some((x) => x.includes("398 days")));
  assert.ok(!checkCert(c({ issuer_type: "Commercial", not_before: "2026-06-01", not_after: "2027-06-01" }), today, false).warnings.length);
  assert.ok(!checkCert(c({ not_before: "2026-01-01", not_after: "2027-06-01" }), today, true).warnings.length, "DoD PKI: not a public CA");
});

test("the No owner filter lists certificates in use with no owner or a disabled one", () => {
  const k = checkCert(c(), today, true);
  assert.equal(certMatches(k, "unowned", c()), true);
  assert.equal(certMatches(k, "unowned", c({ owner_id: 4, owner_active: 1 })), false);
  assert.equal(certMatches(k, "unowned", c({ owner_id: 4, owner_active: 0 })), true, "owner's account disabled");
  assert.equal(certMatches(checkCert(c({ status: "Retired" }), today, true), "unowned", c()), false);
  assert.equal(certFilterOf("unowned"), "unowned");
});

test("a certificate whose owner's account is disabled is flagged", () => {
  assert.ok(checkCert(c({ owner_id: 7, owner_active: 0 }), today, true).warnings.some((x) => x.includes("owner's account is disabled")));
  assert.equal(checkCert(c({ owner_id: 7, owner_active: 1 }), today, true).tone, "ok");
  assert.equal(checkCert(c({ owner_id: 7, owner_active: 0, status: "Retired" }), today, true).warnings.length, 0, "retired: not checked");
});

test("the chain checked at upload: revoked and bad signatures are problems, an incomplete chain a warning", () => {
  const at = { chain_checked: "2026-11-20 10:00:00" };
  const rev = checkCert(c({ ...at, chain_status: "Revoked", chain_detail: "Listed as revoked on the CRL from \"X\" issued 2026-11-19." }), today, true);
  assert.equal(rev.tone, "bad"); assert.match(rev.problems.join(), /^Revoked \(checked 2026-11-20\): Listed as revoked/);
  assert.match(checkCert(c({ ...at, chain_status: "Signature invalid", chain_detail: "d" }), today, true).problems.join(), /Signature doesn't verify/);
  const inc = checkCert(c({ ...at, chain_status: "Incomplete", chain_detail: "No CA certificate for \"X\"." }), today, true);
  assert.equal(inc.tone, "warn"); assert.match(inc.warnings.join(), /Chain not validated \(checked 2026-11-20\).*Upload it with its issuing CA certificates/);
  const oc = checkCert(c({ ocsp_status: "Revoked", ocsp_detail: "Revoked, per its CA's OCSP responder.", ocsp_checked: "2026-11-21 09:00:00" }), today, true);
  assert.equal(oc.tone, "bad"); assert.match(oc.problems.join(), /^Revoked \(OCSP, checked 2026-11-21\): Revoked, per its CA's OCSP responder\./);
  for (const s of ["Good", "Undetermined"]) assert.equal(checkCert(c({ ocsp_status: s, ocsp_detail: "d" }), today, true).tone, "ok", `OCSP ${s}`);
  for (const s of ["Trusted", "Chained", ""]) assert.equal(checkCert(c({ ...at, chain_status: s, chain_detail: "d" }), today, true).tone, "ok", s || "not checked");
});

test("national security systems: certificate keys below CNSA (CNSSP 15) are flagged", () => {
  const w = (o: Partial<Cert>, nss = true) => checkCert(c(o), today, true, nss).warnings.join(" ");
  assert.match(w({ key_alg: "rsa", key_size: 2048 }), /RSA key of 2048 bits on a national security system: below CNSA/);
  assert.doesNotMatch(w({ key_alg: "rsa", key_size: 3072 }), /CNSA/);
  assert.doesNotMatch(w({ key_alg: "rsa", key_size: 2048 }, false), /CNSA/, "only on a national security system");
  assert.match(w({ key_alg: "ec", curve: "prime256v1" }), /Elliptic curve prime256v1 on a national security system: CNSA.*uses P-384/);
  assert.doesNotMatch(w({ key_alg: "ec", curve: "secp384r1" }), /CNSA/);
  assert.doesNotMatch(w({ key_alg: "ec", curve: "P-384" }), /CNSA/);
  assert.match(w({ key_alg: "ed25519" }), /Ed25519 key on a national security system: not in CNSA/);
  assert.doesNotMatch(w({ key_alg: "rsa", key_size: 1024 }), /CNSA/, "a key under 2048 bits is already a problem of its own");
});
