import { test } from "node:test";
import assert from "node:assert/strict";
import { escalateBlocker, earliest, incidentDraft, type AlertForIncident } from "../src/lib/integ-incident-core.ts";

const a = (o: Partial<AlertForIncident>): AlertForIncident => ({
  id: 1, type: "alert", title: "Suspicious PowerShell command line (synthetic)", severity: "high", status: "Open", asset: "web01.example.test", asset_ip: "10.0.0.5", identity: null,
  sources: ["defender_endpoint"], first_seen: "2026-11-27T10:05:00Z", last_seen: null, description: "", marking: "CUI", ...o,
});

test("only alerts and tool incidents on a system can be escalated", () => {
  assert.equal(escalateBlocker(a({}), 1), null);
  assert.equal(escalateBlocker(a({ type: "incident" }), 1), null);
  assert.match(escalateBlocker(a({ type: "vulnerability" }), 1)!, /POA&M/);
  assert.match(escalateBlocker(a({}), null)!, /not assigned to a system/);
  assert.match(escalateBlocker(a({ status: "False positive" }), 1)!, /false positive/);
});

test("detection time is the earliest alert, whatever the timestamp form", () => {
  assert.equal(earliest([a({ first_seen: "2026-11-27T10:05:00Z" }), a({ first_seen: "2026-11-27 09:30:00" }), a({ first_seen: "2026-11-27T11:00:00.000+01:00" })]), "2026-11-27T09:30:00.000Z");
  assert.equal(earliest([]), null);
});

test("the draft lists each alert as evidence and collects hosts and accounts once", () => {
  const d = incidentDraft([
    a({ id: 7 }),
    a({ id: 9, title: "SYNTHETIC Exploit attempt against web server", sources: ["suricata"], first_seen: "2026-11-27T10:00:01Z", description: "Attempted exploit 203.0.113.9 → 10.0.0.5:443" }),
    a({ id: 12, asset: "db01.example.test", asset_ip: "10.0.0.6", identity: "EXAMPLE\\svc_backup" }),
  ]);
  assert.equal(d.title, "Suspicious PowerShell command line (synthetic) and 2 related alerts");
  assert.equal(d.affected, "Host: web01.example.test (10.0.0.5)\nHost: db01.example.test (10.0.0.6)\nAccount: EXAMPLE\\svc_backup");
  for (const s of ["Escalated from 3 security tool alerts:", "Integration finding #9 (suricata)", "Attempted exploit 203.0.113.9", "Handling: CUI"]) assert.ok(d.description.includes(s), s);
  assert.equal(d.detected_at, "2026-11-27T10:00:01.000Z");
  assert.equal(incidentDraft([a({})]).title, "Suspicious PowerShell command line (synthetic)");
});
