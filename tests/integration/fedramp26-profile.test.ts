// A system's FedRAMP 2026 certification profile is stored with its registration (v106) and selects the rules that apply.
import { test } from "node:test";
import assert from "node:assert/strict";
import { user, system, role } from "./fixtures.ts";

test("FedRAMP certification profile: saved, read back, audited as a change, and used to select rules", async () => {
  const { saveRegistration, registration } = await import("../../src/lib/registration.ts");
  const { EMPTY } = await import("../../src/lib/registration-core.ts");
  const { fr26 } = await import("../../src/lib/fedramp26.ts");
  const { frProfile, frRules } = await import("../../src/lib/fedramp26-core.ts");
  const sid = system("TEST fedramp 2026 profile"), u = user(); role(u, sid, "ISSO");
  assert.equal(saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "20x", fr_path: "Program", fr_class: "B" }) > 0, true);
  const r = registration(sid);
  assert.deepEqual([r.fr_type, r.fr_path, r.fr_class], ["20x", "Program", "B"]);
  assert.equal(saveRegistration(u, sid, { ...EMPTY, cloud_model: "SaaS", fr_type: "20x", fr_path: "Program", fr_class: "B" }), 0, "no change");
  assert.throws(() => saveRegistration(u, sid, { ...EMPTY, fr_class: "E" }), /certification class/);
  const rules = frRules(fr26(), frProfile(r.fr_type, r.fr_path, r.fr_class)!);
  assert.ok(rules.some((x) => x.id === "SDR-CSX-KSI"));
  assert.equal(rules.find((x) => x.id === "CCM-QTR-MTG")?.force, "SHOULD");
});
