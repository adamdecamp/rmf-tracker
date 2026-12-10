// A new version of an SBOM (same serial number) replaces the old one. POA&M items opened for its vulnerabilities stay linked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, get } from "../../src/lib/db.ts";
import { system, user, role, count } from "./fixtures.ts";

const bom = (version: number, vulns: string[]) => Buffer.from(JSON.stringify({
  bomFormat: "CycloneDX", specVersion: "1.6", serialNumber: "urn:uuid:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", version,
  metadata: { timestamp: "2026-12-01T00:00:00Z", component: { name: "TEST app" } },
  components: [{ "bom-ref": "pkg:npm/lodash@4.17.20", name: "lodash", version: "4.17.20", purl: "pkg:npm/lodash@4.17.20" }],
  vulnerabilities: vulns.map((id) => ({ id, ratings: [{ severity: "high" }], analysis: { state: "exploitable" }, affects: [{ ref: "pkg:npm/lodash@4.17.20" }] })),
}));

test("re-importing a newer version of an SBOM keeps its vulnerabilities' POA&M items", async () => {
  const { importSbom, vulnPoam } = await import("../../src/lib/scrm.ts");
  const s = system("TEST sbom replace"), u = user({ name: "sbom-replace" });
  role(u, s, "ISSO");
  importSbom(u, s, "v1.json", bom(1, ["CVE-2026-0001", "CVE-2026-0002"]), null);
  const v1 = get<{ id: number }>("SELECT v.id FROM sbom_vulns v JOIN sbom_documents d ON d.id = v.sbom_id WHERE d.system_id = ? AND v.vuln_id = 'CVE-2026-0001'", s)!.id;
  const pid = vulnPoam(u, s, "rev5", v1);

  const r = importSbom(u, s, "v2.json", bom(2, ["CVE-2026-0001", "CVE-2026-0003"]), null);
  assert.equal(r.replaced, 1);
  assert.equal(count("SELECT 1 FROM sbom_documents WHERE system_id = ?", s), 1, "the old version is replaced");
  const now = all<{ vuln_id: string; poam_id: number | null }>("SELECT v.vuln_id, v.poam_id FROM sbom_vulns v JOIN sbom_documents d ON d.id = v.sbom_id WHERE d.system_id = ? ORDER BY v.vuln_id", s);
  assert.deepEqual(now.map((x) => [x.vuln_id, x.poam_id]), [["CVE-2026-0001", pid], ["CVE-2026-0003", null]], "the tracked vulnerability keeps its item; a new one has none");
  const again = get<{ id: number }>("SELECT v.id FROM sbom_vulns v JOIN sbom_documents d ON d.id = v.sbom_id WHERE d.system_id = ? AND v.vuln_id = 'CVE-2026-0001'", s)!.id;
  assert.throws(() => vulnPoam(u, s, "rev5", again), /already tracks it/, "no second item for the same vulnerability");
});
