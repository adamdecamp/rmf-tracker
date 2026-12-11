import { test } from "node:test";
import assert from "node:assert/strict";
import { hwBody, swBody, planBaseline, componentFromRemote, type BaselineComponent } from "../src/lib/emass-baseline-core.ts";
import { unixDate, hash } from "../src/lib/emass-api-core.ts";

let n = 1;
const comp = (o: Partial<BaselineComponent> = {}): BaselineComponent => ({
  id: n++, kind: "Hardware", name: "web01", vendor: "Dell", version: "", location: "Bldg 1", ip_or_fqdn: "10.0.0.5", notes: "", component_type: "Server", model: "R750", serial: "SN1", os: "Windows Server 2022",
  approval_status: "", approval_date: null, eol_date: null, extended_eol_date: null, software_type: "", license: "", public_facing: 0, virtual_asset: 0, critical_asset: 1, emass_asset_id: null, emass_hash: null, ...o,
});
const sw = (o: Partial<BaselineComponent> = {}) => comp({ kind: "Software", name: "SQL Server 2019", vendor: "Microsoft", version: "15.0", os: "", model: "", serial: "", component_type: "", ip_or_fqdn: "", software_type: "Database", license: "EA-1", eol_date: "2030-01-08", extended_eol_date: "2033-01-11", approval_status: "Approved - FIPS 140-2", approval_date: "2026-01-05", ...o });

test("hardware body", () => {
  assert.deepEqual(hwBody(comp()), { assetName: "web01", componentType: "Server", assetIpAddress: "10.0.0.5", publicFacing: false, virtualAsset: false, manufacturer: "Dell", modelNumber: "R750", serialNumber: "SN1", OsIosFwVersion: "Windows Server 2022", location: "Bldg 1", criticalAsset: true });
  const pub = hwBody(comp({ public_facing: 1, ip_or_fqdn: "www.example.mil" }));
  assert.equal(pub.publicFacingFqdn, "www.example.mil");
  assert.equal(pub.assetIpAddress, undefined, "an FQDN is not sent as the IP address");
  assert.equal(hwBody(comp({ public_facing: 1 })).publicFacingIpAddress, "10.0.0.5");
});

test("software body", () => {
  assert.deepEqual(swBody(sw()), { softwareVendor: "Microsoft", softwareName: "SQL Server 2019", version: "15.0", softwareType: "Database", approvalStatus: "Approved - FIPS 140-2", approvalDate: unixDate("2026-01-05"),
    endOfLifeSupportDate: unixDate("2030-01-08"), extendedEndOfLifeSupportDate: unixDate("2033-01-11"), licenseOrContract: "EA-1", criticalAsset: true, location: "Bldg 1" });
  assert.equal(swBody(sw({ approval_status: "In Progress" })).approvalDate, undefined, "no approval date while in progress");
  assert.equal(swBody(sw({ extended_eol_date: "2029-01-01" })).extendedEndOfLifeSupportDate, undefined, "extension before end of support is not sent");
});

test("plan: create, adopt by name, update, unchanged, blocked, eMASS-only", () => {
  const a = comp({ name: "web01" }), b = comp({ name: "db01" }), c = sw(), d = sw({ vendor: "" }), e = comp({ name: "app01" });
  const hw = [{ hardwareId: "g-web", assetName: "WEB01" }, { hardwareId: "g-old", assetName: "fw01" }];
  const swr = [{ softwareId: "s-sql", softwareVendor: "Microsoft", softwareName: "SQL Server 2019", version: "15.0" }];
  const p = planBaseline([a, b, c, d, e], hw, swr);
  const by = (x: BaselineComponent) => p.actions.find((y) => y.item === x)!;
  assert.equal(by(a).action, "Update", "matched by name, case-insensitive");
  assert.equal(by(a).body!.hardwareId, "g-web");
  assert.equal(by(b).action, "Create");
  assert.equal(by(c).action, "Update");
  assert.equal(by(c).body!.softwareId, "s-sql");
  assert.equal(by(d).action, "Blocked");
  assert.deepEqual(p.remoteOnly.map((r) => [r.kind, r.remote.assetName]), [["Hardware", "fw01"]]);
  const synced = comp({ name: "web01", emass_asset_id: "g-web", emass_hash: hash(hwBody(comp({ name: "web01" }))) });
  assert.equal(planBaseline([synced], hw, []).actions[0].action, "Unchanged");
  assert.equal(planBaseline([{ ...synced, location: "Bldg 2" }], hw, []).actions[0].action, "Update");
  const renamed = comp({ name: "web01-new", emass_asset_id: "g-web" });
  assert.equal(planBaseline([renamed], hw, []).actions[0].remoteId, "g-web", "the stored GUID wins over the name");
  assert.equal(planBaseline([comp({ name: "x" }), comp({ name: "x" })], [{ hardwareId: "g-x", assetName: "x" }], []).actions.filter((x) => x.action === "Create").length, 1, "one eMASS asset matches one local component");
});

test("plan: an asset linked to a component isn't claimed by name for another one met first", () => {
  const hw = [{ hardwareId: "g-web", assetName: "web01" }];
  // "WEB01" sorts before "web01", so the new, unlinked one is met first; the linked one keeps its asset.
  const fresh = comp({ name: "WEB01" }), linked = comp({ name: "web01", emass_asset_id: "g-web" });
  const p = planBaseline([fresh, linked], hw, []);
  const by = (x: BaselineComponent) => p.actions.find((y) => y.item === x)!;
  assert.equal(by(linked).remoteId, "g-web");
  assert.equal(by(fresh).action, "Create", "the unlinked one is a new asset, not a second update of g-web");
  assert.equal(p.actions.filter((a) => a.remoteId === "g-web").length, 1);
  // Two components carrying the same GUID: only the first keeps it.
  const a = comp({ name: "web01", emass_asset_id: "g-web" }), b = comp({ name: "web01", emass_asset_id: "g-web" });
  const q = planBaseline([a, b], hw, []);
  assert.deepEqual(q.actions.map((x) => x.remoteId ?? x.action), ["g-web", "Create"]);
});

test("eMASS assets as inventory components", () => {
  const h = componentFromRemote("Hardware", { hardwareId: "g", assetName: "fw01", componentType: "Firewall", manufacturer: "Palo Alto", modelNumber: "PA-3220", OsIosFwVersion: "PAN-OS 10.2", publicFacing: true, publicFacingFqdn: "fw.example.mil", virtualAsset: false, criticalAsset: true });
  assert.deepEqual([h.kind, h.name, h.vendor, h.model, h.os, h.ip_or_fqdn, h.public_facing, h.critical_asset, h.source], ["Hardware", "fw01", "Palo Alto", "PA-3220", "PAN-OS 10.2", "fw.example.mil", 1, 1, "eMASS"]);
  const s = componentFromRemote("Software", { softwareId: "s", softwareVendor: "Apache", softwareName: "Tomcat", version: "9.0", endOfLifeSupportDate: unixDate("2027-03-31"), approvalStatus: "Unapproved" });
  assert.deepEqual([s.kind, s.vendor, s.name, s.version, s.eol_date, s.eol_source, s.approval_status], ["Software", "Apache", "Tomcat", "9.0", "2027-03-31", "eMASS", "Unapproved"]);
});
