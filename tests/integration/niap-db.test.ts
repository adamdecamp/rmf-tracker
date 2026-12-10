// IA and IA-enabled products (NIAP, CNSSP 11): recording a component as one, updating, importing and removing, with
// the role and system rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { user, system, role } from "./fixtures.ts";
import type { IaProduct } from "../../src/lib/niap-core.ts";

const comp = (sid: number, name: string, kind = "Hardware") => Number(run("INSERT INTO components(system_id, name, kind) VALUES (?, ?, ?)", sid, name, kind).lastInsertRowid);
const blank: Omit<IaProduct, "component_id"> = { role: "IA product", technology: "", niap: "", pcl_id: "", pp: "", maintenance_date: null, waiver: "", waiver_expires: null, notes: "" };

test("recording, updating and removing an IA product", async () => {
  const { saveIaProduct, removeIaProduct, iaProducts, iaPicture } = await import("../../src/lib/niap.ts");
  const isso = user(), viewer = user();
  const sid = system("TEST niap"), other = system("TEST niap other");
  role(isso, sid, "ISSO"); role(viewer, sid, "VIEW"); role(isso, other, "ISSO");
  const fw = comp(sid, "TEST Firewall"), elsewhere = comp(other, "TEST Elsewhere");

  assert.throws(() => saveIaProduct(viewer, sid, { ...blank, component_id: fw }), /need the SO, ISSM, ISSO/);
  assert.throws(() => saveIaProduct(isso, sid, { ...blank, component_id: elsewhere }), /this system's inventory/);
  assert.throws(() => saveIaProduct(isso, sid, { ...blank, component_id: fw, role: "Gadget" }), /IA product or an IA-enabled/);
  assert.throws(() => saveIaProduct(isso, sid, { ...blank, component_id: fw, niap: "Maybe" }), /NIAP status/);
  assert.throws(() => saveIaProduct(isso, sid, { ...blank, component_id: fw, maintenance_date: "soon" }), /isn't a date/);

  assert.equal(saveIaProduct(isso, sid, { ...blank, component_id: fw, niap: "Evaluated", pcl_id: " VID11111 ", technology: "Firewall" }), "TEST Firewall");
  saveIaProduct(isso, sid, { ...blank, component_id: fw, role: "IA-enabled product", niap: "In evaluation", pcl_id: "VID22222" });
  const [p] = iaProducts(sid);
  assert.deepEqual([p.role, p.niap, p.pcl_id, p.name], ["IA-enabled product", "In evaluation", "VID22222", "TEST Firewall"], "saving again updates the one record");
  assert.equal(iaPicture(sid).list.length, 1);
  assert.equal(get<{ n: number }>("SELECT COUNT(*) n FROM audit_log WHERE action IN ('Recorded IA product','Updated IA product') AND system_id = ?", sid)!.n, 2);

  assert.throws(() => removeIaProduct(isso, other, fw), /isn't listed/, "removed only through its own system");
  assert.equal(removeIaProduct(isso, sid, fw), "TEST Firewall");
  assert.equal(iaProducts(sid).length, 0);
});

test("importing a sheet: listed products keep what the file has no column for", async () => {
  const { saveIaProduct, importIaProducts, iaProducts } = await import("../../src/lib/niap.ts");
  const isso = user(), sid = system("TEST niap import");
  role(isso, sid, "ISSO");
  const vpn = comp(sid, "TEST VPN"); comp(sid, "TEST Router"); comp(sid, "TEST Service", "Service");
  saveIaProduct(isso, sid, { ...blank, component_id: vpn, niap: "Evaluated", pcl_id: "VID33333", notes: "TEST keep me" });

  const csv = Buffer.from("Component,NIAP Status,PCL\nTEST VPN,In evaluation,VID44444\ntest router,Evaluated,VID55555\nTEST Service,Evaluated,\nTEST Unknown,Evaluated,\n");
  const r = importIaProducts(isso, sid, { name: "ia.csv", data: csv });
  assert.deepEqual([r.added, r.updated], [1, 1]);
  assert.ok(r.errors.some((e) => /"TEST Service" is not in the inventory/.test(e)), "only hardware and software are IA products");
  assert.ok(r.errors.some((e) => /"TEST Unknown" is not in the inventory/.test(e)));
  const by = new Map(iaProducts(sid).map((p) => [p.name, p]));
  assert.deepEqual([by.get("TEST VPN")!.niap, by.get("TEST VPN")!.pcl_id, by.get("TEST VPN")!.notes], ["In evaluation", "VID44444", "TEST keep me"]);
  assert.equal(by.get("TEST Router")!.pcl_id, "VID55555", "names match case-insensitively");
  assert.throws(() => importIaProducts(isso, sid, { name: "ia.csv", data: Buffer.from("Component\nTEST Nothing\n") }), /not in the inventory/);
});
