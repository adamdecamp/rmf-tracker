// Optional modules: the registry, which paths each owns, and that it names only things that exist in the app.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { MODULES, MODULE_IDS, enabledFrom, pathOff, moduleOfProgram, moduleOfWorkflow, moduleOfReminder } from "../src/lib/modules-core.ts";
import { WORKFLOWS } from "../src/lib/rmf.ts";

const SRC = path.join(import.meta.dirname, "..", "src");

test("everything is on until turned off; unknown ids are ignored", () => {
  assert.equal(enabledFrom([]).size, MODULES.length);
  assert.equal(enabledFrom("garbage").size, MODULES.length);
  const on = enabledFrom(["fedramp", "nope"]);
  assert.ok(!on.has("fedramp") && on.has("govramp") && on.size === MODULES.length - 1);
});

test("paths: the longest match decides, so profiles and 800-171 can be turned off separately", () => {
  const onlyProfilesOff = enabledFrom(["profiles"]), onlyFwOff = enabledFrom(["frameworks"]);
  assert.ok(pathOff("/frameworks/profiles", onlyProfilesOff, "nav"));
  assert.ok(!pathOff("/frameworks", onlyProfilesOff, "nav"));
  assert.ok(pathOff("/frameworks", onlyFwOff, "nav") && !pathOff("/frameworks/profiles/assessments", onlyFwOff, "nav"));
  assert.ok(!pathOff("/poam", enabledFrom(MODULE_IDS), "nav"), "the core is never off");
  assert.ok(pathOff("/fedramp/vulns/3", enabledFrom(["fedramp"]), "tabs"));
});

test("the registry names only programs, workflows, reminder kinds, tabs and pages that exist", async () => {
  const programIds = await Promise.all(["fedramp", "govramp", "txramp", "icd503", "jsig"].map(async (f) => {
    const mod = await import(`../src/lib/accred-${f}.ts`) as Record<string, { id?: string; stages?: unknown }>;
    return Object.values(mod).find((x) => x && typeof x === "object" && "stages" in x)!.id!;
  }));
  assert.equal(programIds.length, 5);
  for (const p of programIds) assert.ok(moduleOfProgram(p), `${p} belongs to a module`);
  for (const m of MODULES) for (const w of m.workflows ?? []) assert.ok(WORKFLOWS[w], `${m.id}: workflow ${w}`);
  for (const [k, w] of Object.entries(WORKFLOWS)) if (w.program) assert.equal(moduleOfWorkflow(k), moduleOfProgram(w.program), `${k} is with its program`);
  const kinds = /export type ReminderKind = ([^;]+);/.exec(fs.readFileSync(path.join(SRC, "lib", "reminder-core.ts"), "utf8"))![1];
  for (const m of MODULES) for (const r of m.reminders ?? []) assert.ok(kinds.includes(`"${r}"`), `${m.id}: reminder kind ${r}`);
  const nav = fs.readFileSync(path.join(SRC, "components", "SystemNav.tsx"), "utf8");
  for (const m of MODULES) for (const t of m.tabs ?? []) assert.ok(nav.includes(`["${t}",`), `${m.id}: tab ${t}`);
  const app = path.join(SRC, "app", "(app)");
  for (const m of MODULES) for (const n of m.nav ?? []) assert.ok(fs.existsSync(path.join(app, n, "page.tsx")), `${m.id}: page ${n}`);
  assert.equal(moduleOfReminder("POA&M"), null, "core reminders belong to no module");
});

test("every module's pages are guarded: a layout or a page that calls requireModule for it", () => {
  const app = path.join(SRC, "app", "(app)");
  const guarded = (dir: string, id: string) => {
    const f = [path.join(dir, "layout.tsx"), path.join(dir, "page.tsx")].filter((x) => fs.existsSync(x)).map((x) => fs.readFileSync(x, "utf8"));
    return f.some((s) => s.includes(`requireModule("${id}")`));
  };
  for (const m of MODULES) {
    for (const t of m.tabs ?? []) assert.ok(guarded(path.join(app, "systems", "[id]", t), m.id), `${m.id}: tab ${t} guarded`);
    for (const n of m.nav ?? []) assert.ok(guarded(path.join(app, n), m.id), `${m.id}: page ${n} guarded`);
  }
});
