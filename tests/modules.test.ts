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
  const nav = fs.readFileSync(path.join(SRC, "lib", "system-nav-core.ts"), "utf8");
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

test("exports and reports: each listed one exists, and links of turned-off modules are dropped", async () => {
  const { CSV_MODULE, REPORT_MODULE, linkOff } = await import("../src/lib/modules-core.ts");
  const ex = fs.readFileSync(path.join(SRC, "lib", "exports.ts"), "utf8");
  const list: string[] = JSON.parse(/export const CSV_EXPORTS = (\[[^\]]+\])/.exec(ex)![1]);
  for (const f of Object.keys(CSV_MODULE)) assert.ok(list.includes(f), `${f} is an export`);
  for (const r of Object.keys(REPORT_MODULE)) assert.ok(fs.existsSync(path.join(SRC, "app", "(app)", "systems", "[id]", "reports", r, "page.tsx")), `report ${r}`);
  const off = enabledFrom(["fedramp", "inventory", "frameworks", "emass", "privacy"]);
  assert.ok(linkOff("/api/systems/1/export/fedramp-rules.csv", off));
  assert.ok(linkOff("/api/systems/1/export/hardware.csv?x=1", off));
  assert.ok(!linkOff("/api/systems/1/export/poam.csv", off), "core exports stay");
  assert.ok(linkOff("/systems/1/reports/sdr", off) && linkOff("/systems/1/reports/pia", off));
  assert.ok(!linkOff("/systems/1/reports/ssp", off) && !linkOff("/systems/1/reports/sar?assessment=2", off));
  assert.ok(linkOff("/systems/1/frameworks/4/report", off) && linkOff("/systems/1/emass", off));
  assert.ok(!linkOff("/systems/1/reports/sdr", enabledFrom([])));
});

test("API routes of a module carry its gate", () => {
  const api = path.join(SRC, "app", "api");
  const gate = (rel: string) => /moduleGate\("([a-z]+)"\)/.exec(fs.readFileSync(path.join(api, rel, "route.ts"), "utf8"))?.[1];
  assert.equal(gate("v1/systems/[id]/crypto"), "crypto");
  assert.equal(gate("v1/systems/[id]/sanitization"), "inventory");
  assert.equal(gate("v1/profiles/posture"), "profiles");
  assert.equal(gate("systems/[id]/fedramp/sdr"), "fedramp");
  assert.equal(gate("integrations/findings"), "integrations");
  assert.equal(gate("v1/systems/[id]/poam"), undefined, "core routes have none");
  for (const m of MODULES) for (const n of m.nav ?? []) {
    const d = path.join(api, n.replace(/^\//, ""));
    if (fs.existsSync(d)) for (const f of fs.readdirSync(d, { recursive: true }) as string[]) if (f.endsWith("route.ts")) assert.match(fs.readFileSync(path.join(d, f), "utf8"), /moduleGate\(/, `${n}/${f}`);
  }
});

test("roll-ups follow the modules: metrics groups and figures, and portfolio rows", async () => {
  const { forModules } = await import("../src/lib/metrics-core.ts");
  const { rowForModules, flags } = await import("../src/lib/portfolio-core.ts");
  const g = (title: string, keys: string[]) => ({ title, metrics: keys.map((key) => ({ key, label: key, value: 1 })) });
  const gs = [g("Authorization", ["ato_current"]), g("Assessment and continuous monitoring", ["assessed_year", "scans_current", "not_scanned"]), g("Cryptography (SC-13, post-quantum readiness)", ["crypto_uses"]),
    g("Privacy, contingency and interconnections", ["pia_approved", "cp_tested", "ic_current"]), g("Incidents", ["incidents_open"]), g("Classified systems: facilities and personnel", ["cls_systems", "cls_facility_ok", "cls_cleared"])];
  const off = enabledFrom(["scans", "crypto", "privacy", "incidents", "facilities", "personnel"]);
  const kept = forModules(gs, off);
  assert.deepEqual(kept.map((x) => x.title), ["Authorization", "Assessment and continuous monitoring", "Privacy, contingency and interconnections"]);
  assert.deepEqual(kept[1].metrics.map((m) => m.key), ["assessed_year"]);
  assert.deepEqual(kept[2].metrics.map((m) => m.key), ["cp_tested", "ic_current"]);
  assert.equal(forModules(gs, enabledFrom([])).length, gs.length);
  const row = { id: 1, name: "S", acronym: null, disposed: false, impact: "Moderate", ccp: false, atoStatus: "ATO", atoExpiration: null, atoDays: 400, controls: 10, implPct: 100, assessPct: 100, overdueAssessments: 0,
    poamOpen: 0, poamLate: 0, poamHigh: 0, reviewsTotal: 1, reviewsOverdue: 0, privacy: "PIA not approved", privacyAttention: true, icActive: 0, icNoAgreement: 0, icRenewal: 0,
    scanHosts: 3, scanCat1: 2, scanOverdue: 1, scanStale: 0, stigCat1: 4, unsupported: 0, crypto: { cui: 1, revoked: 0, lapsed: 0, pqOverdue: 0 }, certs: { expired: 1, expiring: 0 } };
  assert.equal(flags(row).length, 5, "overdue vulnerabilities and CAT I share one flag");
  const trimmed = rowForModules(row, enabledFrom(["scans", "stigs", "privacy", "crypto", "pki"]));
  assert.deepEqual(flags(trimmed), []);
  assert.equal(flags(rowForModules(row, enabledFrom([]))).length, 5, "everything on changes nothing");
});

test("search: the module-owned sources are real search sources", async () => {
  const { SEARCH_MODULE, searchOn } = await import("../src/lib/modules-core.ts");
  const src = fs.readFileSync(path.join(SRC, "lib", "search.ts"), "utf8");
  const keys = [...src.matchAll(/^  \{ key: "([a-z_]+)"/gm)].map((m) => m[1]).concat("fw_catalog");
  for (const k of Object.keys(SEARCH_MODULE)) assert.ok(keys.includes(k), `search source ${k}`);
  assert.ok(!searchOn("stigs", enabledFrom(["stigs"])) && searchOn("poam", enabledFrom(MODULE_IDS)));
});

test("the sidebar lists each operational module's org-wide page under the heading of its group", async () => {
  const { MODULES } = await import("../src/lib/modules-core.ts");
  const src = fs.readFileSync(path.resolve(import.meta.dirname, "..", "src", "app", "(app)", "layout.tsx"), "utf8");
  const headingBefore = (at: number) => {
    let best = -1, title = "";
    for (const m of src.matchAll(/group\("[a-z]+", "([^"]+)"|className="sec">([^<]+)</g)) if (m.index! < at && m.index! > best) { best = m.index!; title = m[1] ?? m[2]; }
    return title;
  };
  const SECTIONS = new Set(["Security operations", "Assets", "Physical and personnel"]);
  const wrong: string[] = [];
  for (const m of MODULES) for (const href of m.nav ?? []) {
    if (!SECTIONS.has(m.group) || href.startsWith("/admin/")) continue;
    const at = src.indexOf(`["${href}", `);
    if (at < 0) wrong.push(`${m.id}: ${href} is not in the sidebar`);
    else if (headingBefore(at) !== m.group) wrong.push(`${m.id}: ${href} is under "${headingBefore(at)}", not "${m.group}"`);
  }
  assert.deepEqual(wrong, []);
});
