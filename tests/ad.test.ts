// Active Directory accounts from a sanitized hand-written Get-ADUser CSV export (LDAP attribute columns), not real data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromAdUsers, adTime } from "../src/lib/integ-ad-core.ts";

const now = new Date("2026-11-30T12:00:00Z");
// FILETIME for a date: (ms + 11644473600000) * 10000.
const ft = (iso: string) => String((BigInt(Date.parse(iso)) + 11644473600000n) * 10000n);

test("AD accounts: identities for all, inactivity on enabled accounts, FILETIME and flags read", () => {
  const csv = [
    `"sAMAccountName","userPrincipalName","userAccountControl","lastLogonTimestamp","whenCreated","distinguishedName"`,
    `"TEST.old","test.old@example.test","512","${ft("2026-06-01T08:00:00Z")}","1/5/2024 9:00:00 AM","CN=TEST old,OU=Users,DC=example,DC=test"`,
    `"TEST.recent","","66048","${ft("2026-11-28T08:00:00Z")}","2024-01-05T09:00:00Z","CN=TEST recent,DC=example,DC=test"`,
    `"TEST.gone","","514","${ft("2025-01-01T00:00:00Z")}","2024-01-05T09:00:00Z","CN=TEST gone,DC=example,DC=test"`,
    `"TEST.never","","512","","2026-11-20T00:00:00Z","CN=TEST never,DC=example,DC=test"`,
    `"TEST.neverold","","512","0","2025-01-01T00:00:00Z","CN=TEST neverold,DC=example,DC=test"`,
  ].join("\r\n");
  const b = fromAdUsers(`﻿${csv}`, "users.csv", { days: 90, now });
  assert.equal(b.identities.length, 5);
  assert.deepEqual(b.identities[0], { ref: "example.test\\test.old", account: "test.old", domain: "example.test", upn: "test.old@example.test" });
  const by = Object.fromEntries(b.obs.map((o) => [o.identityRef, o]));
  assert.equal(by["example.test\\test.old"].open, true); assert.equal(by["example.test\\test.old"].severity, "low");
  assert.equal(by["example.test\\test.old"].lastSeen, "2026-06-01T08:00:00.000Z");
  assert.equal(by["example.test\\test.recent"].open, false);
  assert.equal((by["example.test\\test.recent"].raw as any).password_never_expires, true, "0x10000 set");
  assert.ok(!by["example.test\\test.gone"], "disabled (0x2) is inventoried only");
  assert.equal(by["example.test\\test.never"].open, false, "new account with no logon yet");
  assert.equal(by["example.test\\test.neverold"].open, true); assert.equal(by["example.test\\test.neverold"].confidence, "medium");
  assert.ok(b.warnings.some((w) => /1 disabled/.test(w)) && b.warnings.some((w) => /2 enabled account\(s\) have no lastLogonTimestamp/.test(w)) && b.warnings.some((w) => /never to expire/.test(w)));
  assert.equal(adTime("9223372036854775807"), null); assert.equal(adTime(ft("2026-01-02T03:04:05Z")), "2026-01-02T03:04:05.000Z");
});

test("AD accounts: an Enabled column when no userAccountControl; domain from the UPN; clear errors", () => {
  const b = fromAdUsers(`SamAccountName,UserPrincipalName,Enabled,whenCreated\nTEST.a,test.a@corp.example.test,False,2020-01-01\nTEST.b,test.b@corp.example.test,True,2020-01-01\n`, "x.csv", { days: 30, now });
  assert.equal(b.identities[0].domain, "corp.example.test");
  assert.equal(b.obs.length, 1); assert.equal(b.obs[0].open, true);
  assert.ok(b.warnings.some((w) => /No lastLogonTimestamp column/.test(w)));
  assert.throws(() => fromAdUsers("Name,Mail\nx,y\n", "x", { days: 90, now }), /No sAMAccountName column/);
  assert.throws(() => fromAdUsers("sAMAccountName\n", "x", { days: 90, now }), /No account rows/);
});
