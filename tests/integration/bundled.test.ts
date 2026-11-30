import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { bundledProfiles, loadBundled, profileReqs } from "../../src/lib/profiles.ts";
import { user } from "./fixtures.ts";

test("bundled profiles load through the ordinary import, once, by administrators only", () => {
  const admin = user({ admin: true }), viewer = user();
  const b = bundledProfiles();
  assert.deepEqual(b.map((x) => [x.family, x.edition, x.intact]), [["nist-csf", "2.0", true], ["owasp-asvs", "5.0.0", true]]);
  assert.throws(() => loadBundled(viewer, "nist-csf", "2.0"), /Only an administrator/);
  const r = loadBundled(admin, "nist-csf", "2.0");
  assert.equal(profileReqs(r.id).filter((x) => x.kind === "Requirement").length, 106);
  const p = get<{ content: string; source: string; license_note: string; file_sha256: string }>("SELECT content, source, license_note, file_sha256 FROM profiles WHERE id = ?", r.id)!;
  assert.equal(p.content, "Openly licensed"); assert.match(p.source, /^Bundled with RAMP\. NIST CPRT export/); assert.equal(p.file_sha256, b[0].sha256);
  assert.throws(() => loadBundled(admin, "nist-csf", "2.0"), /already in the library/);
  assert.throws(() => loadBundled(admin, "pci-dss", "4.0.1"), /isn't bundled/);
  assert.equal(profileReqs(loadBundled(admin, "owasp-asvs", "5.0.0").id).filter((x) => x.kind === "Requirement").length, 345);
});
