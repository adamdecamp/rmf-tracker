// The SP 800-171 system security plan: saving entries and parameters, organization parameter values, publishing a
// version with its SHA-256, and reading it back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, get } from "../../src/lib/db.ts";
import { reqs } from "../../src/lib/frameworks.ts";
import { saveSsp, sspEntries, sspOdps, sspPicture, allOdps, saveOrgOdps, orgOdps, fillOdpsFromOrg, publishSsp, sspVersions, latestSsp, sspVersion, readSnapshot } from "../../src/lib/ssp171.ts";
import { system, user } from "./fixtures.ts";

const blank = { status: "", statement: "", responsible: "", provided_by: "", provider_id: null as number | null, planned_date: "" };

test("saveSsp: unknown ids and values are ignored, CRLF is stored as LF, unchanged rows are skipped", () => {
  const u = user({ name: "TEST ssp editor" });
  const sid = system("TEST ssp save"), other = system("TEST ssp other");
  const mine = Number(run("INSERT INTO components(system_id, name, kind) VALUES (?, 'TEST ssp svc', 'Service')", sid).lastInsertRowid);
  const theirs = Number(run("INSERT INTO components(system_id, name, kind) VALUES (?, 'TEST ssp other svc', 'Service')", other).lastInsertRowid);
  const [a, b, c] = reqs("r2").map((r) => r.id);
  const r = saveSsp(u, sid, "r2", [
    { ...blank, req: a, status: "Implemented", statement: "Line one\r\nLine two", responsible: " ISSO ", provided_by: "Shared", provider_id: mine },
    { ...blank, req: b, status: "Bogus", statement: "x", provided_by: "Shared", provider_id: theirs, planned_date: "2027-02-30" },
    { ...blank, req: c }, // empty: nothing stored
    { ...blank, req: "99.99.99", status: "Implemented", statement: "unknown requirement" },
  ]);
  assert.deepEqual(r, { changed: 2, params: 0 });
  const e = sspEntries(sid, "r2");
  assert.equal(e.get(a)!.statement, "Line one\nLine two");
  assert.equal(e.get(a)!.responsible, "ISSO");
  assert.equal(e.get(a)!.provider_id, mine);
  assert.equal(e.get(b)!.status, "", "an unknown status is dropped");
  assert.equal(e.get(b)!.provider_id, null, "another system's service is not a provider");
  assert.equal(e.get(b)!.planned_date, null, "an impossible date is dropped");
  assert.equal(e.has(c), false);
  // The same text sent again with CRLF line breaks is not a change.
  assert.equal(saveSsp(u, sid, "r2", [{ ...blank, req: a, status: "Implemented", statement: "Line one\r\nLine two", responsible: "ISSO", provided_by: "Shared", provider_id: mine }]).changed, 0);
});

test("Rev 3 parameters: system values, organization values, filling blanks", () => {
  const admin = user({ admin: true, name: "TEST ssp admin" });
  const sid = system("TEST ssp odp");
  const [o1, o2, o3] = allOdps().map((o) => o.id);
  assert.ok(o3, "the Rev 3 catalog has parameters");
  assert.equal(saveSsp(admin, sid, "r3", [], [{ id: o1, value: " system value " }, { id: "not-an-odp", value: "x" }]).params, 1);
  assert.equal(sspOdps(sid).get(o1)!.value, "system value");

  // Organization values: a blank value is skipped by an import, removed by the form; a missing source keeps the old one.
  assert.equal(saveOrgOdps(admin, [{ id: o1, value: "org 1", source: "Policy A" }, { id: o2, value: "org 2", source: "Policy B" }, { id: o3, value: "", source: "" }], { clearBlank: false }), 2);
  assert.equal(saveOrgOdps(admin, [{ id: o2, value: "org 2 updated", source: "" }], { clearBlank: false }), 1);
  assert.equal(orgOdps().get(o2)!.source, "Policy B");
  assert.equal(saveOrgOdps(admin, [{ id: o2, value: "org 2 updated", source: "Policy B" }], { clearBlank: false }), 0, "unchanged");

  // Filling keeps the system's own value and fills the blanks.
  assert.equal(fillOdpsFromOrg(admin, sid), orgOdps().size - 1);
  const odps = sspOdps(sid);
  assert.equal(odps.get(o1)!.value, "system value");
  assert.equal(odps.get(o2)!.value, "org 2 updated");
  assert.equal(fillOdpsFromOrg(admin, sid), 0, "nothing left to fill");

  // Clearing a system value removes it; the form clears an organization value.
  assert.equal(saveSsp(admin, sid, "r3", [], [{ id: o1, value: "  " }]).params, 1);
  assert.equal(sspOdps(sid).has(o1), false);
  assert.equal(saveOrgOdps(admin, [{ id: o1, value: "", source: "" }], { clearBlank: true }), 1);
  assert.equal(orgOdps().has(o1), false);
  run("DELETE FROM org_odp");
});

test("publishSsp: needs a complete plan, a title, a version and a past date; keeps the snapshot and its SHA-256", () => {
  const u = user({ name: "TEST ssp publisher" });
  const sid = system("TEST ssp publish");
  const meta = { title: "TEST plan", version: "1.0", published_on: "2026-01-15", approved_by: "TEST AO" };
  assert.throws(() => publishSsp(u, sid, "r2", { ...meta, title: " " }), /title and a version/);
  assert.throws(() => publishSsp(u, sid, "r2", { ...meta, published_on: "2999-01-01" }), /future/);
  assert.throws(() => publishSsp(u, sid, "r2", { ...meta, published_on: "2026-02-30" }), /future/);
  assert.throws(() => publishSsp(u, sid, "r2", meta), /incomplete/);

  saveSsp(u, sid, "r2", reqs("r2").map((r) => ({ ...blank, req: r.id, status: "Not applicable", statement: "Out of scope." })));
  assert.equal(sspPicture(sid, "r2").c.problems.length, 0);
  const { id, sha256 } = publishSsp(u, sid, "r2", meta);
  assert.throws(() => publishSsp(u, sid, "r2", meta), /already published/);
  const v2 = publishSsp(u, sid, "r2", { ...meta, version: "1.1", published_on: "2026-03-01" });
  assert.deepEqual(sspVersions(sid, "r2").map((v) => v.version), ["1.1", "1.0"]);
  assert.equal(latestSsp(sid, "r2")!.id, v2.id);
  assert.equal(latestSsp(sid, "r3"), null);

  const v = sspVersion(id)!;
  assert.equal(v.sha256, sha256);
  const r = readSnapshot(v);
  assert.equal(r.intact, true);
  assert.equal(r.snap!.version, "1.0");
  assert.equal(r.snap!.requirements.length, reqs("r2").length);
  assert.equal(r.snap!.summary.documented, reqs("r2").length);

  // A changed snapshot no longer matches its hash; a removed one (spillage cleanup) reads as no content.
  run("UPDATE fw_ssp_versions SET snapshot = replace(snapshot, 'Out of scope.', 'Changed.') WHERE id = ?", id);
  assert.equal(readSnapshot(sspVersion(id)!).intact, false);
  run("UPDATE fw_ssp_versions SET snapshot = '' WHERE id = ?", id);
  assert.deepEqual(readSnapshot(sspVersion(id)!), { snap: null, intact: false });
  assert.ok(get("SELECT 1 AS x FROM audit_log WHERE action = 'Published the SP 800-171 system security plan' AND system_id = ?", sid));
});
