import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { importProfile, saveLibControl, addMapping, reviewMapping } from "../../src/lib/profiles.ts";
import { importCrosswalk, deleteCrosswalk, crosswalks, pairsFor } from "../../src/lib/crosswalks.ts";
import { suggestionsFor } from "../../src/lib/map-suggest.ts";
import { createAssessment, saveResult, assessmentById } from "../../src/lib/profile-assess.ts";
import { relatedResults } from "../../src/lib/related-results.ts";
import { user, system, role } from "./fixtures.ts";

const meta = (family: string, edition: string) => ({ family, title: `TEST ${family}`, publisher: "TEST", edition, kind: "Control framework", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" });
const blank = { type: "Internal readiness", as_of: "", period_start: "", period_end: "", assessor: "", formal_ref: "", carry_from: null };

test("a customer crosswalk: imported all-or-nothing by administrators; carries accepted mappings and shows related results; removable", () => {
  const admin = user({ admin: true }), reviewer = user({ admin: true }), sca = user(), plain = user();
  const iso = importProfile(admin, meta("test-xw-iso", "2022"), { name: "a.csv", data: Buffer.from("ID,Title,Text\nA.5.15,TEST access,TEST\nA.5.1,TEST policy,TEST\n") });
  const soc = importProfile(admin, meta("test-xw-soc", "2017"), { name: "b.csv", data: Buffer.from("ID,Title,Text\nCC6.1,TEST logical access,TEST\nCC6.2,TEST provisioning,TEST\n") });
  const x = { title: "TEST ISO to SOC", from_profile_id: iso.id, to_profile_id: soc.id, source: "TEST our mapping", license_note: "" };
  const file = (s: string) => ({ name: "xw.csv", data: Buffer.from(s) });
  assert.throws(() => importCrosswalk(plain, x, file("A.5.15,CC6.1\n"), false), /Only an administrator/);
  assert.throws(() => importCrosswalk(admin, x, file("A.5.15,CC6.1\nA.9.9,CC6.2\n"), false), /Nothing was imported\. 1 problem/);
  assert.throws(() => importCrosswalk(admin, { ...x, source: " " }, file("A.5.15,CC6.1\n"), false), /Say where the crosswalk comes from/);
  assert.match(importCrosswalk(admin, x, file("ISO,SOC,Relationship\nA.5.15,CC6.1,Equal\nA.5.1,CC6.2,Subset of\n"), true), /Check only: 2 pair/);
  assert.equal(crosswalks().length, 0);
  assert.match(importCrosswalk(admin, x, file("ISO,SOC,Relationship\nA.5.15,CC6.1,Equal\nA.5.1,CC6.2,Subset of\n"), false), /Imported 2 pair/);
  assert.equal(pairsFor(soc.id)[0].pairs.find((p) => p.mine === "CC6.2")!.relation, "Superset of", "seen from the other side");
  // An accepted mapping to ISO A.5.15 suggests the same control for SOC CC6.1.
  saveLibControl(admin, null, { ref: "TEST-XW-U1", title: "TEST access", statement: "TEST", owner_id: null, status: "Active" });
  const cid = get<{ id: number }>("SELECT id FROM lib_controls WHERE ref = 'TEST-XW-U1'")!.id;
  addMapping(admin, { control_id: cid, profile_id: iso.id, req_ref: "A.5.15", relation: "Full", rationale: "TEST", limitations: "", confidence: "High" });
  reviewMapping(reviewer, get<{ id: number }>("SELECT id FROM lib_mappings WHERE control_id = ?", cid)!.id, "Accepted", "");
  const s = suggestionsFor(soc.id).filter((y) => y.control_id === cid);
  assert.deepEqual(s.map((y) => [y.req_ref, y.confidence]), [["CC6.1", "Medium"]]);
  // Related results on the same system.
  const sys = system("TEST xw sys"); role(sca, sys, "SCA");
  const ia = createAssessment(sca, { profile_id: iso.id, system_id: sys, name: "TEST ISO", ...blank });
  saveResult(sca, ia.id, "A.5.15", { result: "Satisfied", implementation: "Implemented", evidence: "Reviewed", evidence_ref: "", evidence_on: "", artifact_id: null, remediation: "None", justification: "", note: "" });
  const sa = createAssessment(sca, { profile_id: soc.id, system_id: sys, name: "TEST SOC", ...blank });
  const rel = relatedResults(sca, assessmentById(sca, sa.id)!);
  assert.ok(rel.get("CC6.1")?.some((y) => y.req_ref === "A.5.15" && y.result === "Satisfied" && /crosswalk "TEST ISO to SOC"/.test(y.via)));
  deleteCrosswalk(admin, crosswalks()[0].id);
  assert.equal(suggestionsFor(soc.id).some((y) => y.control_id === cid && y.req_ref === "CC6.1"), false);
});
