// The bundled D3FEND, ATLAS, CAPEC and CWE catalogs: their shape, sources, notices, and the links between them and ATT&CK.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  search, byId, childrenOf, attackCounteredBy, capecIndex, atlasIndex, catalogOf, d3fendUrl, atlasUrl, capecUrl, cweUrl,
  engageByActivity, D3FEND_ID, ATLAS_ID, CAPEC_ID, CWE_ID, ENGAGE_ID, D3FEND_TACTICS, type Atlas, type Capec, type Cwe, type D3fend, type Engage,
} from "../src/lib/threat-catalogs-core.ts";
import type { AttackData } from "../src/lib/attack-core.ts";

const root = path.resolve(import.meta.dirname, "..");
const read = <T,>(f: string) => JSON.parse(fs.readFileSync(path.join(root, "data", f), "utf8")) as T;
const d3 = read<D3fend>("threats/d3fend.json"), atlas = read<Atlas>("threats/atlas.json");
const capec = read<Capec>("threats/capec.json"), cwe = read<Cwe>("threats/cwe.json");
const engage = read<Engage>("threats/engage.json");
const attack = read<AttackData>("attack/enterprise-attack.json");
const notice = fs.readFileSync(path.join(root, "NOTICE"), "utf8");

test("each file names its version and sources, and NOTICE carries the license each requires", () => {
  assert.deepEqual([d3.format, d3.version, atlas.format, atlas.version, capec.format, capec.version, cwe.format, cwe.version],
    ["rmf-tracker-d3fend/1", "1.6.0", "rmf-tracker-atlas/1", "2026.11", "rmf-tracker-capec/1", "3.9", "rmf-tracker-cwe/1", "5.0"]);
  for (const c of [d3, atlas, capec, cwe]) assert.ok(c.sources.length && c.sources.every((s) => /^[0-9a-f]{64}$/.test(s.sha256)), c.format);
  for (const c of [d3, capec, cwe]) assert.match(c.notice, /reproduced and distributed with the permission of The MITRE Corporation/);
  assert.match(atlas.notice, /Apache License, Version 2\.0/);
  for (const f of ["d3fend", "atlas", "capec", "cwe"]) assert.match(notice, new RegExp(`data/threats/${f}\\.json`));
  assert.match(notice, /royalty-free license to use D3FEND for research/);
  assert.match(notice, /royalty-free license to use Common Attack Pattern Enumeration and Classification/);
  assert.match(notice, /royalty-free license to use CWE for research/);
  const pkg = fs.readFileSync(path.join(root, "scripts", "package.mjs"), "utf8");
  assert.match(pkg, /"data", "threats"/);
});

test("D3FEND: ids, the seven tactics, parents inside the file, and countermeasures for ATT&CK Enterprise techniques", () => {
  assert.deepEqual(d3.tactics, Object.keys(D3FEND_TACTICS));
  const ids = byId(d3.techniques);
  assert.ok(d3.techniques.length > 250);
  assert.ok(d3.techniques.every((t) => D3FEND_ID.test(t.id) && t.name && d3.tactics.includes(t.tactic) && (!t.parent || ids.get(t.parent)?.tactic === t.tactic)));
  assert.equal(ids.get("D3-MFA")?.name, "Multi-factor Authentication");
  const ent = new Set(attack.techniques.map((t) => t.id));
  const keys = Object.keys(d3.countersAttack);
  assert.ok(keys.length > 300 && keys.every((k) => /^T1\d{3}(\.\d{3})?$/.test(k)));
  assert.ok(keys.filter((k) => ent.has(k)).length / keys.length > 0.95);
  for (const ds of Object.values(d3.countersAttack)) assert.ok(ds.length && ds.every((x) => ids.has(x)));
  const inverse = attackCounteredBy(d3);
  for (const [t, ds] of Object.entries(d3.countersAttack)) for (const x of ds) assert.ok(inverse.get(x)!.includes(t));
  assert.ok(d3.countersAttack.T1078?.includes("D3-MFA"), "valid accounts are countered by MFA");
});

test("ATLAS: tactics in matrix order, techniques with tactics and ATT&CK counterparts, mitigations naming real techniques", () => {
  assert.equal(atlas.tactics[0].name, "Reconnaissance");
  assert.equal(atlas.tactics.at(-1)!.name, "Impact");
  const tac = new Set(atlas.tactics.map((t) => t.id)), ids = byId(atlas.techniques);
  assert.ok(atlas.techniques.every((t) => ATLAS_ID.test(t.id) && t.name && t.summary && (!t.parent || ids.has(t.parent)) && t.tactics.every((x) => tac.has(x))));
  assert.ok(atlas.techniques.filter((t) => !t.parent).every((t) => t.tactics.length));
  assert.ok(atlas.mitigations.every((m) => ATLAS_ID.test(m.id) && m.mitigates.every((x) => ids.has(x))));
  assert.match(ids.get("AML.T0051")!.name, /Prompt Injection/);
  const { byAttack, mitigationsOf } = atlasIndex(atlas);
  assert.ok(byAttack.size > 20);
  assert.ok((mitigationsOf.get("AML.T0051") ?? []).length > 0);
  assert.ok(atlas.techniques.every((t) => !/\]\(|\(Citation:/.test(t.summary)));
});

test("CAPEC and CWE: ids, parents, and the links between them and to ATT&CK", () => {
  assert.ok(capec.patterns.length > 500 && cwe.weaknesses.length > 900);
  assert.ok(capec.patterns.every((p) => CAPEC_ID.test(p.id) && p.name && p.attack.every((t) => /^T\d{4}(\.\d{3})?$/.test(t)) && p.cwe.every((w) => CWE_ID.test(w))));
  assert.ok(cwe.weaknesses.every((w) => CWE_ID.test(w.id) && w.name && w.summary));
  const weak = byId(cwe.weaknesses), pats = byId(capec.patterns);
  const cited = capec.patterns.flatMap((p) => p.cwe);
  assert.ok(cited.filter((w) => weak.has(w)).length / cited.length > 0.99, "nearly every CWE CAPEC cites is a current weakness");
  assert.ok(capec.patterns.flatMap((p) => p.parents).every((x) => pats.has(x) || /^CAPEC-\d+$/.test(x)));
  assert.equal(pats.get("CAPEC-66")?.name, "SQL Injection");
  assert.ok(pats.get("CAPEC-66")!.cwe.includes("CWE-89"));
  const { byCwe, byAttack } = capecIndex(capec);
  assert.ok(byCwe.get("CWE-89")!.some((p) => p.id === "CAPEC-66"));
  assert.ok(byAttack.size > 100);
  assert.equal(weak.get("CWE-79")?.abstraction, "Base");
  assert.ok((childrenOf(cwe.weaknesses).get("CWE-74") ?? []).some((w) => w.id === "CWE-79" || w.id === "CWE-77" || w.id === "CWE-94"));
});

test("search, catalogOf and the entry addresses", () => {
  const hits = search(capec.patterns, "capec-66");
  assert.equal(hits[0].id, "CAPEC-66");
  assert.ok(search(cwe.weaknesses, "web page generation").some((w) => w.id === "CWE-79"));
  assert.equal(search(cwe.weaknesses, "").length, cwe.weaknesses.length);
  assert.deepEqual(["T1078", "T1078.004", "D3-MFA", "AML.T0051", "AML.M0000", "CAPEC-66", "CWE-79", "nope"].map(catalogOf),
    ["attack", "attack", "d3fend", "atlas", "atlas", "capec", "cwe", null]);
  assert.equal(d3fendUrl("D3-MFA"), "https://d3fend.mitre.org/technique/D3-MFA/");
  assert.equal(atlasUrl("AML.M0000"), "https://atlas.mitre.org/mitigations/AML.M0000");
  assert.equal(atlasUrl("AML.T0051"), "https://atlas.mitre.org/techniques/AML.T0051");
  assert.equal(capecUrl("CAPEC-66"), "https://capec.mitre.org/data/definitions/66.html");
  assert.equal(cweUrl("CWE-79"), "https://cwe.mitre.org/data/definitions/79.html");
});

test("Engage: goals, approaches and activities link up, and its ATT&CK pairs name real activities and vulnerabilities", () => {
  assert.equal(engage.format, "rmf-tracker-engage/1");
  assert.match(engage.notice, /Apache License, Version 2\.0/);
  assert.match(notice, /data\/threats\/engage\.json/);
  assert.match(notice, /FIRST\.ORG, Inc\., Red Hat, and contributors/);
  assert.deepEqual(engage.goals.map((g) => g.name), ["Expose", "Affect", "Elicit", "Prepare", "Understand"]);
  const appr = byId(engage.approaches), acts = byId(engage.activities);
  for (const g of engage.goals) for (const a of g.approaches) assert.ok(appr.has(a), `${g.id} → ${a}`);
  for (const a of engage.approaches) assert.ok(a.activities.length && a.activities.every((x) => acts.has(x)), a.id);
  assert.ok(engage.activities.every((a) => ENGAGE_ID.test(a.id) && a.summary && !/<br/i.test(a.detail)));
  const ent = new Set(attack.techniques.map((t) => t.id));
  let known = 0, all = 0;
  for (const [t, pairs] of Object.entries(engage.byAttack)) {
    all++; if (ent.has(t)) known++;
    for (const p of pairs) assert.ok(acts.has(p.activity) && engage.vulnerabilities[p.vulnerability], `${t} ${p.activity} ${p.vulnerability}`);
  }
  assert.ok(known / all > 0.9);
  const lures = engageByActivity(engage).get("EAC0005")!;
  assert.ok(lures.some((r) => r.attack === "T1078" && r.vulnerabilities.length));
});
