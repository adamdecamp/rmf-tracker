import { test } from "node:test";
import assert from "node:assert/strict";
import { setApplicability, applicability, families } from "../../src/lib/applicability.ts";
import { user, system } from "./fixtures.ts";

test("a decision on VA 6500 still resolves after the split, and the new agency entries can be decided on", () => {
  const admin = user({ admin: true });
  const sys = system("TEST VA system");
  setApplicability(admin, { family: "va-6500", system_id: sys, unit_id: null, decision: "Applies", rationale: "TEST VA system", source: "Policy", review_by: "" });
  setApplicability(admin, { family: "doj-order-0904", system_id: null, unit_id: null, decision: "Under review", rationale: "", source: "", review_by: "" });
  const rows = applicability(admin);
  assert.equal(rows.find((r) => r.family === "va-6500")!.title, "VA Enterprise Directive 6500: VA Cybersecurity Program");
  assert.equal(rows.find((r) => r.family === "doj-order-0904")!.title, "DOJ Order 0904: Cybersecurity Program");
  const f = families().map((x) => x.family);
  for (const x of ["va-handbook-6500", "cisa-hva-overlay", "ssa-cyber-policy", "nrc-md-12.5"]) assert.ok(f.includes(x), x);
});
