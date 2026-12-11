import { test } from "node:test";
import assert from "node:assert/strict";
import { disposalChecklist, type DisposalFacts } from "../src/lib/disposal-core.ts";

const clean: DisposalFacts = { activeConnections: [], sanitizationRecords: 4, openPoam: 0, openDirectives: 0, disnApproval: "", cssp: "", inheritors: [] };
const by = (f: DisposalFacts) => Object.fromEntries(disposalChecklist(f).map((x) => [x.id, `${x.done ? "done" : "to do"} | ${x.detail}`]));

test("a system ready to decommission", () => {
  assert.ok(disposalChecklist(clean).every((x) => x.done));
  assert.deepEqual(disposalChecklist(clean).map((x) => x.id), ["connections", "inheritors", "media", "poam", "directives"]);
});

test("what still needs doing before decommissioning (M-7)", () => {
  const x = by({ activeConnections: ["HR feed", "Payroll", "DNS", "Backup"], sanitizationRecords: 0, openPoam: 1, openDirectives: 2, disnApproval: "ATC", cssp: "DISA Global", inheritors: ["DMA"], connectors: ["ACAS"] });
  assert.equal(x.connections, "to do | Still connected: HR feed, Payroll, DNS and 1 more.");
  assert.equal(x.inheritors, "to do | Still inheriting: DMA. Move them to another provider first.");
  assert.equal(x.media, "to do | Nothing is recorded in the media sanitization log.");
  assert.equal(x.poam, "to do | 1 item still open.");
  assert.equal(x.directives, "to do | 2 directives still open for this system.");
  assert.match(x.disn, /^to do \| The registration records an ATC; ask DISA to terminate the connection approval/);
  assert.match(x.cssp, /^to do \| Aligned to DISA Global/);
  assert.match(x.connectors, /^to do \| Still enabled: ACAS\. Turn them off and revoke/);
});
