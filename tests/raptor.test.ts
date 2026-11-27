// Cross-checks the RAPTOR snapshot reader against R.A.P.T.O.R.'s own export code (../usertracking).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseRaptorSnapshot, evaluateUser, requiredKinds, controlEvidence, filenameDate, type RaptorPayload } from "../src/lib/raptor-core.ts";

const RAPTOR = path.resolve(import.meta.dirname, "..", "..", "usertracking", "app");
const haveRaptor = fs.existsSync(path.join(RAPTOR, "organization-status-package.ts"));

const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const daysAgo = (n: number) => { const d = new Date(Date.now() - n * 86400000); return `${String(d.getUTCDate()).padStart(2, "0")}${MON[d.getUTCMonth()]}${d.getUTCFullYear()}`; };
const art = (last: string, first: string, kind: string, file: string, age: number) => ({ kind, filename: `${last}_${first}_(TST)_${file}_${daysAgo(age)}.pdf` });

// Fictional users only.
export function samplePayload(): RaptorPayload {
  const u = (id: string, last: string, first: string, extra: Partial<RaptorPayload["users"][number]>) => ({ id, last, first, middle: "", email: `${first.toLowerCase()}.${last.toLowerCase()}@example.test`, disabled: false, roles: ["General"], privilegedTypes: [], artifacts: [], exceptions: [], ...extra });
  return {
    format: "RAPTOR Organization Status", version: 1, generatedAtUtc: new Date().toISOString(), applicationVersion: "1.5.0", ruleSetVersion: "2026.11.22-1",
    system: { id: "sys-test", name: "Test Enclave", type: "Enclave" }, organization: "TST",
    users: [
      u("u1", "Alpha", "Ann", { artifacts: [art("Alpha", "Ann", "SAAR", "SAAR", 400), art("Alpha", "Ann", "DoD Cyber Cert", "Cyber_Awareness", 100), art("Alpha", "Ann", "User Agreement", "User_Agreement", 50)] }),
      u("u2", "Bravo", "Ben", { artifacts: [art("Bravo", "Ben", "SAAR", "SAAR", 30), art("Bravo", "Ben", "User Agreement", "User_Agreement", 20)] }),
      u("u3", "Charlie", "Cy", { roles: ["General", "Privileged"], privilegedTypes: ["_DEV"], artifacts: [art("Charlie", "Cy", "SAAR", "PRIV_DEV_SAAR", 10), art("Charlie", "Cy", "DoD Cyber Cert", "Cyber_Awareness", 10), art("Charlie", "Cy", "User Agreement", "User_Agreement", 10), art("Charlie", "Cy", "8140 Cert Memo", "8140_Qualification_Memo", 380), art("Charlie", "Cy", "Privileged User Training Cert", "Privileged_User_Training", 350)] }),
      u("u4", "Delta", "Dee", { roles: ["Privileged"], privilegedTypes: ["DTA"], artifacts: [art("Delta", "Dee", "SAAR", "PRIV_DTA_SAAR", 5), art("Delta", "Dee", "DoD Cyber Cert", "Cyber_Awareness", 5), art("Delta", "Dee", "User Agreement", "User_Agreement", 5), art("Delta", "Dee", "Privileged User Training Cert", "Privileged_User_Training", 5), art("Delta", "Dee", "DTA Training", "DTA_Training", 5)] }),
      u("u5", "Echo", "Eve", { disabled: true, artifacts: [art("Echo", "Eve", "SAAR", "SAAR_DISABLED", 900)] }),
      u("u6", "Foxtrot", "Fay", { artifacts: [art("Foxtrot", "Fay", "SAAR", "SAAR", 30), art("Foxtrot", "Fay", "User Agreement", "User_Agreement", 30)], exceptions: [{ artifact: "DoD Cyber Cert", reason: "Deployed; waiver signed", expiresOn: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10) }] }),
    ],
  };
}

test("filename dates follow RAPTOR's DDMMMYYYY convention", () => {
  assert.equal(filenameDate("Doe_Jane_(ORG)_SAAR_06OCT2026.pdf")?.toISOString().slice(0, 10), "2026-10-06");
  assert.equal(filenameDate("Doe_Jane_(ORG)_SAAR_31FEB2026.pdf"), undefined);
  assert.equal(filenameDate("Doe_Jane_(ORG)_SAAR_06OCT2099.pdf"), undefined, "future-dated evidence never counts");
});

test("rule evaluation", () => {
  const ev = Object.fromEntries(samplePayload().users.map((x) => [x.id, evaluateUser(x)]));
  assert.equal(ev.u1.compliant, true, "SAAR never expires; annual items current");
  assert.equal(ev.u2.status["DoD Cyber Cert"].status, "Missing");
  assert.equal(ev.u3.status["8140 Cert Memo"].status, "Overdue");
  assert.equal(ev.u3.status["Privileged User Training Cert"].status, "Due Soon");
  assert.deepEqual(ev.u4.required, ["SAAR", "DoD Cyber Cert", "User Agreement", "Privileged User Training Cert", "DTA Training"], "DTA-only privileged users skip the 8140 memo");
  assert.equal(ev.u4.compliant, true);
  assert.equal(ev.u5.compliant, false, "disabled users are never counted compliant");
  assert.equal(ev.u6.status["DoD Cyber Cert"].status, "Exception");
  assert.equal(ev.u6.compliant, true);
  const ac2 = controlEvidence(Object.values(ev)).find((c) => c.control === "ac-2")!;
  assert.equal(ac2.applicable, 5, "disabled user excluded");
  const at3 = controlEvidence(Object.values(ev)).find((c) => c.control === "at-3")!;
  assert.equal(at3.applicable, 2, "AT-3 applies to privileged users only");
  assert.equal(at3.compliant, 1);
});

test("plain snapshot made by RAPTOR parses and verifies", { skip: !haveRaptor && "usertracking checkout not found" }, async () => {
  const raptor = await import(pathToFileURL(path.join(RAPTOR, "organization-status-package.ts")).href);
  const pkg = await raptor.createOrganizationStatusPackage(samplePayload());
  const text = JSON.stringify(pkg);
  const mine = await parseRaptorSnapshot(text);
  const theirs = await raptor.parseOrganizationStatusPackage(text);
  assert.equal(mine.contentSha256, pkg.contentSha256);
  assert.deepEqual(mine.payload, theirs.payload);
  assert.equal(mine.encrypted, false);
  const tampered = JSON.parse(text); tampered.payload.users[1].disabled = true;
  await assert.rejects(parseRaptorSnapshot(JSON.stringify(tampered)), /SHA-256 integrity/);
});

test("encrypted snapshot made by RAPTOR decrypts with the passphrase only", { skip: !haveRaptor && "usertracking checkout not found" }, async () => {
  const raptor = await import(pathToFileURL(path.join(RAPTOR, "organization-status-package.ts")).href);
  const pass = "correct horse battery staple";
  const enc = JSON.stringify(await raptor.createEncryptedOrganizationStatusPackage(samplePayload(), pass));
  const mine = await parseRaptorSnapshot(enc, pass);
  assert.equal(mine.encrypted, true);
  assert.equal(mine.payload.users.length, 6);
  await assert.rejects(parseRaptorSnapshot(enc, "wrong passphrase here"), /could not be opened/);
  await assert.rejects(parseRaptorSnapshot(enc), /encrypted/);
});

test("required evidence matches RAPTOR's own rules", { skip: !haveRaptor && "usertracking checkout not found" }, async () => {
  const { requiredKindsForUser } = await import(pathToFileURL(path.join(RAPTOR, "user-requirements.ts")).href);
  const cases = [[], ["General"], ["Privileged"], ["General", "Privileged"]].flatMap((roles) => [[], ["DTA"], ["_DTA"], ["DEV"], ["DTA", "DEV"], ["dta"]].map((types) => ({ roles, privilegedTypes: types })));
  for (const c of cases) assert.deepEqual(requiredKinds(c), requiredKindsForUser(c), JSON.stringify(c));
});
