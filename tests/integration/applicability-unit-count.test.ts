// A business unit's applicability decision shows how many assessments its systems have: the systems in the unit and in
// the units below it, counting only systems the viewer can see.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system, unit, user, role } from "./fixtures.ts";

test("unit assessment counts cover sub-units and only visible systems", async () => {
  const { applicability } = await import("../../src/lib/applicability.ts");
  const top = unit("TEST appl top"), sub = unit("TEST appl sub", top);
  const a = system("TEST appl A", top), b = system("TEST appl B", sub), c = system("TEST appl C", sub);
  const admin = user({ admin: true, name: "appl-admin" }), isso = user({ name: "appl-isso" });
  role(isso, a, "ISSO"); role(isso, b, "ISSO"); // not C
  const pid = Number(run("INSERT INTO profiles(family, title, edition, kind, content) VALUES ('test-appl', 'TEST Applicability', '1', 'Control framework', 'Identifiers only')").lastInsertRowid);
  for (const s of [a, b, c]) run("INSERT INTO profile_assessments(profile_id, system_id, name, type) VALUES (?, ?, 'TEST', 'Readiness')", pid, s);
  run("INSERT INTO profile_applicability(family, unit_id, decision, decided_by) VALUES ('test-appl', ?, 'Applies', ?)", top, admin.id);
  const count = (u: typeof admin) => applicability(u).find((r) => r.family === "test-appl" && r.unit_id === top)!.assessments;
  assert.equal(count(admin), 3, "the unit and the unit below it");
  assert.equal(count(isso), 2, "a system the viewer can't see isn't counted");
});
