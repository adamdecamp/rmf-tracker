// The Scans and STIGs tab uploads (shared with the API): who may import, which files are accepted, duplicates,
// and the RMF task they start.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { importScanUploads, importStigUploads } from "../../src/lib/uploads.ts";
import { makeCkl, makeZip } from "../stig/fixtures.ts";
import { count, role, system, user } from "./fixtures.ts";

const CSV = `Plugin,Plugin Name,Family,Severity,IP Address,Protocol,Port,Exploit?,DNS Name,NetBIOS Name,Plugin Text,Synopsis,Solution,STIG Severity,CVSS V3 Base Score,CVE,Cross References,First Discovered,Last Observed,Check Type
"19506","Nessus Scan Information","Settings","Info","10.0.0.5","TCP","0","No","web01.example.test","WEB01","Credentialed checks : yes","","","","","","","Nov 1, 2026 08:00:00 EST","Nov 20, 2026 09:30:00 EST","remote"
"990002","Windows Security Update","Windows : Microsoft Bulletins","Critical","10.0.0.5","TCP","445","Yes","web01.example.test","WEB01","KB missing","Patch","Apply patch","I","9.8","CVE-2026-1111","","Nov 3, 2026 08:00:00 EST","Nov 20, 2026 09:30:00 EST","local"
`;
const file = (name: string, text: string) => ({ name, data: Buffer.from(text) });
const task = (sys: number, id: string) => get<{ status: string }>("SELECT status FROM task_status WHERE system_id = ? AND task_id = ?", sys, id)?.status ?? "Not Started";

test("scan uploads: role, file types, duplicates and the M-2 task", () => {
  const sys = system("TEST scan uploads");
  const isso = user({ name: "isso" }), ao = user({ name: "ao" });
  role(isso, sys, "ISSO"); role(ao, sys, "AO");
  assert.throws(() => importScanUploads(ao, sys, [file("acas.csv", CSV)], false), /import vulnerability scans/);
  assert.throws(() => importScanUploads(isso, sys, [], false), /Choose \.nessus/);
  assert.throws(() => importScanUploads(isso, sys, [file("notes.txt", "hello")], false), /only \.nessus, \.zip and \.csv/);
  assert.throws(() => importScanUploads(isso, sys, [file("bad.csv", "Name,Value\na,b")], false), /bad\.csv: Not a vulnerability export/);
  assert.equal(count("SELECT 1 FROM scan_imports WHERE system_id = ?", sys), 0, "refused uploads store nothing");
  assert.equal(task(sys, "M-2"), "Not Started");

  const r = importScanUploads(isso, sys, [file("acas.csv", CSV)], false, "test");
  assert.match(r.message, /Imported 1 scan file\(s\): 1 host\(s\), 1 vulnerability finding\(s\)/);
  assert.equal(task(sys, "M-2"), "In Progress");
  const again = importScanUploads(isso, sys, [file("acas-copy.csv", CSV)], false);
  assert.match(again.message, /Imported 0 scan file\(s\).*1 already imported/);
  assert.equal(count("SELECT 1 FROM audit_log WHERE action = 'Imported vulnerability scans' AND system_id = ?", sys), 2);
});

test("STIG uploads: role, file types, zips, duplicates and the I-2 task only for something new", () => {
  const sys = system("TEST stig uploads");
  const isso = user({ name: "isso" }), sca = user({ name: "sca" }), ao = user({ name: "ao" });
  role(isso, sys, "ISSO"); role(sca, sys, "SCA"); role(ao, sys, "AO");
  const ckl = { name: "web01.ckl", data: Buffer.from(makeCkl("web01")) };
  assert.throws(() => importStigUploads(ao, sys, [ckl], false), /import STIG checklists/);
  assert.throws(() => importStigUploads(isso, sys, [], false), /Choose \.ckl/);
  assert.throws(() => importStigUploads(isso, sys, [file("web01.xml", "<x/>")], false), /only \.ckl, \.cklb and \.zip/);

  const first = importStigUploads(sca, sys, [ckl, { name: "more.zip", data: makeZip([{ name: "db01.ckl", data: Buffer.from(makeCkl("db01")) }]) }], false);
  assert.match(first.message, /Imported 2 checklist\(s\) from 2 file\(s\)\. 6 open findings\./);
  assert.equal(task(sys, "I-2"), "In Progress");

  // Only duplicates: nothing new, so a task someone reset isn't started again.
  run("DELETE FROM task_status WHERE system_id = ? AND task_id = 'I-2'", sys);
  const dup = importStigUploads(isso, sys, [ckl], false);
  assert.match(dup.message, /Imported 0 checklist\(s\).*1 already imported/);
  assert.equal(task(sys, "I-2"), "Not Started");
});
