import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { updateArtifact, reviewArtifact, supersede, versions, artifactsFor, artifactById, artifactChoices } from "../../src/lib/artifacts.ts";
import { user, system, role } from "./fixtures.ts";

const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
let seq = 0;
const artifact = (sys: number, title: string, category = "Policy") => Number(run(
  "INSERT INTO artifacts(system_id, title, category, filename, stored_name, mime, size, sha256) VALUES (?,?,?,?,?,?,?,?)",
  sys, title, category, `${title}.pdf`, `stored-${++seq}`, "application/pdf", 10, `sha-${seq}`).lastInsertRowid);

test("artifacts: edits and reviews need an editor or SCA, stay on their system, and reject bad input", () => {
  const isso = user(), viewer = user();
  const sys = system("TEST artifact system"), other = system("TEST artifact other system");
  role(isso, sys, "ISSO"); role(isso, other, "ISSO"); role(viewer, sys, "VIEW");
  const id = artifact(sys, "TEST policy");
  const x = { title: "TEST access policy", category: "Policy", control_id: null, expires_at: day(30) };
  assert.throws(() => updateArtifact(viewer, sys, id, x), /edit artifacts/);
  assert.throws(() => updateArtifact(isso, other, id, x), /not found/);
  assert.throws(() => updateArtifact(isso, sys, id, { ...x, title: " " }), /title/);
  assert.throws(() => updateArtifact(isso, sys, id, { ...x, category: "Poetry" }), /category/);
  assert.throws(() => updateArtifact(isso, sys, id, { ...x, expires_at: day(-1) }), /in the past/);
  assert.throws(() => updateArtifact(isso, sys, id, { ...x, control_id: "ac-2" }), /not selected/);
  updateArtifact(isso, sys, id, x);
  assert.equal(artifactById(sys, id)!.title, "TEST access policy");
  // A review moves the next review date on the category's cycle, or the months given.
  assert.throws(() => reviewArtifact(isso, sys, id, 0), /1 to 60 months/);
  assert.throws(() => reviewArtifact(isso, other, id, null), /not found/);
  const next = reviewArtifact(isso, sys, id, null);
  assert.ok(next && next > day(300) && next < day(370), `policies are reviewed yearly, got ${next}`);
  assert.ok(artifactById(sys, id)!.reviewed_at);
});

test("artifact versions: a new version replaces the old one, keeps its links, and the old one can no longer be edited", () => {
  const isso = user();
  const sys = system("TEST artifact version system");
  role(isso, sys, "ISSO");
  const v1 = artifact(sys, "TEST plan v1", "Contingency Plan");
  const poam = Number(run("INSERT INTO poam_items(system_id, weakness) VALUES (?, 'TEST weakness')", sys).lastInsertRowid);
  run("UPDATE artifacts SET poam_id = ? WHERE id = ?", poam, v1);
  const v2 = artifact(sys, "TEST plan v2", "Contingency Plan");
  supersede(isso, sys, v1, v2);
  const v3 = artifact(sys, "TEST plan v3", "Contingency Plan");
  supersede(isso, sys, v2, v3);
  assert.deepEqual(artifactsFor(sys).map((a) => a.id), [v3]);
  assert.equal(artifactById(sys, v3)!.poam_id, poam, "links carry to the new version");
  assert.deepEqual(versions(sys, v1).map((a) => a.id), [v3, v2, v1]);
  assert.throws(() => updateArtifact(isso, sys, v1, { title: "TEST", category: "Contingency Plan", control_id: null, expires_at: null }), /superseded/);
  assert.throws(() => reviewArtifact(isso, sys, v2, null), /superseded/);
  // The picker offers current documents, plus an older one a record still links.
  const choices = JSON.stringify(artifactChoices(sys, [v1]));
  assert.ok(choices.includes("TEST plan v3") && choices.includes("TEST plan v1") && !choices.includes("TEST plan v2"));
});
