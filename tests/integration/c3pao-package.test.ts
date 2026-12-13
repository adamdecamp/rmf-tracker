// The C3PAO evidence package: one ZIP with the plan, scope, results, hash list, process and the linked evidence.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { run, setSetting, UPLOAD_DIR } from "../../src/lib/db.ts";
import { unzipAll } from "../../src/lib/backup-crypto-core.ts";
import { user, system, role } from "./fixtures.ts";

test("the package holds the plan, scope, results, hash list and every linked artifact, with checksums that verify", async () => {
  const { fwAssessment, reqs } = await import("../../src/lib/frameworks.ts");
  const { c3paoPackage } = await import("../../src/lib/c3pao-package.ts");
  setSetting("classification_banner", "CUI");
  const issm = user(), sys = system("TEST package sys");
  role(issm, sys, "ISSM");
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const body = Buffer.from("TEST policy text");
  fs.writeFileSync(path.join(UPLOAD_DIR, "pkg-test.txt"), body);
  const sha = crypto.createHash("sha256").update(body).digest("hex");
  const art = Number(run("INSERT INTO artifacts(system_id, title, category, filename, stored_name, mime, size, sha256) VALUES (?, 'TEST policy', 'Policy', 'policy v1.txt', 'pkg-test.txt', 'text/plain', ?, ?)", sys, body.length, sha).lastInsertRowid);
  const unlinked = Number(run("INSERT INTO artifacts(system_id, title, category, filename, stored_name, mime, size, sha256) VALUES (?, 'TEST other', 'Other', 'other.txt', 'nope.txt', 'text/plain', 1, '00')", sys).lastInsertRowid);
  const aid = Number(run("INSERT INTO fw_assessments(system_id, target, name, scope, created_by) VALUES (?, 'cmmc-l2-c3pao', 'TEST package', 'TEST enclave', ?)", sys, issm.id).lastInsertRowid);
  run("INSERT INTO fw_results(assessment_id, req_id, result, artifact_ids) VALUES (?,?, 'MET', ?)", aid, reqs("l2")[0].id, JSON.stringify([art]));
  run("INSERT INTO fw_cap(assessment_id, key, done_on, owner) VALUES (?, 'kickoff', '2026-11-01', 'TEST lead')", aid);

  const p = c3paoPackage(issm, fwAssessment(aid)!);
  const files = new Map(unzipAll(p.body).map((f) => [f.name, f.data]));
  for (const f of ["README.txt", "manifest.json", "SHA256SUMS.txt", "ssp/working-plan.html", "scope/assets.csv", "scope/service-providers.csv", "results/results.csv", "results/objectives.csv", "results/artifacts.csv", "results/assessment-process.csv", `evidence/${art}-policy_v1.txt`])
    assert.ok(files.has(f), f);
  assert.ok(![...files.keys()].some((f) => f.startsWith(`evidence/${unlinked}-`)), "only linked evidence");
  assert.equal(files.get(`evidence/${art}-policy_v1.txt`)!.toString(), "TEST policy text");
  assert.match(files.get("results/artifacts.csv")!.toString(), new RegExp(`${sha},SHA-256`));
  assert.match(files.get("results/assessment-process.csv")!.toString(), /Kickoff meeting,,2026-11-01,TEST lead/);
  assert.match(files.get("results/results.csv")!.toString(), /^\uFEFFCUI\r\n/, "classification banner on each CSV");
  // The offline workbook: the requirements with their results, and the evidence linked to each by its path in the package.
  const wb = files.get("assess/offline-workbook.html")!.toString();
  const data = JSON.parse(wb.match(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/)![1]);
  assert.equal(data.reqs.length, reqs("l2").length);
  assert.deepEqual([data.reqs[0].result, data.reqs[0].evidence], ["MET", [{ title: "TEST policy", path: `evidence/${art}-policy_v1.txt` }]]);
  assert.match(wb, /<div class="banner">CUI<\/div>/);
  assert.match(files.get("README.txt")!.toString(), /No system security plan is published/);
  // Every file but SHA256SUMS.txt itself is listed with the right hash.
  const sums = files.get("SHA256SUMS.txt")!.toString().trim().split("\n").map((l) => l.split("  "));
  assert.equal(sums.length, files.size - 1);
  for (const [h, f] of sums) assert.equal(crypto.createHash("sha256").update(files.get(f)!).digest("hex"), h, f);
  setSetting("classification_banner", "");
});
