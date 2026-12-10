// A STIG checklist that carries no STIG ID (some hand-made or older .ckl files) is stored under its title. Importing a
// newer one must supersede it, and importing the same file again must be seen as a duplicate.
import { test } from "node:test";
import assert from "node:assert/strict";
import { user, system, count } from "./fixtures.ts";
import type { Checklist } from "../../src/lib/stig-core.ts";

const cl = (status: string): Checklist => ({
  format: "ckl",
  host: { name: "web01", ip: "10.0.0.5", fqdn: "", mac: "", role: "Member Server", webOrDb: false, webDbSite: "", webDbInstance: "" },
  stigs: [{ stigId: "", title: "Local Web Server Checklist", version: "1", release: "", findings: [
    { vulnId: "V-1", ruleId: "SV-1r1_rule", ruleVer: "W-1", groupTitle: "", ruleTitle: "Use TLS", severity: "medium", status, findingDetails: "", comments: "", severityOverride: "", severityJustification: "", ccis: [], fixText: "" },
  ] }],
} as unknown as Checklist);

test("a checklist with no STIG ID is superseded by a newer one and deduplicated", async () => {
  const { importChecklist, checklists } = await import("../../src/lib/stig.ts");
  const u = user(), sid = system("STIG system");
  const first = importChecklist(sid, "rev5", "web01-a.ckl", Buffer.from("file A"), cl("Open"), u.id, false);
  assert.equal(first[0].duplicate, false);
  assert.equal(importChecklist(sid, "rev5", "web01-a.ckl", Buffer.from("file A"), cl("Open"), u.id, false)[0].duplicate, true, "the same file again");
  importChecklist(sid, "rev5", "web01-b.ckl", Buffer.from("file B"), cl("NotAFinding"), u.id, false);
  const current = checklists(sid);
  assert.equal(current.length, 1, "only the newer checklist is current");
  assert.deepEqual([current[0].filename, current[0].stig_id, current[0].open_cat2], ["web01-b.ckl", "Local Web Server Checklist", 0]);
  assert.equal(count("SELECT 1 FROM stig_checklists WHERE system_id = ?", sid), 2);
});
