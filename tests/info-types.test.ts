// SP 800-60 Vol. 2 Rev. 1 information types bundled in data/sp800-60, and how they replace RAMP's earlier hand-entered list.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { infoTypePlan, infoTypeLabel, type InfoTypeData, type InfoTypeRow } from "../src/lib/info-types-core.ts";

const d = JSON.parse(fs.readFileSync("data/sp800-60/sp800-60v2r1-info-types.json", "utf8")) as InfoTypeData;
const by = new Map(d.types.map((t) => [t.code, t]));

test("SP 800-60 data: 165 types with levels, 3 without, source recorded, codes unique", () => {
  assert.equal(d.types.length, 165);
  assert.deepEqual(d.excluded.map((e) => e.code), ["C.3.5.9", "D.26.1", "D.26.2"]);
  assert.equal(new Set(d.types.map((t) => t.code)).size, 165);
  assert.equal(d.source.sha256, "0b4c5128b39a90f1bb1c1004f22bfe1fa34110222da740011f86c050983dc8de");
  for (const t of d.types) for (const v of [t.conf, t.integ, t.avail]) assert.ok(["Low", "Moderate", "High"].includes(v), `${t.code} ${v}`);
  // Spot checks against the publication's text, including footnoted levels and one with a missing parenthesis.
  const lv = (c: string) => { const t = by.get(c)!; return `${t.name}: ${t.conf}/${t.integ}/${t.avail}`; };
  assert.equal(lv("C.2.1.1"), "Corrective Action: Low/Low/Low");
  assert.equal(lv("C.2.8.4"), "Central Property Management: Low/Low/Low");
  assert.equal(lv("C.3.5.8"), "System and Network Monitoring: Moderate/Moderate/Low");
  assert.equal(lv("D.7.1"), "Energy Supply: Low/Moderate/Moderate");
  assert.equal(lv("D.16.3"), "Citizen Protection: Moderate/Moderate/Moderate");
  assert.equal(by.get("C.3.5.8")!.line, "Information and Technology Management");
  assert.ok(!d.types.some((t) => t.code.startsWith("D.1.")), "SP 800-60 defines no Defense and National Security types");
});

const row = (id: number, code: string, name: string, o: Partial<InfoTypeRow> = {}): InfoTypeRow =>
  ({ id, code, name, category: "x", conf: "Low", integ: "Low", avail: "Low", custom: 0, retired: 0, ...o });

test("sync plan: matching rows updated, mismatched built-in rows retired, custom and organization-defined rows kept", () => {
  const rows = [
    row(1, "C.3.5.7", "Information Management"),            // same code and name: levels corrected to Low/Moderate/Low
    row(2, "C.2.8.1", "Administrative Management"),         // C.2.8.1 is Central Fiscal Operations in SP 800-60
    row(3, "D.1.1", "Strategic National and Theater Defense"), // no such type
    row(4, "PII", "Personally Identifiable Information (organization-defined)"),
    row(5, "ORG.1", "Mission data", { custom: 1 }),
    row(6, "C.2.1.1", "Corrective  action", { category: "Controls and Oversight" }), // same name, spacing and case aside
  ];
  const p = infoTypePlan(d.types, rows);
  assert.deepEqual(p.retire.sort(), [2, 3]);
  assert.deepEqual(p.update.map((u) => [u.id, u.t.line, u.t.conf, u.t.integ, u.t.avail]).sort((a, b) => Number(a[0]) - Number(b[0])),
    [[1, "Information and Technology Management", "Low", "Moderate", "Low"]], "row 6 already matches, so it needs no update");
  assert.equal(p.insert.length, 165 - 2);
  assert.ok(p.insert.some((t) => t.code === "C.2.8.1" && t.name === "Central Fiscal Operations"));
  // Run again on the result: nothing left to do.
  const after = [...rows.map((r) => (p.retire.includes(r.id) ? { ...r, retired: 1 } : r)).map((r) => { const u = p.update.find((x) => x.id === r.id); return u ? { ...r, category: u.t.line, conf: u.t.conf, integ: u.t.integ, avail: u.t.avail } : r; }),
    ...p.insert.map((t, i) => row(100 + i, t.code, t.name, { category: t.line, conf: t.conf, integ: t.integ, avail: t.avail }))];
  assert.deepEqual(infoTypePlan(d.types, after), { update: [], insert: [], retire: [] });
  assert.equal(infoTypeLabel({ code: "C.3.5.8", name: "System and Network Monitoring", category: "Information and Technology Management", conf: "Moderate", integ: "Moderate", avail: "Low", custom: 0 }),
    "C.3.5.8 System and Network Monitoring (Information and Technology Management) — Moderate/Moderate/Low");
});

test("SP 800-60 special factors: extracted per objective, clean of page numbers, footnotes and headings", () => {
  const all = d.types.flatMap((t) => Object.entries(t.factors ?? {}).map(([k, v]) => ({ code: t.code, k, v: v as string })));
  assert.equal(d.types.filter((t) => t.factors).length, 144);
  assert.equal(all.length, 260, "263 paragraphs; three types give two for one objective, joined");
  assert.deepEqual(Object.keys(by.get("C.2.1.1")!.factors!), ["conf"]);
  assert.match(by.get("C.2.1.1")!.factors!.conf!, /^Where more sensitive information is involved, it will probably be personal information subject to the Privacy Act of 1974/);
  assert.match(by.get("C.2.1.1")!.factors!.conf!, /moderate confidentiality impact level\.$/);
  for (const x of all) {
    assert.doesNotMatch(x.v, /[a-z]\d{1,3}\b/, `${x.code} ${x.k}: footnote marker`);
    assert.doesNotMatch(x.v, / {2}|\f/, `${x.code} ${x.k}: layout spacing`);
    assert.doesNotMatch(x.v, /\b(Confidentiality|Integrity|Availability)$/, `${x.code} ${x.k}: trailing heading`);
    assert.ok(x.v.length > 40 && x.v.length < 3000, `${x.code} ${x.k}: length ${x.v.length}`);
  }
});
