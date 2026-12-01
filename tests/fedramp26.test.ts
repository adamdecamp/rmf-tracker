// FedRAMP Consolidated Rules for 2026, bundled unchanged from FedRAMP/rules release 2026.11.02.01: integrity, schema validity,
// and how RAMP reads applicability, class variants, KSIs and control guidance.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { frProfile, frRules, frKsis, frCtl, ctlToId, ksiCoverage, type FrData } from "../src/lib/fedramp26-core.ts";

const require = createRequire(import.meta.url);
const src = JSON.parse(fs.readFileSync("data/fedramp/fedramp-consolidated-rules-source.json", "utf8"));
const raw = fs.readFileSync(src.files.rules.path);
const d = JSON.parse(raw.toString("utf8")) as FrData;
const sha = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");

test("bundled rules and schema match the recorded hashes and sizes, and the rules validate against the schema", () => {
  assert.equal(sha(raw), src.files.rules.sha256);
  assert.equal(raw.length, src.files.rules.bytes);
  const schemaRaw = fs.readFileSync(src.files.schema.path);
  assert.equal(sha(schemaRaw), src.files.schema.sha256);
  assert.equal(d.info.version, src.release);
  const Ajv2020 = require("ajv/dist/2020").default;
  const addFormats = require("ajv-formats").default ?? require("ajv-formats");
  const ajv = new Ajv2020({ strict: false, allErrors: true }); addFormats(ajv);
  const v = ajv.compile(JSON.parse(schemaRaw.toString("utf8")));
  assert.ok(v(d), JSON.stringify(v.errors?.slice(0, 3)));
});

test("profile: only the dataset's vocabulary, all three parts", () => {
  assert.deepEqual(frProfile("20x", "Program", "C"), { type: "20x", path: "Program", cls: "C" });
  assert.equal(frProfile("Rev5", "Agency", ""), null);
  assert.equal(frProfile("rev5", "Agency", "C"), null, "the certification type value is Rev5, not the bucket name rev5");
});

test("rules: subsets apply by type, path and class; the type's own bucket is added to the shared one", () => {
  const rev5C = frRules(d, { type: "Rev5", path: "Program", cls: "C" });
  const x20C = frRules(d, { type: "20x", path: "Program", cls: "C" });
  const det = rev5C.find((r) => r.id === "VDR-CSO-DET")!;
  assert.equal(det.force, "MUST");
  assert.equal(det.path, "FRR.VDR.data.all.CSO.VDR-CSO-DET");
  assert.ok(det.affects.includes("Providers"));
  assert.equal(det.effective?.obtain, "2026-12-07");
  assert.ok(x20C.some((r) => r.id === "SDR-CSX-KSI" && r.bucket === "20x"), "20x-only rule");
  assert.ok(!rev5C.some((r) => r.id === "SDR-CSX-KSI"), "not for Rev5");
  assert.ok(rev5C.every((r) => r.bucket === "all" || r.bucket === "rev5"));
  // Class A has its own, much smaller set of subsets.
  assert.ok(frRules(d, { type: "Rev5", path: "Program", cls: "A" }).length < rev5C.length);
  // Per-type effective dates: CCM is obtained earlier on 20x than on Rev5.
  assert.equal(x20C.find((r) => r.process === "CCM")!.effective!.obtain, "2026-07-04");
  assert.equal(rev5C.find((r) => r.process === "CCM")!.effective!.obtain, "2027-01-01");
});

test("rules that vary by class use that class's variant, never another's", () => {
  const force = (cls: "A" | "B" | "C" | "D") => frRules(d, { type: "Rev5", path: "Program", cls }).find((r) => r.id === "CCM-QTR-MTG")?.force;
  assert.equal(force("B"), "SHOULD");
  assert.equal(force("C"), "MUST");
  const raw = (d.FRR as any).CCM.data;
  const where = Object.entries(raw).flatMap(([b, subs]: [string, any]) => Object.entries(subs).filter(([, rs]: [string, any]) => "CCM-QTR-MTG" in rs).map(([s]) => [b, s]))[0];
  const variants = Object.keys(raw[where[0]][where[1]]["CCM-QTR-MTG"].varies_by_class);
  for (const c of ["A", "B", "C", "D"] as const) {
    const r = frRules(d, { type: "Rev5", path: "Program", cls: c }).find((x) => x.id === "CCM-QTR-MTG");
    if (!variants.includes(c.toLowerCase())) assert.equal(r, undefined, `no variant for ${c}, so none shown`);
    else if (r) assert.match(r.statement, new RegExp(`Class ${c}`));
  }
});

test("KSIs: 46 indicators; class-varying ones give that class's statement or null", () => {
  const all = frKsis(d, "C");
  assert.equal(all.length, 46);
  assert.match(all.find((k) => k.id === "KSI-CNA-EIS")!.statement!, /^Automated services/);
  assert.match(frKsis(d, "B").find((k) => k.id === "KSI-CNA-EIS")!.statement!, /^\*\*Optional:\*\*/);
  assert.equal(frKsis(d, "D").find((k) => k.id === "KSI-CNA-EIS")!.statement, null, "the release gives no Class D statement");
  assert.equal(frKsis(d, null).find((k) => k.id === "KSI-CNA-EIS")!.statement, null);
  assert.ok(frKsis(d, null).find((k) => k.id === "KSI-CED-RAT")!.statement, "non-varying indicators have one statement");
  const cov = ksiCoverage(all.filter((k) => k.id === "KSI-CED-RAT"), new Set(["at-2", "at-3"]))[0];
  assert.deepEqual(cov.onSystem, ["at-2", "at-3"]);
  assert.equal(cov.missing.length, cov.controls.length - 2);
});

test("control guidance and parameters: CTL keys map to RAMP's IDs; class variants kept as published", () => {
  assert.equal(ctlToId("AC-06-01"), "ac-6.1");
  assert.equal(ctlToId("IA-05"), "ia-5");
  assert.equal(ctlToId("SI-04-04"), "si-4.4");
  for (const fam of Object.values(d.CTL!)) for (const k of Object.keys(fam)) assert.ok(ctlToId(k), k);
  const ac61 = frCtl(d, "ac-6.1")!;
  assert.deepEqual(ac61.parameters.map((p) => p.parameterId), ["ac-06.01_odp.02", "ac-06.01_odp.05"]);
  const ia5 = frCtl(d, "ia-5")!;
  assert.deepEqual(ia5.byClass.map((v) => v.cls).sort(), Object.keys((d.CTL as any).IA["IA-05"].varies_by_class).map((c) => c.toUpperCase()).sort());
  assert.match(ia5.byClass.find((v) => v.cls === "C")!.guidance[0], /level 2/);
  assert.equal(frCtl(d, "pe-3"), null);
});
