// The system page's grouped navigation: every page in exactly one group, the group shown, and pages that don't apply.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NAV_GROUPS, NAV_TABS, visibleGroups, activeGroup, onTab, notApplicable } from "../src/lib/system-nav-core.ts";

test("every page of a system that has a folder is in exactly one group, and groups are few", () => {
  const paths = NAV_TABS.map(([t]) => t);
  assert.equal(new Set(paths).size, paths.length, "no page twice");
  assert.ok(NAV_GROUPS.length <= 7);
  const dir = path.join(import.meta.dirname, "../src/app/(app)/systems/[id]");
  const steps = new Set(["prepare", "categorize", "select", "implement", "assess", "authorize", "monitor"]);
  const folders = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !steps.has(d.name)).map((d) => `/${d.name}`);
  for (const f of folders) assert.ok(paths.includes(f), `${f} has a place in the navigation`);
  for (const t of paths) assert.ok(t === "" || folders.includes(t), `${t} is a page`);
});

test("the group shown is the one holding the page; a step's page shows none", () => {
  const g = visibleGroups([]), base = "/systems/7";
  assert.equal(activeGroup(g, "/systems/7", base)?.id, "overview");
  assert.equal(activeGroup(g, "/systems/7/controls/ac-2", base)?.id, "controls");
  assert.equal(activeGroup(g, "/systems/7/controls/copy", base)?.id, "controls");
  assert.equal(activeGroup(g, "/systems/7/audit-status", base)?.id, "assets", "not History, whose path is a prefix of it");
  assert.equal(activeGroup(g, "/systems/7/audit", base)?.id, "overview");
  assert.equal(activeGroup(g, "/systems/7/implement", base), null);
  assert.equal(onTab("/systems/7/controls", base, ""), false);
  assert.equal(onTab("/systems/7/poam/12", base, "/poam"), true);
  assert.equal(onTab("/systems/70/poam", base, "/poam"), false);
});

test("hidden pages leave their group; a group with none left goes", () => {
  const g = visibleGroups(["/reports", "/emass", "/fedramp"]);
  assert.equal(g.some((x) => x.id === "reports"), false);
  assert.deepEqual(g.find((x) => x.id === "controls")!.tabs.map(([t]) => t), ["/controls", "/frameworks", "/accreditation", "/zero-trust"]);
});

test("DoD-only pages are hidden only for a registered non-DoD system with nothing in them", () => {
  const base = { registered: true, dod: false, ppsmEntries: 0, emassId: null };
  assert.deepEqual(notApplicable(base), ["/ppsm", "/emass"]);
  assert.deepEqual(notApplicable({ ...base, registered: false }), [], "not registered yet: nothing says they don't apply");
  assert.deepEqual(notApplicable({ ...base, dod: true }), []);
  assert.deepEqual(notApplicable({ ...base, ppsmEntries: 3 }), ["/emass"]);
  assert.deepEqual(notApplicable({ ...base, emassId: 1234 }), ["/ppsm"]);
});
