// FedRAMP Marketplace data.json: parsing and the provider check. The fixture is hand-written in data.json's shape, not
// Marketplace data.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseMarketplace, mktLevel, mktCheck } from "../src/lib/fedramp-mkt-core.ts";

const sample = fs.readFileSync("tests/fixtures/fedramp/marketplace-sample.json", "utf8");

test("parse: products by ID, dates trimmed, products without an ID skipped, other files refused", () => {
  const d = parseMarketplace(sample);
  assert.equal(d.lastChange, "2026-11-16T02:27:34.883Z");
  assert.equal(d.products.length, 3);
  assert.equal(d.skipped, 1);
  const a = d.products.find((p) => p.id === "FRTEST0000001")!;
  assert.deepEqual([a.status, a.impact, a.authDate, a.authType, a.serviceModels], ["FedRAMP Authorized", "High", "2024-03-01", "Agency", ["IaaS", "PaaS"]]);
  assert.equal(d.products.find((p) => p.id === "FRTEST0000003")!.authDate, null, "\"Not Active\" isn't a date");
  assert.throws(() => parseMarketplace("{\"vulnerabilities\": []}"), /data\.Products/);
  assert.throws(() => parseMarketplace("not json"), /not valid JSON/);
});

test("impact levels: LI-SaaS and 20x Low are Low, 20x Moderate is Moderate", () => {
  assert.deepEqual(["Low", "LI-SaaS", "20x Low", "Moderate", "20x Moderate", "High", "IL5"].map(mktLevel), ["Low", "Low", "Low", "Moderate", "Moderate", "High", null]);
});

test("provider check: authorized, below the system's impact, not authorized, not in the loaded data, or nothing to check", () => {
  const d = parseMarketplace(sample), p = (id: string) => d.products.find((x) => x.id === id);
  const at = "2026-11-16T02:27:34.883Z";
  assert.equal(mktCheck("", undefined, true, "High", at).state, "No FedRAMP ID");
  assert.equal(mktCheck("FRTEST0000001", undefined, false, "High", null).state, "No Marketplace data");
  const ok = mktCheck("FRTEST0000001", p("FRTEST0000001"), true, "High", at);
  assert.equal(ok.state, "Authorized"); assert.match(ok.text, /FedRAMP Authorized at High since 2024-03-01, Agency \(Marketplace data of 2026-11-16\)/);
  const low = mktCheck("FRTEST0000002", p("FRTEST0000002"), true, "High", at);
  assert.equal(low.state, "Below impact"); assert.equal(low.tone, "bad"); assert.match(low.text, /20x Moderate .* below this High system/);
  assert.equal(mktCheck("FRTEST0000002", p("FRTEST0000002"), true, "Moderate", at).state, "Authorized");
  assert.match(mktCheck("FRTEST0000003", p("FRTEST0000003"), true, "Low", at).text, /"FedRAMP Ready" .* not FedRAMP Authorized/);
  const nf = mktCheck("FR9999", undefined, true, "Low", at);
  assert.equal(nf.state, "Not found"); assert.match(nf.text, /isn't in the loaded Marketplace data .* check the ID/);
});

test("an impossible authorization date is left blank", () => {
  const m = parseMarketplace(JSON.stringify({ data: { Products: [{ id: "F1", auth_date: "2025-02-30" }, { id: "F2", auth_date: "2025-02-28T00:00:00Z" }] } }));
  assert.deepEqual(m.products.map((p) => p.authDate), [null, "2025-02-28"]);
});
