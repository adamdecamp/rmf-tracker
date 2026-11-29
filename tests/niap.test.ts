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

test("an IA product list from a spreadsheet, including the list's own export", async () => {
  const { iaFromRows, niapOf, IA_CSV_HEAD } = await import("../src/lib/niap-core.ts");
  const { isoDate } = await import("../src/lib/inventory-core.ts");
  const comps = [{ id: 1, name: "fw01" }, { id: 2, name: "vpn01" }, { id: 3, name: "db01" }];
  const { items, errors } = iaFromRows([
    ["Component", "Role", "Technology", "NIAP", "PCL", "Maintenance"],
    ["FW01", "IA product", "Firewall", "Yes", "11234", "06/01/2027"],
    ["vpn01", "IA-enabled", "VPN gateway", "pending", "", ""],
    ["ghost9", "", "", "", "", ""],
    ["fw01", "", "", "", "", ""],
    ["db01", "", "", "no pp", "", "soon"],
  ], comps, isoDate);
  assert.deepEqual(items.map((x) => [x.component_id, x.role, x.technology, x.niap, x.pcl_id, x.maintenance_date]), [[1, "IA product", "Firewall", "Evaluated", "11234", "2027-06-01"], [2, "IA-enabled product", "VPN gateway", "In evaluation", "", null]]);
  assert.deepEqual(errors, ['Row 4: "ghost9" is not in the inventory.', 'Row 5: "fw01" is listed twice.', "Row 6: the maintenance date isn't a date."]);
  assert.deepEqual(iaFromRows([["Component", "Role", "Technology", "NIAP", "PCL", "Maintenance"]], comps, isoDate).present, ["role", "technology", "niap", "pcl_id", "maintenance_date"], "the columns a file has; an update keeps the rest");
  assert.deepEqual(["Evaluated", "no protection profile", "Not on PCL", "maybe"].map(niapOf), ["Evaluated", "No protection profile", "Not evaluated", ""]);
  const back = iaFromRows([IA_CSV_HEAD, ["fw01", "Hardware", "Palo Alto", "PA-3220", "IA product", "Firewall", "Evaluated", "11234", "NDcPP", "2027-06-01", "", "Evaluated", "", ""]], comps, isoDate);
  assert.deepEqual(back.items.map((x) => [x.component_id, x.niap, x.pcl_id, x.pp, x.maintenance_date]), [[1, "Evaluated", "11234", "NDcPP", "2027-06-01"]], "the export re-imports");
});
