import { test } from "node:test";
import assert from "node:assert/strict";
import { getSetting } from "../../src/lib/db.ts";
import { roleHeldByOthers } from "../../src/lib/systems.ts";
import { user, system, role } from "./fixtures.ts";

test("a review stage has someone to act on it only if another person holds the role", async () => {
  const a = user(), b = user();
  const s = system("TEST review holders system");
  role(a, s, "ISSM");
  assert.equal(await roleHeldByOthers(s, "ISSM", a.id), false, "only the submitter holds it");
  assert.equal(await roleHeldByOthers(s, "ISSM", b.id), true);
  assert.equal(await roleHeldByOthers(s, "AO", null), false, "nobody holds it");
  role(b, s, "ISSM");
  assert.equal(await roleHeldByOthers(s, "ISSM", a.id), true);
});

test("a new installation starts with the package readiness gate on", () => {
  assert.equal(getSetting("readiness_gate"), "1");
});
