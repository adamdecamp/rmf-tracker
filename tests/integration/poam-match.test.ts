// Finding the open POA&M item a generator made for one interconnection or cryptographic use, by its name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system } from "./fixtures.ts";

test("a generated item is found by its exact name, never by a longer name or a wildcard", async () => {
  const { openGeneratedItem } = await import("../../src/lib/poam-match.ts");
  const sid = system("TEST generated items");
  const add = (w: string, status = "Open", source = "Interconnection agreements") => Number(run("INSERT INTO poam_items(system_id, weakness, source, severity, status) VALUES (?, ?, ?, 'Low', ?)", sid, w, source, status).lastInsertRowid);
  const longer = add("Interconnection HR: Payroll feed: expired");
  const wild = add("Interconnection SYSXA: no agreement");
  add("Interconnection HR: unsigned", "Completed");
  const crypto = add("Cryptography HR: not FIPS-validated or NSA-approved", "Open", "Cryptographic inventory");

  assert.equal(openGeneratedItem(sid, "Interconnection agreements", "Interconnection", "HR"), undefined, "the HR: Payroll feed item and the closed HR item are not HR's open item");
  assert.equal(openGeneratedItem(sid, "Interconnection agreements", "Interconnection", "SYS_A"), undefined, "_ is not a wildcard");
  assert.equal(openGeneratedItem(sid, "Interconnection agreements", "Interconnection", "HR: Payroll feed")?.id, longer);
  assert.equal(openGeneratedItem(sid, "Interconnection agreements", "Interconnection", "SYSXA")?.id, wild);
  const hr = add("Interconnection HR: review due", "Ongoing");
  assert.equal(openGeneratedItem(sid, "Interconnection agreements", "Interconnection", "HR")?.id, hr);
  assert.equal(openGeneratedItem(sid, "Cryptographic inventory", "Cryptography", "HR")?.id, crypto);
  assert.equal(openGeneratedItem(sid, "Interconnection agreements", "Cryptography", "HR"), undefined, "the source must match too");
});
