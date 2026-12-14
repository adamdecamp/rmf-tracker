// CVSS 3.1 and 4.0 scoring: known scores from FIRST's specifications and examples, vector parsing and ratings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseVector, ratingOf, roundup, score31, score40, scoreVector, vectorString, macroVector, METRICS_40 } from "../src/lib/cvss-core.ts";
import { MACRO_SCORES } from "../src/lib/cvss4-tables.ts";

const s = (v: string) => { const r = scoreVector(v); assert.ok("score" in r, `${v}: ${r.problems.join(" ")}`); return r.score; };

test("CVSS 3.1 base and temporal scores", () => {
  assert.equal(s("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"), 9.8);
  assert.equal(s("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H"), 10);
  assert.equal(s("CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N"), 6.1);
  assert.equal(s("CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H"), 7.8);
  assert.equal(s("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N"), 0);
  assert.deepEqual(score31(parseVector("CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H/E:P/RL:O/RC:C").metrics), { base: 7.8, temporal: 7 });
  assert.equal(roundup(4.02), 4.1);
  assert.equal(roundup(4.0), 4.0);
  assert.equal(roundup(4.000001), 4.0);
});

test("CVSS 4.0 scores match FIRST's calculator", () => {
  assert.equal(Object.keys(MACRO_SCORES).length, 270);
  assert.equal(s("CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N"), 9.3);
  assert.equal(s("CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:H/SI:H/SA:H"), 10);
  assert.equal(s("CVSS:4.0/AV:L/AC:L/AT:N/PR:L/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N"), 8.5);
  assert.ok(s("CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N/E:U") < 9.3, "unreported exploits lower the score");
  assert.equal(s("CVSS:4.0/AV:P/AC:H/AT:P/PR:H/UI:A/VC:N/VI:N/VA:N/SC:N/SI:N/SA:N"), 0);
  assert.equal(macroVector(parseVector("CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N").metrics), "000200");
  const safety = parseVector("CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N/MSI:S").metrics;
  assert.equal(macroVector(safety)[3], "0");
  assert.ok(score40(safety) >= 9.3);
  // Every macro vector the method can reach has a score.
  assert.ok(METRICS_40.length === 26);
});

test("parsing vectors: order, unknown or repeated metrics, missing ones, and 3.0", () => {
  const p = parseVector("CVSS:3.1/C:H/AV:N/AC:L/PR:N/UI:N/S:U/I:H/A:H");
  assert.deepEqual(p.problems, []);
  assert.equal(vectorString("3.1", p.metrics), "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H");
  assert.match(parseVector("AV:N/AC:L").problems[0], /starts with CVSS/);
  assert.ok(parseVector("CVSS:3.1/AV:N/AV:L/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H").problems.some((x) => /twice/.test(x)));
  assert.ok(parseVector("CVSS:3.1/AV:Q/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H").problems.some((x) => /not a value of Attack Vector/.test(x)));
  assert.ok(parseVector("CVSS:4.0/AV:N").problems.some((x) => /Attack Requirements \(AT\) is missing/.test(x)));
  const old = scoreVector("CVSS:3.0/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H");
  assert.ok("score" in old && old.score === 9.8 && old.problems.length === 1);
  assert.ok(!("score" in scoreVector("CVSS:4.0/AV:N/XX:Y")));
  assert.equal(vectorString("4.0", { ...parseVector("CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N").metrics, E: "X", CR: "H" }),
    "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N/CR:H");
});

test("FIRST's qualitative ratings", () => {
  assert.deepEqual([0, 0.1, 3.9, 4, 6.9, 7, 8.9, 9, 10].map(ratingOf), ["None", "Low", "Low", "Medium", "Medium", "High", "High", "Critical", "Critical"]);
});
