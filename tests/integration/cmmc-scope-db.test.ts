// CMMC assessment scope (32 CFR 170.19): asset categories and External Service Providers saved per component.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { user, system } from "./fixtures.ts";

const comp = (sid: number, name: string, kind = "Hardware") => Number(run("INSERT INTO components(system_id, name, kind) VALUES (?, ?, ?)", sid, name, kind).lastInsertRowid);
const row = (id: number) => get<{ category: string; specialized: string; note: string; diagram: number; esp_csp: number; esp_data: string; esp_fedramp: string; esp_crm: number }>("SELECT * FROM cmmc_assets WHERE component_id = ?", id);

test("saving categories: only this system's components, specialized kinds only for Specialized Assets, unchanged rows skipped", async () => {
  const { saveScope, scopePicture } = await import("../../src/lib/cmmc-scope.ts");
  const u = user(), sid = system("TEST cmmc scope"), other = system("TEST cmmc other");
  const srv = comp(sid, "TEST File server"), plc = comp(sid, "TEST PLC"), blank = comp(sid, "TEST Spare"), foreign = comp(other, "TEST Foreign");
  const save = (id: number, category: string, specialized = "", note = "", diagram = false) => ({ id, category, specialized, note, diagram });

  assert.equal(saveScope(u, sid, [save(srv, "CUI Asset", "Test Equipment", "  TEST stores drawings  ", true), save(plc, "Specialized Asset", "Operational Technology (OT)"),
    save(blank, ""), save(foreign, "CUI Asset")]), 2, "a blank row with nothing recorded and another system's component are skipped");
  assert.deepEqual([row(srv)!.category, row(srv)!.specialized, row(srv)!.note, row(srv)!.diagram], ["CUI Asset", "", "TEST stores drawings", 1], "a specialized kind only goes with Specialized Asset");
  assert.equal(row(plc)!.specialized, "Operational Technology (OT)");
  assert.equal(row(foreign), undefined);
  assert.equal(saveScope(u, sid, [save(srv, "CUI Asset", "", "TEST stores drawings", true)]), 0, "nothing changed, nothing saved");
  assert.equal(saveScope(u, sid, [save(plc, "Made-up category")]), 1);
  assert.equal(row(plc)!.category, "", "an unknown category is cleared");

  const pic = scopePicture(sid);
  assert.equal(pic.level, 2, "Level 2 when no CMMC level is recorded");
  assert.equal(pic.assets.length, 3);
});

test("External Service Providers: services only, FedRAMP only for cloud providers, and the CMMC level from the system's frameworks", async () => {
  const { saveEsps, scopePicture, scopeLevel, cmmcRequired } = await import("../../src/lib/cmmc-scope.ts");
  const u = user(), sid = system("TEST cmmc esp");
  const cloud = comp(sid, "TEST Cloud email", "Service"), mssp = comp(sid, "TEST MSSP", "Service"), box = comp(sid, "TEST Box");
  const esp = (id: number, csp: boolean, data: string, fedramp: string, crm: boolean) => ({ id, csp, data, fedramp, crm });

  assert.equal(saveEsps(u, sid, [esp(cloud, true, "CUI", "FedRAMP Moderate or higher", true), esp(mssp, false, "Security Protection Data only", "FedRAMP Moderate or higher", false), esp(box, true, "CUI", "Neither", false)]), 2);
  assert.deepEqual([row(cloud)!.esp_csp, row(cloud)!.esp_data, row(cloud)!.esp_fedramp, row(cloud)!.esp_crm], [1, "CUI", "FedRAMP Moderate or higher", 1]);
  assert.equal(row(mssp)!.esp_fedramp, "", "FedRAMP applies only to a cloud service provider");
  assert.equal(row(box), undefined, "only services are providers");
  assert.equal(saveEsps(u, sid, [esp(cloud, true, "CUI", "FedRAMP Moderate or higher", true)]), 0);
  assert.equal(saveEsps(u, sid, [esp(cloud, true, "Secret sauce", "Maybe", true)]), 1);
  assert.deepEqual([row(cloud)!.esp_data, row(cloud)!.esp_fedramp], ["", ""], "unknown values are cleared");
  assert.equal(scopePicture(sid).services.length, 2);

  assert.equal(cmmcRequired(sid), false);
  run("INSERT INTO system_frameworks(system_id, target, basis) VALUES (?, 'cmmc-l1', 'TEST')", sid);
  assert.deepEqual([cmmcRequired(sid), scopeLevel(sid)], [true, 1]);
  run("INSERT INTO system_frameworks(system_id, target, basis) VALUES (?, 'cmmc-l3', 'TEST')", sid);
  assert.equal(scopeLevel(sid), 3, "the highest level required");
});
