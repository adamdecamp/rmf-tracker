import { test } from "node:test";
import assert from "node:assert/strict";
import { run, all } from "../../src/lib/db.ts";
import { stigPoamsFor } from "../../src/lib/stig-poams.ts";
import { user, system, role } from "./fixtures.ts";

test("STIG POA&M items: one per rule across hosts, refreshed not duplicated after a category override or a new rule version", () => {
  const isso = user(), outsider = user();
  const sys = system("TEST stig poam system");
  role(isso, sys, "ISSO");
  const checklist = (host: string, sha: string) => Number(run("INSERT INTO stig_checklists(system_id, host_name, stig_id, stig_title, format, filename, sha256) VALUES (?,?,?,?,?,?,?)",
    sys, host, "TEST_STIG", "TEST Server STIG", "ckl", `${host}.ckl`, sha).lastInsertRowid);
  const finding = (cl: number, vuln: string, ver: string, severity: string, override = "") => run(
    "INSERT INTO stig_findings(checklist_id, vuln_id, rule_ver, rule_title, severity, severity_override, status, controls) VALUES (?,?,?,?,?,?, 'Open', '[\"ac-2\"]')", cl, vuln, ver, `TEST rule ${vuln}`, severity, override);
  const a = checklist("host-a", "a1"), b = checklist("host-b", "b1");
  finding(a, "V-1001", "TEST-01-000010", "medium"); finding(b, "V-1001", "TEST-01-000010", "medium");
  finding(a, "V-1002", "TEST-01-000020", "low");
  assert.throws(() => stigPoamsFor(outsider, sys, "low"), /create POA&M items/);
  assert.deepEqual(stigPoamsFor(isso, sys, "medium"), { made: 1, updated: 0 });
  assert.deepEqual(stigPoamsFor(isso, sys, "low"), { made: 1, updated: 1 });
  const items = () => all<{ weakness: string; description: string; severity: string }>("SELECT weakness, description, severity FROM poam_items WHERE system_id = ? ORDER BY id", sys);
  assert.equal(items().length, 2);
  assert.match(items()[0].weakness, /^CAT II V-1001 TEST-01-000010: /);
  assert.match(items()[0].description, /Affected hosts \(2\): host-a, host-b/);
  // The category is overridden (CAT II to CAT I) and a new STIG release renames the rule version: still the same item.
  run("UPDATE stig_findings SET severity_override = 'high', rule_ver = 'TEST-02-000010' WHERE vuln_id = 'V-1001'");
  assert.deepEqual(stigPoamsFor(isso, sys, "low"), { made: 0, updated: 2 });
  assert.equal(items().length, 2);
  // Once the item is closed, a finding still open makes a new one.
  run("UPDATE poam_items SET status = 'Completed' WHERE system_id = ? AND weakness LIKE '%V-1001%'", sys);
  assert.deepEqual(stigPoamsFor(isso, sys, "low"), { made: 1, updated: 1 });
  assert.match(items()[2].weakness, /^CAT I V-1001 TEST-02-000010: /);
});
