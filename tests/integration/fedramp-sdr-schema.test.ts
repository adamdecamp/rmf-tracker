// RAMP's FedRAMP Security Decision Record export validated against FedRAMP's draft SDR schema (FedRAMP/schemas,
// 2026-06-24; tests/fixtures/fedramp-schemas-2026-06-24, checked against their recorded hashes) with Ajv (JSON Schema 2020-12).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { run } from "../../src/lib/db.ts";
import { user, system, role } from "./fixtures.ts";

const require = createRequire(import.meta.url);
const dir = path.join(import.meta.dirname, "..", "fixtures", "fedramp-schemas-2026-06-24");
const read = (f: string) => fs.readFileSync(path.join(dir, f));
const HASH: Record<string, string> = {
  "fedramp-security-decision-record-schema-2026-06-24.json": "94580404e8d4276ee3ced2a3c39cce5cc6565df6ae38a91f60f26cb96d833188",
  "fedramp-common-definitions-schema-2026-06-24.json": "b12a8d8bc2b7443c24114f4639ed49c9d3348c50b96519539a39cf3f76062c54",
};

function validator() {
  for (const [f, h] of Object.entries(HASH)) assert.equal(crypto.createHash("sha256").update(read(f)).digest("hex"), h, f);
  const Ajv2020 = require("ajv/dist/2020").default, addFormats = require("ajv-formats").default ?? require("ajv-formats");
  const ajv = new Ajv2020({ strict: false, allErrors: true }); addFormats(ajv);
  ajv.addSchema(JSON.parse(read("fedramp-common-definitions-schema-2026-06-24.json").toString("utf8")));
  return ajv.compile(JSON.parse(read("fedramp-security-decision-record-schema-2026-06-24.json").toString("utf8")));
}
const why = (v: { errors?: unknown[] | null }) => JSON.stringify((v.errors ?? []).slice(0, 5));

test("Security Decision Record export validates against FedRAMP's SDR schema, Rev5 and 20x; without the overview URI it doesn't", async () => {
  const { sdrFor, saveFrResponse } = await import("../../src/lib/fedramp26.ts");
  const { saveRegistration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const v = validator();
  const sid = system("TEST sdr schema"), u = user(); role(u, sid, "ISSO");
  for (const c of ["ac-2", "pe-3", "cp-9"]) run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", c, c.slice(0, 2), c.toUpperCase(), c);
  run("INSERT INTO system_controls(system_id, control_id, impl_status, impl_statement, param_values) VALUES (?, 'ac-2', 'Implemented', 'Reviewed monthly.', '{\"ac-02_odp.01\":\"monthly\"}')", sid);
  run("INSERT INTO system_controls(system_id, control_id, impl_status) VALUES (?, 'pe-3', 'Not Applicable'), (?, 'cp-9', 'Planned')", sid, sid);
  run("INSERT INTO ppsm_entries(system_id, port_low, port_high, protocol, service, purpose) VALUES (?, 443, 443, 'TCP', 'HTTPS', 'Web'), (?, 8000, 8010, 'UDP', '', '')", sid, sid);
  const answer = () => {
    saveFrResponse(u, sid, { kind: "FRR", item_id: "VDR-CSO-DET", stance: "Followed", explanation: "Weekly scans.", cycle: "", verified_by: "ISSM", verified_on: "2026-12-01" });
    saveFrResponse(u, sid, { kind: "KSI", item_id: "KSI-CED-RAT", stance: "Not demonstrated", explanation: "No review yet; risk: stale training.", cycle: "", verified_by: "", verified_on: null });
  };
  for (const type of ["Rev5", "20x"]) {
    saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: type, fr_path: "Program", fr_class: "C", fr_cpo_uri: "https://example.com/cpo.json" });
    answer();
    const r = sdrFor(sid, "Test User")!;
    assert.ok(v(r.sdr), `${type}: ${why(v)}`);
    assert.equal(r.sdr.fedRampRequirements.length, 1);
    assert.equal("keySecurityIndicators" in r.sdr, type === "20x");
    assert.equal("securityControls" in r.sdr, type === "Rev5");
  }
  saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "Rev5", fr_path: "Program", fr_class: "C" });
  const r = sdrFor(sid, "Test User")!;
  assert.equal(r.gaps.uri, false);
  assert.equal(v(r.sdr), false, "the schema requires the Certification Package Overview URI");
});
