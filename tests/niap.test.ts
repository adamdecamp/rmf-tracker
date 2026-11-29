import { test } from "node:test";
import assert from "node:assert/strict";
import { checkIaProduct, iaSummary, iaControlResult, type IaProduct } from "../src/lib/niap-core.ts";

const P = (o: Partial<IaProduct> = {}): IaProduct => ({ component_id: 1, role: "IA product", technology: "Firewall", niap: "Evaluated", pcl_id: "11234", pp: "NDcPP", maintenance_date: "2027-06-01", waiver: "", notes: "", ...o });
const today = "2026-11-29";
const st = (p: IaProduct, crypto: boolean | null = null) => { const c = checkIaProduct(p, today, crypto); return `${c.state} ${c.ok}`; };

test("where each IA product stands against SA-4(7)", () => {
  assert.equal(st(P()), "Evaluated true");
  assert.equal(st(P({ pcl_id: "" })), "Evaluated false", "evaluated, but the PCL entry isn't recorded");
  assert.equal(st(P({ maintenance_date: "2026-10-01" })), "Maintenance lapsed false");
  assert.equal(st(P({ maintenance_date: null })), "Evaluated true");
  assert.equal(st(P({ niap: "In evaluation" })), "In evaluation false");
  assert.equal(st(P({ niap: "Not evaluated" })), "Not evaluated false");
  assert.equal(st(P({ niap: "Not evaluated", waiver: "AO risk acceptance 2026-11-01" })), "Waived true");
  assert.equal(st(P({ niap: "No protection profile" }), true), "Validated crypto true");
  assert.equal(st(P({ niap: "No protection profile" }), false), "Crypto not validated false");
  assert.equal(st(P({ niap: "No protection profile" }), null), "No protection profile false");
  assert.equal(st(P({ niap: "" })), "Not recorded false");
  assert.match(checkIaProduct(P({ niap: "Not evaluated" }), today, null).problems[0], /SA-4\(7\)\(a\); CNSSP 11/);
});

test("summary and the SA-4(7) suggestion", () => {
  const cs = [P(), P({ niap: "Not evaluated" }), P({ niap: "No protection profile" }), P({ niap: "Not evaluated", waiver: "W-12" })].map((p, i) => checkIaProduct(p, today, i === 2 ? true : null));
  assert.deepEqual(iaSummary(cs), { total: 4, ok: 3, evaluated: 1, attention: 1, notEvaluated: 1 });
  const r = iaControlResult(cs)!;
  assert.equal(r.result, "Other Than Satisfied");
  assert.equal(r.evidence, "4 IA or IA-enabled product(s) recorded: 1 NIAP-evaluated, 1 under a waiver, 1 without a protection profile using validated cryptography; 1 not meeting SA-4(7).");
  assert.equal(iaControlResult([checkIaProduct(P(), today, null)])!.result, "Satisfied");
  assert.equal(iaControlResult([]), null);
});
