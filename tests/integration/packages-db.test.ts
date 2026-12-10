// Searching every system's SBOMs and software inventory for a package: only active systems the user can see, matched
// exactly after the broad SQL filter, and judged against the affected version range.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { findPackages } from "../../src/lib/packages.ts";
import { user, system, role } from "./fixtures.ts";

const sbom = (sid: number, pkgs: { name: string; version: string; purl?: string }[], created = new Date().toISOString().slice(0, 10)) => {
  const d = Number(run("INSERT INTO sbom_documents(system_id, filename, sha256, format, created) VALUES (?, 'TEST.json', ?, 'CycloneDX', ?)", sid, `sha-${sid}-${Math.random()}`, created).lastInsertRowid);
  for (const p of pkgs) run("INSERT INTO sbom_packages(sbom_id, name, version, purl) VALUES (?,?,?,?)", d, p.name, p.version, p.purl ?? "");
  return d;
};
const software = (sid: number, vendor: string, name: string, version: string) =>
  run("INSERT INTO components(system_id, name, kind, vendor, version) VALUES (?, ?, 'Software', ?, ?)", sid, name, vendor, version);

const a = system("PKG Alpha"), b = system("PKG Bravo"), gone = system("PKG Gone"), hidden = system("PKG Hidden");
run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
sbom(a, [{ name: "lodash", version: "4.17.20", purl: "pkg:npm/lodash@4.17.20" }, { name: "lodash.merge", version: "4.6.2", purl: "pkg:npm/lodash.merge@4.6.2" }]);
sbom(b, [{ name: "lodash", version: "4.17.21", purl: "pkg:npm/lodash@4.17.21" }], "2020-01-01");
software(b, "OpenJS", "lodash", "");
sbom(gone, [{ name: "lodash", version: "4.17.15", purl: "pkg:npm/lodash@4.17.15" }]);
sbom(hidden, [{ name: "lodash", version: "4.17.10", purl: "pkg:npm/lodash@4.17.10" }]);
const viewer = user();
role(viewer, a, "ISSO"); role(viewer, b, "ISSO"); role(viewer, gone, "ISSO");

test("a purl search finds the package exactly, in visible active systems only, and judges its range", () => {
  const r = findPackages(viewer, "pkg:npm/lodash", "< 4.17.21");
  assert.equal(r.error, undefined);
  assert.equal(r.searched, 2, "the decommissioned and the unseen systems aren't searched");
  const sbomHits = r.hits.filter((h) => h.source === "SBOM");
  assert.deepEqual(sbomHits.map((h) => `${h.system_id}:${h.version}:${h.affected}`).sort(), [`${a}:4.17.20:true`, `${b}:4.17.21:false`].sort(), "lodash.merge isn't lodash");
  assert.equal(r.affectedSystems, 1);
  assert.equal(r.hits[0].affected, true, "affected results come first");
  assert.equal(r.staleSbomHits, 1, "the 2020 SBOM is called out as old");
  const inv = r.hits.find((h) => h.source === "Inventory")!;
  assert.equal(inv.system_id, b);
  assert.equal(inv.affected, null, "an inventory item with no version can't be placed");
  assert.equal(r.unknownVersions, 1);
});

test("the version in the purl is the range when none is given", () => {
  const r = findPackages(viewer, "pkg:npm/lodash@4.17.20", "");
  assert.equal(r.hits.find((h) => h.system_id === a && h.source === "SBOM")!.affected, true);
  assert.equal(r.hits.find((h) => h.system_id === b && h.source === "SBOM")!.affected, false);
});

test("a name search matches the name exactly unless asked to match within names", () => {
  assert.deepEqual(findPackages(viewer, "lodash", "").hits.filter((h) => h.source === "SBOM").map((h) => h.name).sort(), ["lodash", "lodash"]);
  assert.ok(findPackages(viewer, "lodash", "", true).hits.some((h) => h.name === "lodash.merge"));
});

test("an administrator sees every active system; someone with no roles sees none", () => {
  const admin = user({ admin: true });
  const r = findPackages(admin, "pkg:npm/lodash", "");
  assert.ok(r.hits.some((h) => h.system_id === hidden));
  assert.ok(!r.hits.some((h) => h.system_id === gone));
  const nobody = findPackages(user(), "pkg:npm/lodash", "");
  assert.equal(nobody.searched, 0);
  assert.equal(nobody.hits.length, 0);
});

test("software components without an SBOM are reported as gaps", () => {
  const r = findPackages(viewer, "", "");
  assert.deepEqual(r.gaps.map((g) => [g.system_id, g.uncovered]), [[b, 1]]);
  assert.equal(r.hits.length, 0, "no query, no results");
});
