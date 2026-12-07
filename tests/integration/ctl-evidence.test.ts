// Evidence behind Satisfied controls: linked artifacts (current, past review, superseded) and the latest result's evidence.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { getSystem } from "../../src/lib/systems.ts";
import { system } from "./fixtures.ts";

test("Satisfied controls without current evidence reach posture, readiness and the controls CSV", async () => {
  const { ctlEvidencePicture, ctlEvidenceGapCount } = await import("../../src/lib/ctl-evidence.ts");
  const { posture } = await import("../../src/lib/conmon.ts");
  const { facts, checks } = await import("../../src/lib/readiness.ts");
  const { controlsCsv } = await import("../../src/lib/oscal.ts");
  const sid = system("TEST evidence"), ccp = system("TEST evidence CCP");
  const ids = ["ac-17", "au-12", "cm-7", "ia-8", "sc-8", "sc-13"];
  ids.forEach((c, i) => run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', ?, ?, 'TEST control', ?)", c, c.slice(0, 2), c.toUpperCase(), `zz-ev-${i}`));
  const ctl = (c: string, assess = "Satisfied", type = "System-Specific") => run("INSERT INTO system_controls(system_id, control_id, control_type, inherited_from, impl_status, assess_status) VALUES (?, ?, ?, ?, 'Implemented', ?)", sid, c, type, type === "Common" ? ccp : null, assess);
  ctl("ac-17"); ctl("au-12"); ctl("cm-7"); ctl("ia-8"); ctl("sc-8", "Other Than Satisfied"); ctl("sc-13", "Satisfied", "Common");
  const art = (c: string, expires: string | null, superseded = false) => run("INSERT INTO artifacts(system_id, control_id, title, filename, stored_name, mime, size, sha256, expires_at, superseded_at) VALUES (?, ?, 'TEST', 'x.pdf', 'x', 'application/pdf', 1, 'x', ?, ?)", sid, c, expires, superseded ? "2026-01-01" : null);
  art("au-12", "2099-01-01");                       // current
  art("cm-7", "2020-01-01");                        // past review only
  art("ia-8", "2099-01-01", true);                  // superseded only: doesn't count
  const a = Number(run("INSERT INTO assessments(system_id, name, status) VALUES (?, 'TEST', 'Complete')", sid).lastInsertRowid);
  run("INSERT INTO assessment_results(assessment_id, control_id, result, evidence) VALUES (?, 'ac-17', 'Satisfied', 'Examined the VPN configuration export')", a);

  const p = ctlEvidencePicture(sid);
  assert.equal(p.satisfied, 4, "the failing control and the inherited one are left out");
  assert.deepEqual(p.gaps.map((g) => [g.label, g.gap]), [["CM-7", "Evidence review overdue"], ["IA-8", "No evidence"]]);
  assert.equal(ctlEvidenceGapCount(sid), 2, "the SQL count agrees with the picture");
  assert.equal(posture(sid).evidenceGaps, 2);
  const c = new Map(checks(facts(sid)).map((x) => [x.id, x])).get("control-evidence")!;
  assert.deepEqual([c.status, c.required, c.path], ["warn", false, "controls?evidence=gap"]);
  const lines = controlsCsv(getSystem(sid)!).split(/\r?\n/);
  assert.match(lines[0], /,Evidence$/);
  // A later result with no evidence replaces the earlier one's: AC-17 now has none; the count follows the picture.
  const a2 = Number(run("INSERT INTO assessments(system_id, name, status) VALUES (?, 'TEST 2', 'Complete')", sid).lastInsertRowid);
  run("INSERT INTO assessment_results(assessment_id, control_id, result, evidence, assessed_at) VALUES (?, 'ac-17', 'Satisfied', '  ', datetime('now', '+1 minute'))", a2);
  assert.deepEqual(ctlEvidencePicture(sid).gaps.map((g) => g.label), ["AC-17", "CM-7", "IA-8"]);
  assert.equal(ctlEvidenceGapCount(sid), 3);
  run("DELETE FROM assessment_results WHERE assessment_id = ?", a2);
  const ev = (label: string) => lines.find((l) => l.startsWith(`${label},`))!.split(",").at(-1);
  assert.deepEqual(["AC-17", "AU-12", "CM-7", "IA-8", "SC-8"].map(ev), ["Current", "Current", "Evidence review overdue", "No evidence", ""]);
});
