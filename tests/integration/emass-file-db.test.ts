// eMASS export files against the database: an uploaded POA&M export is kept for its uploader to preview, then imported
// once; items carrying this system's External UID link to the local item instead of duplicating it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, get, run } from "../../src/lib/db.ts";
import { xlsx } from "../../src/lib/xlsx.ts";
import { readEmassExport, storedImport, filePreview, applyFileImport } from "../../src/lib/emass-file.ts";
import { user, system, count } from "./fixtures.ts";

const HEAD = ["POA&M Item ID", "Control Vulnerability Description", "Controls / APs", "Office/Org", "Resources Required", "Scheduled Completion Date", "Milestone with Completion Dates", "Milestone Scheduled Completion Date", "Status", "Raw Severity", "Comments", "External UID"];
const book = (rows: string[][]) => xlsx([{ name: "POA&M", rows: [["Plan of Action and Milestones (POA&M)"], [], HEAD, ...rows] }]);
const noAp = () => { throw new Error("not an AP map"); };

test("a POA&M export is previewed, then imported once with its milestones; UIDs link to local items", () => {
  const sid = system("EMASSFILE SYS"), u = user({ admin: true }), other = user({ admin: true });
  run("UPDATE systems SET acronym = 'EFS' WHERE id = ?", sid);
  const local = Number(run("INSERT INTO poam_items(system_id, weakness, status) VALUES (?, 'TEST local item', 'Open')", sid).lastInsertRowid);
  const data = book([
    ["70001", "TEST zone transfer allowed\nAffected: dns01", "SC-20", "Ops", "8 hours", "12/31/2026", "Restrict transfers", "11/30/2026", "Ongoing", "Moderate", "", ""],
    ["", "", "", "", "", "", "Verify by rescan", "12/15/2026", "", "", "", ""],
    ["70002", "TEST same as local", "AU-9", "Ops", "", "", "", "", "Ongoing", "Low", "", `EFS-${local}`],
  ]);
  const r = readEmassExport(sid, u, "poam.xlsx", data, noAp);
  assert.equal(r.kind, "poam");
  const id = (r as { id: number }).id;
  assert.equal(storedImport(sid, id, other.id), null, "only the uploader can open the stored import");
  assert.equal(storedImport(system("EMASSFILE OTHER"), id, u.id), null, "and only on its own system");
  const imp = storedImport(sid, id, u.id)!;
  const prev = filePreview(imp, "fill");
  assert.equal(prev.kind, "poam");
  assert.deepEqual((prev as { poams: { action: string }[] }).poams.map((p) => p.action), ["Import", "Link"]);

  assert.deepEqual(applyFileImport(imp, u, "fill"), { imported: 1, linked: 1 });
  const made = get<{ id: number; weakness: string; description: string; status: string; severity: string; emass_display_id: number; scheduled_completion: string }>(
    "SELECT id, weakness, description, status, severity, emass_display_id, scheduled_completion FROM poam_items WHERE system_id = ? AND emass_display_id = 70001", sid)!;
  assert.equal(made.weakness, "TEST zone transfer allowed");
  assert.equal(made.description, "Affected: dns01");
  assert.equal(made.status, "Ongoing");
  assert.equal(made.severity, "Moderate");
  assert.equal(made.scheduled_completion, "2026-12-31");
  assert.deepEqual(all<{ description: string; due_date: string }>("SELECT description, due_date FROM poam_milestones WHERE poam_id = ? ORDER BY id", made.id).map((m) => `${m.description} ${m.due_date}`),
    ["Restrict transfers 2026-11-30", "Verify by rescan 2026-12-15"]);
  assert.equal(get<{ d: number }>("SELECT emass_display_id AS d FROM poam_items WHERE id = ?", local)!.d, 70002, "the UID links the local item to its eMASS display ID");
  assert.equal(storedImport(sid, id, u.id), null, "the stored import is used up");

  // The same export again: everything is already tracked here.
  const again = readEmassExport(sid, u, "poam.xlsx", data, noAp) as { id: number };
  assert.throws(() => applyFileImport(storedImport(sid, again.id, u.id)!, u, "fill"), /already tracked here/);
  assert.equal(count("SELECT 1 FROM poam_items WHERE system_id = ?", sid), 2);
});

test("a workbook that isn't an eMASS export is refused and nothing is stored", () => {
  const sid = system("EMASSFILE BAD"), u = user({ admin: true });
  const before = count("SELECT 1 FROM emass_file_imports");
  assert.throws(() => readEmassExport(sid, u, "x.xlsx", xlsx([{ name: "S", rows: [["Name", "Value"], ["a", "b"]] }]), noAp), /does not look like an eMASS/);
  assert.equal(count("SELECT 1 FROM emass_file_imports"), before);
});
