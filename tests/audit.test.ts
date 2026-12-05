// The A.U.D.I.T. snapshot reader and evaluation, checked against A.U.D.I.T.'s own code (a sibling ../audit checkout, when present):
// the copied rule files must match it, and snapshots it produces must read the same in RAMP.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { parseAuditSnapshot, evaluateSnapshot, controlEvidence, type AuditPayload } from "../src/lib/audit-status-core.ts";

const AUDIT = path.resolve(import.meta.dirname, "..", "..", "audit", "app");
const haveAudit = fs.existsSync(path.join(AUDIT, "organization-status-package.ts"));
const COPIED = path.resolve(import.meta.dirname, "..", "src", "lib", "audit-rules");
const FILES = ["filename-utils.ts", "privileged-type-utils.ts", "compliance-time-zone.ts", "compliance-rules.ts", "user-requirements.ts", path.join("domain", "requirement-policy.ts")];

const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const daysAgo = (n: number) => { const d = new Date(Date.now() - n * 86400000); return `${String(d.getUTCDate()).padStart(2, "0")}${MON[d.getUTCMonth()]}${d.getUTCFullYear()}`; };
const art = (last: string, first: string, kind: string, file: string, age: number) => ({ kind, filename: `${last}_${first}_(TST)_${file}_${daysAgo(age)}.pdf` });

// Fictional users only.
function samplePayload(system: AuditPayload["system"] = { id: "sys-test", name: "Test Enclave", type: "Enclave" }): AuditPayload {
  const u = (id: string, last: string, first: string, extra: Partial<AuditPayload["users"][number]>) => ({ id, last, first, middle: "", email: `${first.toLowerCase()}.${last.toLowerCase()}@example.test`, disabled: false, roles: ["General"], privilegedTypes: [] as string[], artifacts: [] as AuditPayload["users"][number]["artifacts"], exceptions: [] as AuditPayload["users"][number]["exceptions"], ...extra });
  const inAYear = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
  return {
    format: "AUDIT Organization Status", version: 1, generatedAtUtc: new Date().toISOString(), applicationVersion: "1.5.0", ruleSetVersion: "2026.11.30-1",
    system, organization: "TST",
    users: [
      u("u1", "Alpha", "Ann", { artifacts: [art("Alpha", "Ann", "SAAR", "SAAR", 400), art("Alpha", "Ann", "DoD Cyber Cert", "Cyber_Awareness", 100), art("Alpha", "Ann", "User Agreement", "User_Agreement", 50)] }),
      u("u2", "Bravo", "Ben", { artifacts: [art("Bravo", "Ben", "SAAR", "SAAR", 30), art("Bravo", "Ben", "User Agreement", "User_Agreement", 20)] }),
      u("u3", "Charlie", "Cy", { roles: ["General", "Privileged"], privilegedTypes: ["_DEV"], artifacts: [art("Charlie", "Cy", "SAAR", "PRIV_DEV_SAAR", 10), art("Charlie", "Cy", "DoD Cyber Cert", "Cyber_Awareness", 10), art("Charlie", "Cy", "User Agreement", "User_Agreement", 10), art("Charlie", "Cy", "8140 Cert Memo", "8140_Cert_Memo", 400), art("Charlie", "Cy", "Privileged User Training Cert", "Privileged_User_Training_Cert", 350)] }),
      u("u4", "Delta", "Dee", { roles: ["Privileged"], privilegedTypes: ["DTA"], artifacts: [art("Delta", "Dee", "SAAR", "PRIV_DTA_SAAR", 5), art("Delta", "Dee", "DoD Cyber Cert", "Cyber_Awareness", 5), art("Delta", "Dee", "User Agreement", "User_Agreement", 5), art("Delta", "Dee", "Privileged User Training Cert", "Privileged_User_Training_Cert", 5), art("Delta", "Dee", "DTA Training", "DTA_Training", 5)] }),
      u("u5", "Echo", "Eve", { disabled: true, artifacts: [art("Echo", "Eve", "SAAR", "SAAR_DISABLED", 900)] }),
      u("u6", "Foxtrot", "Fay", { artifacts: [art("Foxtrot", "Fay", "SAAR", "SAAR", 30), art("Foxtrot", "Fay", "User Agreement", "User_Agreement", 30)], exceptions: [{ artifact: "DoD Cyber Cert", reason: "Deployed; waiver signed", expiresOn: inAYear }] }),
    ],
  };
}

// Compared with A.U.D.I.T.'s main branch as the checkout last fetched it (origin/main), not whatever branch or unsaved
// work the checkout has open; a checkout without git history is compared as it stands.
const auditMain = (f: string): string | null => {
  try { return execFileSync("git", ["-C", AUDIT, "show", `origin/main:app/${f.split(path.sep).join("/")}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); }
  catch { return null; }
};
test("the copied rule files are A.U.D.I.T.'s, unchanged", { skip: !haveAudit && "audit checkout not found" }, () => {
  // Line endings may differ by checkout (Git normalizes them); the content may not.
  const lf = (s: string) => s.replace(/\r\n/g, "\n");
  for (const f of FILES) {
    const theirs = auditMain(f) ?? fs.readFileSync(path.join(AUDIT, f), "utf8");
    assert.equal(lf(fs.readFileSync(path.join(COPIED, f), "utf8")), lf(theirs), `${f} differs from A.U.D.I.T.'s main branch; copy the newer one (see src/lib/audit-rules/SOURCE.md)`);
  }
});

test("built-in rules, as A.U.D.I.T. judges them", () => {
  const ev = Object.fromEntries(evaluateSnapshot(samplePayload()).map((e) => [e.user.id, e]));
  assert.equal(ev.u1.compliant, true, "the SAAR never expires; annual items current");
  assert.equal(ev.u1.status.SAAR.status, "Current");
  assert.equal(ev.u2.status["DoD Cyber Cert"].status, "Missing");
  assert.equal(ev.u3.status["8140 Cert Memo"].status, "Overdue");
  assert.equal(ev.u3.status["Privileged User Training Cert"].status, "Due Soon");
  assert.deepEqual(ev.u4.required, ["SAAR", "DoD Cyber Cert", "User Agreement", "Privileged User Training Cert", "DTA Training"], "DTA-only privileged users skip the 8140 memo");
  assert.equal(ev.u4.compliant, true);
  assert.equal(ev.u5.compliant, false, "disabled users are never counted compliant");
  assert.equal(ev.u6.status["DoD Cyber Cert"].status, "Missing");
  assert.equal(ev.u6.status["DoD Cyber Cert"].exception?.reason, "Deployed; waiver signed", "the exception is shown beside the item");
  assert.equal(ev.u6.compliant, false, "an exception doesn't make the user compliant in A.U.D.I.T.");
  const ctl = controlEvidence(Object.values(ev));
  assert.equal(ctl.find((c) => c.control === "ac-2")!.applicable, 5, "disabled user excluded");
  const at3 = ctl.find((c) => c.control === "at-3")!;
  assert.deepEqual([at3.applicable, at3.compliant], [2, 1], "AT-3 applies to privileged users only");
});

test("a system's own evidence requirements: what's required, renewal, the Due Soon window and display names", () => {
  const policy = { requirements: [{ kind: "SAAR", audience: "All Users" as const }, { kind: "User Agreement", audience: "All Users" as const, renewalMonths: 6 }], dueSoonDays: 60, typeLabels: [{ kind: "SAAR", label: "Access Request (DD 2875)" }] };
  const p = samplePayload({ id: "sys-own", name: "Own Rules", type: "Enclave", requirementPolicy: policy, timeZone: "America/Chicago" });
  p.users = [
    { ...p.users[0], id: "a", artifacts: [art("Alpha", "Ann", "SAAR", "SAAR", 10), art("Alpha", "Ann", "User Agreement", "User_Agreement", 100)] },
    { ...p.users[0], id: "b", artifacts: [art("Alpha", "Ann", "SAAR", "SAAR", 10), art("Alpha", "Ann", "User Agreement", "User_Agreement", 150)] },
    { ...p.users[0], id: "c", artifacts: [art("Alpha", "Ann", "SAAR", "SAAR", 10), art("Alpha", "Ann", "User Agreement", "User_Agreement", 200)] },
  ];
  const [a, b, c] = evaluateSnapshot(p);
  assert.deepEqual(a.required, ["SAAR", "User Agreement"], "only what this system requires");
  assert.equal(a.status.SAAR.label, "Access Request (DD 2875)");
  assert.deepEqual([a.status["User Agreement"].status, b.status["User Agreement"].status, c.status["User Agreement"].status], ["Current", "Due Soon", "Overdue"], "6-month renewal, 60-day window");
  assert.equal(a.compliant, true);
});

test("snapshots of other formats, and damaged ones, are refused", async () => {
  await assert.rejects(parseAuditSnapshot("{"), /not valid JSON/);
  await assert.rejects(parseAuditSnapshot(JSON.stringify({ payload: { ...samplePayload(), format: "OTHER Organization Status" }, contentSha256: "x" })), /RAMP reads A\.U\.D\.I\.T\./);
  await assert.rejects(parseAuditSnapshot(JSON.stringify({ payload: samplePayload(), contentSha256: "0".repeat(64) })), /SHA-256 integrity/);
  await assert.rejects(parseAuditSnapshot(JSON.stringify({ payload: samplePayload({ id: "s", name: "S", type: "E", timeZone: "Mars/Olympus" }), contentSha256: "0".repeat(64) })), /time zone/);
});

test("a plain snapshot made by A.U.D.I.T. reads the same in RAMP, with the system's own rules", { skip: !haveAudit && "audit checkout not found" }, async () => {
  const audit = await import(pathToFileURL(path.join(AUDIT, "organization-status-package.ts")).href);
  for (const system of [undefined, { id: "sys-own", name: "Own Rules", type: "Enclave", requirementPolicy: { requirements: [{ kind: "SAAR", audience: "All Users" }], dueSoonDays: 45 }, timeZone: "Pacific/Honolulu" }]) {
    const pkg = await audit.createOrganizationStatusPackage(samplePayload(system as AuditPayload["system"] | undefined));
    const text = JSON.stringify(pkg);
    const mine = await parseAuditSnapshot(text), theirs = await audit.parseOrganizationStatusPackage(text);
    assert.equal(mine.contentSha256, pkg.contentSha256);
    assert.deepEqual(mine.payload, theirs.payload);
    assert.equal(mine.encrypted, false);
  }
  const text = JSON.stringify(await audit.createOrganizationStatusPackage(samplePayload()));
  const tampered = JSON.parse(text); tampered.payload.users[1].disabled = true;
  await assert.rejects(parseAuditSnapshot(JSON.stringify(tampered)), /SHA-256 integrity/);
});

test("an encrypted snapshot made by A.U.D.I.T. opens with its passphrase only", { skip: !haveAudit && "audit checkout not found" }, async () => {
  const audit = await import(pathToFileURL(path.join(AUDIT, "organization-status-package.ts")).href);
  const pass = "correct horse battery staple";
  const enc = JSON.stringify(await audit.createEncryptedOrganizationStatusPackage(samplePayload(), pass));
  const mine = await parseAuditSnapshot(enc, pass);
  assert.equal(mine.encrypted, true);
  assert.equal(mine.payload.users.length, 6);
  await assert.rejects(parseAuditSnapshot(enc, "wrong passphrase here"), /could not be opened/);
  await assert.rejects(parseAuditSnapshot(enc), /encrypted/);
});

test("what each user must hold matches A.U.D.I.T.'s own rules", { skip: !haveAudit && "audit checkout not found" }, async () => {
  const { requiredKindsForUser } = await import(pathToFileURL(path.join(AUDIT, "user-requirements.ts")).href);
  const cases = [[], ["General"], ["Privileged"], ["General", "Privileged"]].flatMap((roles) => [[], ["DTA"], ["_DTA"], ["DEV"], ["DTA", "DEV"], ["dta"]].map((types) => ({ roles, privilegedTypes: types })));
  const p = samplePayload();
  p.users = cases.map((c, i) => ({ ...p.users[0], id: `c${i}`, ...c }));
  evaluateSnapshot(p).forEach((e, i) => assert.deepEqual(e.required, requiredKindsForUser(cases[i]), JSON.stringify(cases[i])));
});
