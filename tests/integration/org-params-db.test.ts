// Organization values for SP 800-53 parameters against the database: saving (form and import), and filling a system's
// blank parameters from them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { orgParams, catalogParams, saveOrgParams, systemParamFill, fillSystemParams } from "../../src/lib/params.ts";
import { user, system, count } from "./fixtures.ts";

const P = (...ids: string[]) => JSON.stringify(ids.map((id) => ({ id, label: "" })));
run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id, params) VALUES ('ac-2', 'rev5', 'ac', 'AC-2', 'TEST control', 'ac-2', ?)", P("ac-02_odp.01", "ac-02_odp.02"));
run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id, params) VALUES ('ac-3', 'rev5', 'ac', 'AC-3', 'TEST control', 'ac-3', '[]')");
run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id, params, withdrawn) VALUES ('ac-13', 'rev5', 'ac', 'AC-13', 'TEST withdrawn', 'ac-13', ?, 1)", P("ac-13_odp.01"));
run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id, params) VALUES ('r4_ac-2', 'rev4', 'ac', 'AC-2', 'TEST rev4', 'ac-2', ?)", P("ac-2_prm_1"));

test("catalogParams lists only current controls with parameters in the revision", () => {
  assert.deepEqual(catalogParams("rev5").map((c) => c.id), ["ac-2"]);
  assert.deepEqual(catalogParams("rev4").map((c) => c.id), ["r4_ac-2"]);
});

test("saveOrgParams skips unknown ids, keeps the source, and only the form's blanks clear a value", () => {
  const a = user({ admin: true });
  const n = saveOrgParams(a, "rev5", [
    { id: "ac-02_odp.01", value: " 90 days ", source: "Org policy 4.2" },
    { id: "ac-13_odp.01", value: "withdrawn", source: "" },
    { id: "ac-2_prm_1", value: "other revision", source: "" },
    { id: "nope_odp.01", value: "unknown", source: "" },
  ], { clearBlank: false });
  assert.equal(n, 1, "parameters of withdrawn controls, another revision or no control are skipped");
  const v = orgParams("rev5").get("ac-02_odp.01")!;
  assert.equal(v.value, "90 days");
  assert.equal(v.source, "Org policy 4.2");
  assert.equal(v.updated_by, a.display_name);
  assert.equal(orgParams("rev4").size, 0);

  assert.equal(saveOrgParams(a, "rev5", [{ id: "ac-02_odp.01", value: "90 days", source: "" }], { clearBlank: false }), 0, "same value, no source given: nothing changes");
  assert.equal(orgParams("rev5").get("ac-02_odp.01")!.source, "Org policy 4.2", "a row without a source keeps the recorded one");

  assert.equal(saveOrgParams(a, "rev5", [{ id: "ac-02_odp.01", value: "", source: "" }], { clearBlank: false }), 0, "an import's blank skips");
  assert.ok(orgParams("rev5").has("ac-02_odp.01"));
  assert.equal(saveOrgParams(a, "rev5", [{ id: "ac-02_odp.01", value: "", source: "" }], { clearBlank: true }), 1, "the form's blank clears");
  assert.ok(!orgParams("rev5").has("ac-02_odp.01"));
  assert.equal(saveOrgParams(a, "rev5", [{ id: "ac-02_odp.02", value: "", source: "" }], { clearBlank: true }), 0, "clearing a value never set changes nothing");
});

test("fillSystemParams fills blanks on included controls only, keeps values already set, and audits", () => {
  const a = user({ admin: true }), u = user();
  saveOrgParams(a, "rev5", [{ id: "ac-02_odp.01", value: "90 days", source: "" }, { id: "ac-02_odp.02", value: "the ISSM", source: "" }], { clearBlank: false });
  const sid = system("PARAMS SYSTEM"), out = system("PARAMS TAILORED");
  run(`INSERT INTO system_controls(system_id, control_id, param_values) VALUES (?, 'ac-2', '{"ac-02_odp.02":"our own","ac-02_odp.01":"  "}')`, sid);
  run("INSERT INTO system_controls(system_id, control_id) VALUES (?, 'ac-3')", sid);
  run("INSERT INTO system_controls(system_id, control_id, included) VALUES (?, 'ac-2', 0)", out);

  const f = systemParamFill(sid, "rev5");
  assert.equal(f.total, 1, "a whitespace value counts as blank; a set value stays");
  assert.deepEqual(systemParamFill(out, "rev5"), { controls: [], total: 0 }, "tailored-out controls are left alone");

  const before = count("SELECT 1 FROM audit_log WHERE action = 'Filled SP 800-53 parameters from the organization''s values'");
  assert.deepEqual(fillSystemParams(u, sid, "rev5"), { parameters: 1, controls: 1 });
  const pv = JSON.parse(get<{ param_values: string }>("SELECT param_values FROM system_controls WHERE system_id = ? AND control_id = 'ac-2'", sid)!.param_values);
  assert.deepEqual(pv, { "ac-02_odp.01": "90 days", "ac-02_odp.02": "our own" });
  assert.equal(count("SELECT 1 FROM audit_log WHERE action = 'Filled SP 800-53 parameters from the organization''s values'"), before + 1);

  assert.deepEqual(fillSystemParams(u, sid, "rev5"), { parameters: 0, controls: 0 }, "a second fill has nothing left to do");
  assert.equal(count("SELECT 1 FROM audit_log WHERE action = 'Filled SP 800-53 parameters from the organization''s values'"), before + 1, "and isn't audited");
});

test("with no organization values there is nothing to fill", () => {
  assert.deepEqual(systemParamFill(system("PARAMS EMPTY"), "rev4"), { controls: [], total: 0 });
});
