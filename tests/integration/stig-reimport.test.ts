// Re-importing a checklist for the same host and STIG replaces the previous one, also when the checklist has no STIG ID.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all } from "../../src/lib/db.ts";
import { importChecklist } from "../../src/lib/stig.ts";
import { parseCkl } from "../../src/lib/stig-core.ts";
import { makeCkl, RULES } from "../stig/fixtures.ts";
import { system, user } from "./fixtures.ts";

test("a checklist without a STIG ID supersedes its earlier import", () => {
  const sid = system("STIG re-import system");
  const u = user({ admin: true });
  const first = makeCkl("web01", RULES, ""), second = makeCkl("web01", RULES.map((r) => ({ ...r, status: "NotAFinding" })), "");
  for (const [i, xml] of [first, second].entries()) importChecklist(sid, "rev5", `web01-${i}.ckl`, Buffer.from(xml), parseCkl(xml), u.id, false);
  const rows = all<{ stig_id: string; superseded: number; open_cat1: number }>("SELECT stig_id, superseded, open_cat1 FROM stig_checklists WHERE system_id = ? ORDER BY id", sid);
  assert.deepEqual(rows.map((r) => r.superseded), [1, 0], "the older import is superseded");
  assert.equal(rows[1].open_cat1, 0);
  assert.equal(rows[0].stig_id, rows[1].stig_id);
  const again = importChecklist(sid, "rev5", "web01-again.ckl", Buffer.from(second), parseCkl(second), u.id, false);
  assert.equal(again[0].duplicate, true, "the same file again is a duplicate");
});

test("database STIG checklists for two instances on one host are both current", async () => {
  const { parseCklb } = await import("../../src/lib/stig-core.ts");
  const { makeCklb } = await import("../stig/fixtures.ts");
  const sid = system("STIG instance system");
  const u = user({ admin: true });
  const inst = (name: string, rules = RULES) => {
    const d = JSON.parse(makeCklb("db01", rules));
    d.target_data = { ...d.target_data, is_web_database: true, web_db_site: "", web_db_instance: name };
    return JSON.stringify(d);
  };
  const imp = (json: string, file: string) => importChecklist(sid, "rev5", file, Buffer.from(json), parseCklb(json), u.id, false);
  imp(inst("SALES"), "sales.cklb");
  imp(inst("HR"), "hr.cklb");
  imp(inst("SALES", RULES.map((r) => ({ ...r, status: "NotAFinding" }))), "sales-2.cklb");
  const rows = all<{ target: string; superseded: number; filename: string }>("SELECT target, superseded, filename FROM stig_checklists WHERE system_id = ? ORDER BY id", sid);
  assert.deepEqual(rows.map((r) => [r.filename, r.target, r.superseded]), [["sales.cklb", "SALES", 1], ["hr.cklb", "HR", 0], ["sales-2.cklb", "SALES", 0]]);
});
