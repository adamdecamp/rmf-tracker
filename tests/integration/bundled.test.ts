import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { bundledProfiles, bundledReferences, loadBundled, profileReqs, saveLibControl } from "../../src/lib/profiles.ts";
import { suggestionsFor } from "../../src/lib/map-suggest.ts";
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

test("CSF 2.0 suggestions include NIST's informative references to SP 800-53, matched to controls that cite them", () => {
  const admin = user({ admin: true });
  assert.equal(bundledReferences()[0].intact, true); assert.equal(bundledReferences()[0].pairs.length, 740);
  const pid = get<{ id: number }>("SELECT id FROM profiles WHERE family = 'nist-csf' AND edition = '2.0'")?.id ?? loadBundled(admin, "nist-csf", "2.0").id;
  saveLibControl(admin, null, { ref: "TEST-REF-1", title: "TEST mission statement", statement: "TEST: implements PM-11.", owner_id: null, status: "Active" });
  const cid = get<{ id: number }>("SELECT id FROM lib_controls WHERE ref = 'TEST-REF-1'")!.id;
  const s = suggestionsFor(pid).filter((x) => x.control_id === cid && x.source === "Reference mapping");
  assert.ok(s.some((x) => x.req_ref === "GV.OC-01"), "NIST lists PM-11 for GV.OC-01");
  assert.ok(s.every((x) => x.relation === "Supporting" && /NIST's CSF 2.0 informative references lists SP 800-53 PM-11/.test(x.basis)));
});
