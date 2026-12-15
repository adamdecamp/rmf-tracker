// Report builder against the database: rows only from systems the person can open, and saved views.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { runReport, saveView, savedViews, deleteView, cleanSpec } from "../../src/lib/report.ts";
import { system, user, role } from "./fixtures.ts";

const admin = user({ admin: true, name: "rep-admin" });
const isso = user({ name: "rep-isso" }), other = user({ name: "rep-other" });
const mine = system("TEST report mine"), theirs = system("TEST report theirs");
role(isso, mine, "ISSO"); role(other, theirs, "ISSO");
run("INSERT INTO poam_items(system_id, weakness, severity, status, scheduled_completion) VALUES (?, 'TEST rep weak A', 'High', 'Open', '2020-01-01')", mine);
run("INSERT INTO poam_items(system_id, weakness, severity, status, scheduled_completion) VALUES (?, 'TEST rep weak B', 'High', 'Open', '2020-01-01')", theirs);
run("INSERT INTO poam_items(system_id, weakness, severity, status, scheduled_completion) VALUES (?, 'TEST rep weak C', 'Low', 'Completed', '2099-01-01')", mine);

const spec = cleanSpec({ source: "poam", columns: ["system", "weakness", "severity"], filters: [{ col: "weakness", op: "contains", value: "TEST rep weak" }, { col: "due", op: "past", value: "" }] });

test("rows come only from systems the person can open", async () => {
  const r = await runReport(isso, spec);
  assert.deepEqual(r.rows.map((x) => x[1]), ["TEST rep weak A"]);
  assert.deepEqual(r.columns.map((c) => c.label), ["System", "Weakness", "Severity"]);
  const a = await runReport(admin, spec);
  assert.deepEqual(a.rows.map((x) => x[1]).sort(), ["TEST rep weak A", "TEST rep weak B"]);
  const sys = await runReport(isso, cleanSpec({ source: "systems", columns: ["name", "open_poam"], filters: [{ col: "name", op: "contains", value: "TEST report" }] }));
  assert.deepEqual(sys.rows, [["TEST report mine", 1]]);
});

test("views: private by default, shared on request, changed only by their owner or an administrator", async () => {
  const id = await saveView(isso, { name: "TEST overdue", spec, shared: false });
  assert.ok((await savedViews(isso)).some((v) => v.id === id && v.mine));
  assert.ok(!(await savedViews(other)).some((v) => v.id === id), "private");
  await assert.rejects(saveView(other, { id, name: "x", spec, shared: true }), /Only the person/);
  await saveView(isso, { id, name: "TEST overdue shared", spec, shared: true });
  const seen = (await savedViews(other)).find((v) => v.id === id)!;
  assert.equal(seen.mine, false); assert.match(seen.summary, /POA&M items where weakness contains TEST rep weak/);
  assert.deepEqual((await runReport(other, seen.spec)).rows.map((x) => x[1]), ["TEST rep weak B"], "a shared view shows each person their own systems");
  await assert.rejects(deleteView(other, id), /Only the person/);
  await assert.rejects(saveView(isso, { name: " ", spec, shared: false }), /name/);
  assert.equal(await deleteView(admin, id), "TEST overdue shared");
});
