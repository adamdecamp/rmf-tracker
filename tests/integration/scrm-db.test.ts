// Supply chain records (SR-3/SR-6/SR-11): the supplier register, SBOM deletion and the prohibited-source findings,
// against a real database. Each change is scoped to its system and needs a supply chain role.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { system, user, role, count } from "./fixtures.ts";

const supplier = (o: Partial<{ name: string; criticality: string; result: string; last_assessed: string | null; attestation_artifact_id: number | null }> = {}) => ({
  name: "Acme Widgets", products: "Widgets", country: "US", criticality: "High", last_assessed: "2026-01-15", result: "Acceptable", attestation_artifact_id: null, notes: "", ...o,
});
const bom = (serial: string, supplierName: string) => Buffer.from(JSON.stringify({
  bomFormat: "CycloneDX", specVersion: "1.6", serialNumber: serial, version: 1,
  metadata: { timestamp: "2026-12-01T00:00:00Z", component: { name: "TEST app" } },
  components: [{ "bom-ref": "pkg:npm/cam@1.0.0", name: "cam-sdk", version: "1.0.0", supplier: { name: supplierName } }],
}));

test("suppliers: saved, edited and deleted only on their own system, by a supply chain role", async () => {
  const { saveSupplier, deleteSupplier, suppliers, supplierDue } = await import("../../src/lib/scrm.ts");
  const a = system("TEST scrm supplier A"), b = system("TEST scrm supplier B");
  const isso = user({ name: "scrm-isso" }), viewer = user({ name: "scrm-viewer" });
  role(isso, a, "ISSO"); role(isso, b, "ISSO"); role(viewer, a, "AO");

  assert.throws(() => saveSupplier(viewer, a, 0, supplier()), /system role/, "a role outside the supply chain roles can't save");
  assert.throws(() => saveSupplier(isso, a, 0, supplier({ name: "  " })), /Name the supplier/);
  assert.throws(() => saveSupplier(isso, a, 0, supplier({ criticality: "Extreme" })), /criticality/);
  assert.throws(() => saveSupplier(isso, a, 0, supplier({ result: "Fine" })), /assessment result/);
  assert.throws(() => saveSupplier(isso, a, 0, supplier({ last_assessed: null })), /assessment date/, "an assessed result needs its date");
  saveSupplier(isso, a, 0, supplier({ result: "Not assessed", last_assessed: null, name: "Unassessed Co" }));

  saveSupplier(isso, a, 0, supplier());
  const id = get<{ id: number }>("SELECT id FROM suppliers WHERE system_id = ? AND name = 'Acme Widgets'", a)!.id;
  assert.equal(supplierDue(suppliers(a).find((s) => s.id === id)!), "2027-01-15", "a High supplier is reassessed after 12 months");
  assert.equal(supplierDue({ criticality: "Low", last_assessed: "2026-01-31" }), "2029-01-31");
  assert.equal(supplierDue({ criticality: "High", last_assessed: null }), null);

  assert.throws(() => saveSupplier(isso, b, id, supplier({ name: "Renamed" })), /Supplier not found/, "another system's supplier can't be edited through B");
  assert.throws(() => deleteSupplier(isso, b, id), /Supplier not found/);
  assert.equal(get<{ name: string }>("SELECT name FROM suppliers WHERE id = ?", id)!.name, "Acme Widgets");

  saveSupplier(isso, a, id, supplier({ criticality: "Moderate" }));
  assert.equal(get<{ criticality: string }>("SELECT criticality FROM suppliers WHERE id = ?", id)!.criticality, "Moderate");
  assert.equal(count("SELECT 1 FROM suppliers WHERE system_id = ?", a), 2, "an edit doesn't add a row");

  // An attestation must be one of this system's artifacts; another system's is dropped.
  const other = Number(run("INSERT INTO artifacts(system_id, title, filename, stored_name, mime, size, sha256) VALUES (?, 'B attestation', 'a.pdf', 'x', 'application/pdf', 1, 'x')", b).lastInsertRowid);
  saveSupplier(isso, a, id, supplier({ attestation_artifact_id: other }));
  assert.equal(get<{ x: number | null }>("SELECT attestation_artifact_id AS x FROM suppliers WHERE id = ?", id)!.x, null);

  deleteSupplier(isso, a, id);
  assert.equal(count("SELECT 1 FROM suppliers WHERE id = ?", id), 0);
  assert.ok(count("SELECT 1 FROM audit_log WHERE action = 'Deleted supplier' AND system_id = ?", a) >= 1);
});

test("SBOMs: deleted only through their own system; the same file isn't imported twice", async () => {
  const { importSbom, deleteSbom } = await import("../../src/lib/scrm.ts");
  const a = system("TEST scrm sbom A"), b = system("TEST scrm sbom B");
  const u = user({ name: "scrm-sbom" });
  role(u, a, "ISSO"); role(u, b, "ISSO");
  const file = bom("urn:uuid:11111111-2222-3333-4444-555555555555", "Acme");
  const { id } = importSbom(u, a, "app.json", file, null);
  assert.throws(() => importSbom(u, a, "again.json", file, null), /already imported/);
  assert.throws(() => deleteSbom(u, b, id), /SBOM not found/, "B can't delete A's SBOM");
  assert.equal(count("SELECT 1 FROM sbom_documents WHERE id = ?", id), 1);
  deleteSbom(u, a, id);
  assert.equal(count("SELECT 1 FROM sbom_documents WHERE id = ?", id), 0);
  assert.equal(count("SELECT 1 FROM sbom_packages WHERE sbom_id = ?", id), 0, "its packages go with it");
});

test("prohibited sources are found in the inventory, SBOM suppliers and the supplier register, for that system only", async () => {
  const { importSbom, saveSupplier, prohibitedFindings } = await import("../../src/lib/scrm.ts");
  const { setSetting } = await import("../../src/lib/db.ts");
  setSetting("scrm_prohibited", "");
  const a = system("TEST scrm prohibited A"), b = system("TEST scrm prohibited B");
  const u = user({ name: "scrm-prohibited" });
  role(u, a, "ISSO"); role(u, b, "ISSO");
  run("INSERT INTO components(system_id, name, kind, vendor) VALUES (?, 'Lobby camera', 'Hardware', 'Hikvision')", a);
  run("INSERT INTO components(system_id, name, kind, vendor) VALUES (?, 'Seized phone', 'Hardware', 'Huawei')", b);
  run("INSERT INTO components(system_id, name, kind, vendor) VALUES (?, 'Zterm console', 'Software', 'Zterm Inc')", a);
  importSbom(u, a, "cam.json", bom("urn:uuid:99999999-2222-3333-4444-555555555555", "Dahua Technology"), null);
  saveSupplier(u, a, 0, supplier({ name: "Kaspersky Lab" }));

  const f = prohibitedFindings(a);
  assert.deepEqual(f.map((x) => [x.where, x.match.name]).sort(), [["Inventory", "Hikvision"], ["SBOM TEST app", "Dahua"], ["Supplier register", "Kaspersky"]]);
  assert.ok(!f.some((x) => x.match.name === "Huawei"), "another system's inventory isn't listed");
  assert.ok(!f.some((x) => /Zterm/.test(x.what)), "a whole-word match: Zterm isn't ZTE");
});
