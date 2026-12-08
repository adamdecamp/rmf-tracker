// The dashboard's module attention: for each module that is on, the systems its org-wide page lists under "Need attention".
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

test("module attention: each module's count is what its org-wide page's default filter shows, only for modules that are on", async () => {
  const { moduleAttention } = await import("../../src/lib/attention.ts");
  const { MODULES } = await import("../../src/lib/modules-core.ts");
  const { stigAcross, stigMatches } = await import("../../src/lib/stig.ts");
  const { inventoryAcross, inventoryMatches } = await import("../../src/lib/inventory.ts");
  const { contingencyAcross, cpMatches } = await import("../../src/lib/contingency.ts");
  const { scanAcross, scanMatches } = await import("../../src/lib/scan.ts");
  const a = system("TEST attn a"), b = system("TEST attn b"), hidden = system("TEST attn hidden"), gone = system("TEST attn gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  // A CAT I open on a's checklist, a host on b not scanned in 45 days, and a component past end of support on b and on the hidden and disposed systems.
  const imp = Number(run("INSERT INTO scan_imports(system_id, filename, sha256, hosts) VALUES (?, 'a.nessus', 'sha-attn-scan', 1)", b).lastInsertRowid);
  run("INSERT INTO scan_hosts(import_id, system_id, host_key, name, scan_end) VALUES (?, ?, 'old', 'old', datetime('now', '-45 days'))", imp, b);
  run("INSERT INTO stig_checklists(system_id, host_name, stig_id, stig_title, format, filename, sha256, open_cat1) VALUES (?, 'h', 'S', 'TEST', 'CKLB', 'x.cklb', 'sha-attn', 2)", a);
  for (const sid of [b, hidden, gone]) run("INSERT INTO components(system_id, name, kind, eol_date) VALUES (?, 'old', 'Hardware', '2019-01-01')", sid);
  const viewer = user({ name: "attn-view" });
  for (const s of [a, b]) role(viewer, s, "ISSO");

  const every = new Set(MODULES.map((m) => m.id));
  const xs = moduleAttention(viewer, every);
  assert.deepEqual(xs.map((x) => x.path), ["/pentest", "/contingency", "/scans", "/stigs", "/ppsm", "/inventory", "/supply-chain", "/crypto", "/privacy"], "sidebar order");
  const by = new Map(xs.map((x) => [x.module, x]));
  const page = <S,>(rows: { sum: S }[], m: (s: S) => boolean) => ({ n: rows.filter((r) => m(r.sum)).length, of: rows.length });
  assert.deepEqual({ n: by.get("stigs")!.n, of: by.get("stigs")!.of }, page(stigAcross(viewer), (s) => stigMatches(s, "attention")));
  assert.deepEqual({ n: by.get("inventory")!.n, of: by.get("inventory")!.of }, page(inventoryAcross(viewer), (s) => inventoryMatches(s, "attention")));
  assert.deepEqual({ n: by.get("contingency")!.n, of: by.get("contingency")!.of }, page(contingencyAcross(viewer), (s) => cpMatches(s, "attention")));
  assert.deepEqual({ n: by.get("scans")!.n, of: by.get("scans")!.of }, page(scanAcross(viewer), (s) => scanMatches(s, "attention")), "scans counted from scanAttention, as the Scans page counts");
  const mine = (id: string) => by.get(id as never)!;
  assert.equal(mine("stigs").n, 1, "a's open CAT I");
  assert.equal(mine("scans").n, 1, "b's host not scanned lately");
  assert.equal(mine("inventory").n, 1, "b's component past end of support; the hidden and disposed systems' don't count");
  assert.ok(xs.every((x) => x.of === 2), "the viewer's two live systems");

  const some = moduleAttention(viewer, new Set(["stigs", "privacy"] as never[]));
  assert.deepEqual(some.map((x) => x.module), ["stigs", "privacy"], "modules turned off are left out");
});
