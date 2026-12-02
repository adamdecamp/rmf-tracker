import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStixBundle, isNewer } from "../src/lib/stix-core.ts";

// A sanitized, hand-written bundle in STIX 2.1 form: no real indicators.
const bundle = {
  type: "bundle", id: "bundle--0f0e0d0c-0000-4000-8000-000000000001",
  objects: [
    { type: "marking-definition", spec_version: "2.1", id: "marking-definition--aaaa0000-0000-4000-8000-000000000001", definition_type: "tlp", definition: { tlp: "amber" } },
    { type: "vulnerability", spec_version: "2.1", id: "vulnerability--11111111-0000-4000-8000-000000000001", created: "2026-01-02T00:00:00.000Z", modified: "2026-01-03T00:00:00.000Z", name: "CVE-2026-0001",
      external_references: [{ source_name: "cve", external_id: "CVE-2026-0001" }], object_marking_refs: ["marking-definition--34098fce-860f-48ae-8e50-ebd3cc5e41da"] },
    { type: "indicator", spec_version: "2.1", id: "indicator--22222222-0000-4000-8000-000000000001", created: "2026-01-02T00:00:00.000Z", modified: "2026-01-02T00:00:00.000Z", name: "Test indicator",
      pattern: "[ipv4-addr:value = '192.0.2.1']", pattern_type: "stix", valid_from: "2026-01-02T00:00:00Z", indicator_types: ["malicious-activity"], confidence: 70, object_marking_refs: ["marking-definition--aaaa0000-0000-4000-8000-000000000001"] },
    { type: "attack-pattern", spec_version: "2.1", id: "attack-pattern--33333333-0000-4000-8000-000000000001", name: "Test technique", external_references: [{ source_name: "mitre-attack", external_id: "T1190" }] },
    { type: "relationship", spec_version: "2.1", id: "relationship--44444444-0000-4000-8000-000000000001", relationship_type: "indicates", source_ref: "indicator--22222222-0000-4000-8000-000000000001", target_ref: "vulnerability--11111111-0000-4000-8000-000000000001" },
    { type: "identity", spec_version: "2.1", id: "identity--55555555-0000-4000-8000-000000000001", name: "Test org" },
    { type: "malware", spec_version: "2.0", id: "malware--66666666-0000-4000-8000-000000000001", name: "Old spec" },
  ],
};

test("a STIX 2.1 bundle: CVEs, ATT&CK IDs, TLP markings; patterns kept as text; other types counted", () => {
  const r = parseStixBundle(bundle);
  assert.equal(r.bundleId, "bundle--0f0e0d0c-0000-4000-8000-000000000001");
  assert.deepEqual(r.objects.map((o) => o.type), ["vulnerability", "indicator", "attack-pattern"]);
  const [v, i, a] = r.objects;
  assert.deepEqual(v.cves, ["CVE-2026-0001"]); assert.equal(v.marking, "TLP:GREEN");
  assert.equal(i.pattern, "[ipv4-addr:value = '192.0.2.1']", "stored verbatim, never evaluated"); assert.equal(i.marking, "TLP:AMBER"); assert.equal(i.confidence, 70); assert.deepEqual(i.labels, ["malicious-activity"]);
  assert.deepEqual(a.attack_ids, ["T1190"]);
  assert.deepEqual(r.skipped, { relationship: 1, identity: 1, "marking-definition": 1 });
  assert.ok(r.errors.some((e) => /spec_version 2.0 is not 2.1/.test(e)));
});

test("not a bundle, or nothing readable", () => {
  assert.match(parseStixBundle({ type: "indicator" }).errors[0], /Not a STIX bundle/);
  assert.match(parseStixBundle({ type: "bundle", objects: [{ type: "identity", id: "identity--x" }] }).errors[0], /no objects this app reads/);
});

test("versions: only a newer modified time replaces a stored object", () => {
  assert.equal(isNewer("2026-02-01T00:00:00Z", "2026-01-01T00:00:00Z"), true);
  assert.equal(isNewer("2026-01-01T00:00:00Z", "2026-01-01T00:00:00Z"), false);
  assert.equal(isNewer(null, "2026-01-01T00:00:00Z"), false);
  assert.equal(isNewer("2026-01-01T00:00:00Z", null), true);
});
