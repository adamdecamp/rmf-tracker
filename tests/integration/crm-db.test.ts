// A customer responsibility matrix (CRM) end to end: an upload is held for its uploader on its system only, applying it
// sets inherited and shared controls to the provider with the customer's part kept, and the upload is used once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

run("INSERT OR IGNORE INTO control_families(id, title) VALUES ('zc', 'CRM Test')");
for (const n of [1, 2, 3, 4]) run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', 'zc', ?, 'TEST', ?)", `zc-${n}`, `ZC-${n}`, `zc-0${n}`);

const csv = Buffer.from([
  "Control ID,Can Be Inherited from CSP,Specific Inheritance and Customer Agency/CSP Responsibilities",
  "ZC-1,Yes,",
  "ZC-2,Partial,Customer configures its own tenant settings.",
  "ZC-3,No,Customer writes its own procedure.",
  "ZC-4,Yes,",
].join("\n"));

test("CRM upload, apply and single use", async () => {
  const { readCrmUpload, storedCrm, applyCrm } = await import("../../src/lib/crm.ts");
  const s = system("TEST crm system"), other = system("TEST crm other");
  const isso = user({ name: "crm-isso" }), peer = user({ name: "crm-peer" }), viewer = user({ name: "crm-viewer" });
  role(isso, s, "ISSO"); role(peer, s, "ISSO"); role(viewer, s, "VIEW"); role(isso, other, "ISSO");
  for (const id of ["zc-1", "zc-2", "zc-3"]) run("INSERT INTO system_controls(system_id, control_id, included) VALUES (?, ?, 1)", s, id); // zc-4 not selected

  assert.throws(() => readCrmUpload(viewer, s, "crm.csv", csv), /need the SO, ISSM, ISSO/, "a read-only role can't upload");
  const fid = readCrmUpload(isso, s, "crm.csv", csv);
  assert.equal(storedCrm(s, fid, peer.id), null, "another person's upload isn't theirs to apply");
  assert.equal(storedCrm(other, fid, isso.id), null, "nor on another system");
  const imp = storedCrm(s, fid, isso.id)!;
  assert.ok(imp);

  assert.throws(() => applyCrm(isso, s, imp, { id: null, name: " ", authorization: "" }), /Name the cloud service provider/);
  const r = applyCrm(isso, s, imp, { id: null, name: "TEST Cloud", authorization: "FedRAMP High" });
  const row = (id: string) => ({ ...get<{ control_type: string; provider_id: number | null; customer_responsibility: string }>("SELECT control_type, provider_id, customer_responsibility FROM system_controls WHERE system_id = ? AND control_id = ?", s, id) });
  assert.equal(row("zc-1").provider_id, r.pid);
  assert.equal(row("zc-1").control_type, "Common");
  assert.equal(row("zc-2").provider_id, r.pid);
  assert.equal(row("zc-2").control_type, "Hybrid");
  assert.match(row("zc-2").customer_responsibility ?? "", /tenant settings/);
  assert.equal(row("zc-3").provider_id, null, "the customer's own control has no provider");
  assert.equal(get("SELECT 1 AS x FROM system_controls WHERE system_id = ? AND control_id = 'zc-4'", s), undefined, "a control that isn't selected isn't added");
  assert.equal(get<{ name: string; crm_filename: string }>("SELECT name, crm_filename FROM external_providers WHERE id = ?", r.pid)!.crm_filename, "crm.csv");
  assert.equal(storedCrm(s, fid, isso.id), null, "the upload is used once");

  // A provider of another system can't be named.
  const fid2 = readCrmUpload(isso, other, "crm.csv", csv);
  assert.throws(() => applyCrm(isso, other, storedCrm(other, fid2, isso.id)!, { id: r.pid, name: "", authorization: "" }), /Provider not found/);
});
