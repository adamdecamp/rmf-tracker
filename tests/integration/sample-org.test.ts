// The sample organization (pnpm sample): it goes only into an empty database, marks itself as a sample, gives every account
// a working random password, and fills each area an evaluator would look at with made-up data on example.test names and
// 10.0.0.0/8 addresses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, get, getSetting } from "../../src/lib/db.ts";
import { verifyPassword } from "../../src/lib/auth.ts";
import { buildSampleOrg, hasOrganization, isSampleOrg, SAMPLE_BANNER } from "../../scripts/sample-org/build.ts";

const count = (sql: string) => get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${sql}`)!.n;

test("the sample organization fills an empty database and marks itself as a sample", () => {
  assert.equal(hasOrganization(), false);
  const accounts = buildSampleOrg();
  assert.equal(isSampleOrg(), true);
  assert.equal(getSetting("classification_banner"), SAMPLE_BANNER);
  assert.match(getSetting("org_name") ?? "", /sample organization/);
  assert.equal(getSetting("network_mode"), "airgapped");

  // Every account signs in with the password printed for it, and the passwords differ.
  assert.equal(accounts.length, 7);
  assert.equal(new Set(accounts.map((a) => a.password)).size, accounts.length);
  for (const a of accounts) {
    const u = get<{ password_hash: string; is_admin: number; external_org: string | null }>("SELECT * FROM users WHERE username = ?", a.username)!;
    assert.ok(verifyPassword(a.password, u.password_hash), a.username);
    assert.ok(a.password.length >= 15, "passwords meet the 15-character rule");
    assert.equal(u.is_admin, a.username === "sample.admin" ? 1 : 0);
    assert.equal(!!u.external_org, a.username === "sample.c3pao");
  }

  // Something in each area an evaluator opens first.
  assert.equal(count("systems"), 4);
  assert.ok(count("system_controls WHERE impl_statement <> ''") > 30);
  assert.ok(count("system_controls WHERE inherited_from IS NOT NULL") > 0);
  assert.equal(count("assessment_results WHERE result = 'Other Than Satisfied'"), 2);
  assert.equal(count("poam_items WHERE assessment_id IS NOT NULL"), 2, "both findings have POA&M items");
  assert.ok(count("poam_milestones") >= 5);
  assert.equal(count("ato_conditions"), 2);
  assert.equal(count("fw_assessors"), 1);
  assert.ok(count("task_status WHERE status = 'Complete'") > 0);
  assert.ok(count("audit_log WHERE action = 'Created the sample organization'") === 1);

  // Made-up names and addresses only.
  for (const c of all<{ ip_or_fqdn: string }>("SELECT ip_or_fqdn FROM components"))
    assert.match(c.ip_or_fqdn, /^(10\.\d+\.\d+\.\d+|([a-z0-9-]+\.)*example\.test)$/, c.ip_or_fqdn);
  for (const u of all<{ email: string }>("SELECT email FROM users")) assert.match(u.email, /@example\.test$/);
  for (const s of all<{ name: string }>("SELECT name FROM systems")) assert.match(s.name, /\(sample\)$/);
});

test("the sample never goes into a database that already holds an organization", () => {
  assert.equal(hasOrganization(), true);
  const users = count("users");
  assert.throws(() => buildSampleOrg(), /already holds an organization/);
  assert.equal(count("users"), users);
});
