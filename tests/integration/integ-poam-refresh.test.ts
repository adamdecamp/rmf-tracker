// Raising POA&M items from integration findings: a refresh updates the item but never lowers its severity.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { raisePoams } from "../../src/lib/integ-poam.ts";
import { role, system, user } from "./fixtures.ts";

const finding = (sys: number, key: string, severity: string) =>
  Number(run("INSERT INTO integ_findings(type, fkey, title, first_seen, status, system_id, severity) VALUES ('vulnerability', ?, 'TEST vuln', '2026-01-01 00:00:00', 'Open', ?, ?)", key, sys, severity).lastInsertRowid);
const poam = (fid: number) => get<{ id: number; severity: string; weakness: string }>("SELECT p.id, p.severity, p.weakness FROM poam_items p JOIN integ_findings f ON f.poam_id = p.id WHERE f.id = ?", fid)!;

test("a refresh raises the severity with the finding but never lowers it", () => {
  const sys = system("TEST integ poam refresh");
  const isso = user({ name: "isso" }); role(isso, sys, "ISSO");
  const fid = finding(sys, "TEST-refresh-1", "medium");
  assert.deepEqual(raisePoams(isso, sys, [fid]), { made: 1, refreshed: 0, skipped: [] });
  assert.equal(poam(fid).severity, "Moderate");

  run("UPDATE integ_findings SET severity = 'critical' WHERE id = ?", fid);
  assert.equal(raisePoams(isso, sys, [fid]).refreshed, 1);
  assert.equal(poam(fid).severity, "High", "raised with the finding");

  run("UPDATE integ_findings SET severity = 'low' WHERE id = ?", fid);
  raisePoams(isso, sys, [fid]);
  assert.equal(poam(fid).severity, "High", "a lower scan result doesn't lower the item");

  run("UPDATE poam_items SET severity = 'Very High' WHERE id = ?", poam(fid).id);
  run("UPDATE integ_findings SET severity = 'high' WHERE id = ?", fid);
  raisePoams(isso, sys, [fid]);
  assert.equal(poam(fid).severity, "Very High", "a severity a person raised stays");
});

test("findings on another system are skipped", () => {
  const a = system("TEST integ poam A"), b = system("TEST integ poam B");
  const isso = user({ name: "isso" }); role(isso, a, "ISSO");
  const fid = finding(b, "TEST-refresh-2", "high");
  assert.deepEqual(raisePoams(isso, a, [fid]).skipped, [`#${fid}: on another system`]);
});
