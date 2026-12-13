// MITRE ATT&CK coverage: the bundled data's shape and sources, and how a system's controls answer each technique.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  coverageOf, tally, tallyByTactic, techniquesByControl, searchTechniques, mappingId, attackUrl, parentOf, TECHNIQUE_ID, COVERAGE_ORDER,
  type AttackData,
} from "../src/lib/attack-core.ts";

const data = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "..", "data", "attack", "enterprise-attack.json"), "utf8")) as AttackData;

test("the bundled ATT&CK file: Enterprise 16.1, its sources and the notice MITRE's terms require", () => {
  assert.equal(data.format, "rmf-tracker-attack/1");
  assert.equal(data.version, "16.1");
  assert.equal(data.tactics.length, 14);
  assert.deepEqual([data.tactics[0].name, data.tactics.at(-1)!.name], ["Reconnaissance", "Impact"]);
  assert.ok(data.techniques.length > 600);
  assert.ok(data.techniques.every((t) => TECHNIQUE_ID.test(t.id) && t.name && t.summary && !/\(Citation:/.test(t.summary)));
  const shorts = new Set(data.tactics.map((t) => t.short));
  assert.ok(data.techniques.every((t) => t.tactics.every((x) => shorts.has(x))));
  assert.match(data.notice, /reproduced and distributed with the permission of The MITRE Corporation/);
  assert.deepEqual(data.sources.map((s) => /^[0-9a-f]{64}$/.test(s.sha256)), [true, true]);
  const notice = fs.readFileSync(path.resolve(import.meta.dirname, "..", "NOTICE"), "utf8");
  assert.match(notice, /data\/attack\/enterprise-attack\.json/);
  assert.match(notice, /hereby grants you a non-exclusive,\s+royalty-free license to use ATT&CK/);
});

test("every mapped technique is in the file and every mapped control is an SP 800-53 Rev. 5 base control", () => {
  const ids = new Set(data.techniques.map((t) => t.id));
  const catalog = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "..", "data", "oscal", "NIST_SP-800-53_rev5_catalog.json"), "utf8"));
  const controls = new Set<string>();
  const walk = (cs: { id: string; controls?: unknown[] }[] = []) => { for (const c of cs) { controls.add(c.id); walk(c.controls as typeof cs); } };
  for (const g of catalog.catalog.groups) walk(g.controls);
  for (const [t, cs] of Object.entries(data.mitigatedBy)) {
    assert.ok(ids.has(t), t);
    for (const c of cs) assert.ok(controls.has(c) && !c.includes("."), `${t} → ${c}`);
  }
  for (const t of data.unmappable) assert.ok(ids.has(t) && !data.mitigatedBy[t], t);
  assert.deepEqual(data.mitigatedBy.T1078.slice(0, 3), ["ac-2", "ac-3", "ac-5"]);
});

const MINI: AttackData = {
  format: "rmf-tracker-attack/1", domain: "enterprise", version: "16.1", notice: "", sources: [],
  tactics: [{ id: "TA0001", short: "initial-access", name: "Initial Access", order: 1, summary: "" }, { id: "TA0003", short: "persistence", name: "Persistence", order: 2, summary: "" }],
  techniques: [
    { id: "T1", name: "One", tactics: ["initial-access"], platforms: [], summary: "Phishing with links." },
    { id: "T2", name: "Two", tactics: ["initial-access", "persistence"], platforms: [], summary: "Valid accounts." },
    { id: "T3", name: "Three", tactics: ["persistence"], platforms: [], summary: "" },
    { id: "T4", name: "Four", tactics: ["persistence"], platforms: [], summary: "" },
    { id: "T5", name: "Five", tactics: ["persistence"], platforms: [], summary: "" },
  ],
  mitigatedBy: { T1: ["ac-2", "si-4"], T2: ["ac-2"], T3: ["sc-7"] },
  unmappable: ["T4"],
};

test("a technique is mitigated, planned or a gap from the system's controls", () => {
  const rows = coverageOf(MINI, [
    { id: "si-4", included: true, implemented: true },
    { id: "ac-2", included: true, implemented: false },
    { id: "sc-7", included: false, implemented: true },
  ]);
  assert.deepEqual(rows.map((r) => [r.technique.id, r.coverage]), [["T1", "mitigated"], ["T2", "planned"], ["T3", "gap"], ["T4", "unmappable"], ["T5", "unmapped"]]);
  assert.deepEqual(rows[0].controls, [{ id: "ac-2", state: "selected" }, { id: "si-4", state: "implemented" }]);
  assert.deepEqual(rows[2].controls, [{ id: "sc-7", state: "absent" }], "a tailored-out control does not count, implemented or not");
  assert.deepEqual(tally(rows), { gap: 1, planned: 1, mitigated: 1, unmappable: 1, unmapped: 1 });
  const t = tallyByTactic(MINI, rows);
  assert.deepEqual(t.map((x) => [x.tactic.short, x.total, x.counts.planned]), [["initial-access", 2, 1], ["persistence", 4, 1]], "T2 counts under both tactics");
  assert.deepEqual(coverageOf(MINI, []).map((r) => r.coverage), ["gap", "gap", "gap", "unmappable", "unmapped"]);
  assert.deepEqual(COVERAGE_ORDER, ["gap", "planned", "mitigated", "unmappable", "unmapped"]);
});

test("lookups: by control, search, ids and addresses", () => {
  assert.deepEqual(techniquesByControl(MINI).get("ac-2"), ["T1", "T2"]);
  assert.deepEqual(searchTechniques(MINI.techniques, "phishing").map((t) => t.id), ["T1"]);
  assert.deepEqual(searchTechniques(MINI.techniques, "valid ACCOUNTS").map((t) => t.id), ["T2"]);
  assert.equal(searchTechniques(MINI.techniques, "  ").length, 5);
  assert.equal(mappingId("r4_ac-2"), "ac-2");
  assert.equal(mappingId("ac-2"), "ac-2");
  assert.equal(attackUrl("T1566.001"), "https://attack.mitre.org/techniques/T1566/001/");
  assert.equal(attackUrl("TA0001"), "https://attack.mitre.org/tactics/TA0001/");
  assert.equal(parentOf("T1566.001"), "T1566");
  assert.equal(parentOf("T1566"), null);
});
