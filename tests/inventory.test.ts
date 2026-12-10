import { test } from "node:test";
import assert from "node:assert/strict";
import { eolLookup, eolStatus, isSeolPlugin, componentMatches, unmanagedHosts, inventoryControlResults, inventoryFromRows, isoDate, hwRow, swRow, HW_HEAD, SW_HEAD, type Component, type HostRef } from "../src/lib/inventory-core.ts";

let nextId = 1;
const comp = (o: Partial<Component>): Component => ({
  id: nextId++, name: "web01", kind: "Hardware", vendor: "", version: "", location: "", ip_or_fqdn: "", notes: "", component_type: "", model: "", serial: "", os: "",
  approval_status: "", approval_date: null, eol_date: null, extended_eol_date: null, eol_source: "", support_note: "", software_type: "", license: "",
  public_facing: 0, virtual_asset: 0, critical_asset: 0, source: "Manual", ...o,
});
const host = (o: Partial<HostRef>): HostRef => ({ key: "web01.example.test", ip: "10.0.0.5", fqdn: "web01.example.test", netbios: "", name: "10.0.0.5", os: "", component_id: null, ...o });
const today = "2026-11-27";

test("end-of-support reference lookup", () => {
  const at = (os: string) => eolLookup({ os, vendor: "", name: "", version: "" });
  assert.equal(at("Microsoft Windows Server 2012 R2 Standard")?.product, "Windows Server 2012 R2");
  assert.equal(at("Microsoft Windows Server 2012 Datacenter")?.product, "Windows Server 2012");
  assert.equal(at("Microsoft Windows Server 2022 Standard")?.eol, "2031-10-14");
  assert.equal(at("Red Hat Enterprise Linux Server release 7.9 (Maipo)")?.product, "RHEL 7");
  assert.equal(at("Red Hat Enterprise Linux 9.4")?.product, "RHEL 9");
  assert.equal(at("Microsoft Windows 10 Enterprise 22H2")?.eol, "2025-10-14");
  assert.equal(at("Microsoft Windows 10 Enterprise LTSC 2021"), null, "LTSC has its own dates");
  assert.equal(at("Cisco IOS 15.2"), null);
  assert.equal(eolLookup({ os: "", vendor: "Microsoft", name: "SQL Server 2016", version: "SP3" })?.eol, "2026-07-14");
});

test("end-of-support status", () => {
  assert.equal(eolStatus(comp({}), today), "Unknown");
  assert.equal(eolStatus(comp({ eol_date: "2023-10-10" }), today), "Unsupported");
  assert.equal(eolStatus(comp({ eol_date: "2023-10-10", extended_eol_date: "2026-10-13" }), today), "Unsupported", "expired extension");
  assert.equal(eolStatus(comp({ eol_date: "2023-10-10", extended_eol_date: "2027-10-12" }), today), "Exception");
  assert.equal(eolStatus(comp({ eol_date: "2023-10-10", support_note: "AO risk acceptance 2026-01" }), today), "Exception");
  assert.equal(eolStatus(comp({ eol_date: "2027-01-12" }), today), "Ending soon");
  assert.equal(eolStatus(comp({ eol_date: "2031-10-14" }), today), "Supported");
  assert.ok(isSeolPlugin("Microsoft Windows Server 2012 SEoL"));
  assert.ok(isSeolPlugin("Unsupported Windows OS (remote)"));
  assert.ok(isSeolPlugin("Apache Tomcat End of Life"));
  assert.ok(!isSeolPlugin("SMB Signing not required"));
});

test("matching components to scanned hosts", () => {
  assert.ok(componentMatches(comp({ name: "web01" }), host({})), "short name vs FQDN");
  assert.ok(componentMatches(comp({ name: "x", ip_or_fqdn: "10.0.0.5" }), host({})));
  assert.ok(componentMatches(comp({ name: "WEB01.example.test" }), host({})));
  assert.ok(!componentMatches(comp({ name: "web011" }), host({})));
  const c = comp({ name: "renamed" });
  assert.ok(componentMatches(c, host({ component_id: c.id })), "linked at import");
  const sw = comp({ name: "web01", kind: "Software" });
  assert.deepEqual(unmanagedHosts([sw], [host({})]).length, 1, "software does not count as the host");
});

test("CM-8 and SA-22 results", () => {
  const comps = [comp({ name: "web01", os: "Windows Server 2012 R2", eol_date: "2023-10-10" }), comp({ name: "db01", eol_date: "2031-10-14" }), comp({ name: "Office", kind: "Software", eol_date: "2025-10-14", support_note: "Waiver W-12" })];
  const hosts = [host({}), host({ key: "db01.example.test", fqdn: "db01.example.test", ip: "10.0.0.6" }), host({ key: "app01.example.test", fqdn: "app01.example.test", ip: "10.0.0.7" })];
  const [cm8, sa22] = inventoryControlResults({ comps, hosts, seol: [{ host: "web01.example.test", plugin: "990200 Microsoft Windows Server 2012 SEoL" }], today });
  assert.equal(cm8.result, "Other Than Satisfied");
  assert.match(cm8.finding, /not in the inventory \(1\): app01\.example\.test/);
  assert.match(cm8.evidence, /2 of 3 host/);
  assert.equal(sa22.result, "Other Than Satisfied");
  assert.equal(sa22.severity, "High");
  assert.match(sa22.finding, /no exception recorded \(1\):\nweb01 \(end of support 2023-10-10\)/);
  assert.match(sa22.finding, /SEoL/);
  assert.match(sa22.evidence, /1 past end of support with extended support or a documented exception/);

  const good = inventoryControlResults({ comps: [comp({ name: "web01", eol_date: "2031-01-01" })], hosts: [host({})], seol: [], today });
  assert.deepEqual(good.map((r) => r.result), ["Satisfied", "Satisfied"]);
  assert.equal(inventoryControlResults({ comps: [], hosts: [], seol: [], today })[0].finding, "The inventory is empty.");
});

test("CSV import: hardware and software lists, dates, flags, errors, round trip", () => {
  const hw = inventoryFromRows([
    ["Asset Name", "Component Type", "IP Address", "Manufacturer", "Model Number", "Serial Number", "OS/IOS/FW Version", "Public Facing", "Virtual Asset", "End of Support Date"],
    ["web01", "Server", "10.0.0.5", "Dell", "R750", "SN1", "Windows Server 2022", "Yes", "no", "10/14/2031"],
    ["", "Server", "", "", "", "", "", "", "", ""],
    ["fw01", "Firewall", "", "Palo Alto", "PA-3220", "", "PAN-OS 10.2", "", "", "not a date"],
  ]);
  assert.equal(hw.comps.length, 1);
  assert.deepEqual([hw.comps[0].kind, hw.comps[0].os, hw.comps[0].public_facing, hw.comps[0].virtual_asset, hw.comps[0].eol_date, hw.comps[0].eol_source], ["Hardware", "Windows Server 2022", 1, 0, "2031-10-14", "Imported"]);
  assert.match(hw.errors[0], /Row 3: no name/);
  assert.match(hw.errors[1], /Row 4: "not a date"/);

  const sw = inventoryFromRows([
    ["Software Vendor", "Software Name", "Version", "Software Type", "Approval Status", "End of Life/Support Date", "Extended End of Life/Support Date"],
    ["Microsoft", "SQL Server 2016", "13.0", "Database", "Approved - Component list", "2026-07-14", "2029-07-10"],
  ]);
  assert.deepEqual([sw.comps[0].kind, sw.comps[0].vendor, sw.comps[0].software_type, sw.comps[0].eol_date, sw.comps[0].extended_eol_date], ["Software", "Microsoft", "Database", "2026-07-14", "2029-07-10"]);
  assert.match(inventoryFromRows([["Notes"], ["x"]]).errors[0], /Asset Name/);

  const c1 = comp({ name: "web01", component_type: "Server", ip_or_fqdn: "10.0.0.5", vendor: "Dell", model: "R750", serial: "SN1", os: "Windows Server 2022", public_facing: 1, eol_date: "2031-10-14", support_note: "", notes: "n" });
  const back = inventoryFromRows([HW_HEAD, hwRow(c1).map(String)]).comps[0];
  for (const k of ["name", "component_type", "ip_or_fqdn", "vendor", "model", "serial", "os", "public_facing", "eol_date", "notes"] as const) assert.equal(back[k], c1[k], `hardware ${k} round trips`);
  const c2 = comp({ kind: "Software", vendor: "Microsoft", name: "SQL Server 2016", version: "13.0", software_type: "Database", eol_date: "2026-07-14", extended_eol_date: "2029-07-10", license: "EA-1", support_note: "ESU purchased" });
  const back2 = inventoryFromRows([SW_HEAD, swRow(c2).map(String)]).comps[0];
  for (const k of ["kind", "vendor", "name", "version", "software_type", "eol_date", "extended_eol_date", "license", "support_note"] as const) assert.equal(back2[k], c2[k], `software ${k} round trips`);
  assert.equal(isoDate("2026-07-14T00:00:00Z"), "2026-07-14");
  assert.equal(isoDate(""), null);
});

test("dates from spreadsheets, including Excel's serial day numbers", async () => {
  const { cellDate } = await import("../src/lib/xlsx-read-core.ts");
  assert.equal(isoDate("45658"), "2025-01-01", "an .xlsx date cell arrives as its serial day number");
  assert.equal(isoDate("46000.75"), "2025-12-09", "the time of day is dropped");
  assert.equal(isoDate("2026-11-20"), "2026-11-20");
  assert.equal(isoDate("2026-11-20T08:30:00Z"), "2026-11-20");
  assert.equal(isoDate("11/20/2026"), "2026-11-20");
  // A day that doesn't exist is refused, not stored as text that no due-date check can read.
  assert.equal(isoDate("2/29/2024"), "2024-02-29");
  for (const bad of ["2026-02-31", "2026-04-31", "2025-02-29", "2026-13-01", "2026-00-10", "13/01/2026", "2/30/2026"]) assert.throws(() => isoDate(bad), /is not a date/, bad);
  assert.equal(isoDate("  "), null);
  assert.throws(() => isoDate("123456"), /is not a date/, "not a far-off year");
  assert.throws(() => isoDate("soon"), /is not a date/);
  assert.equal(cellDate("123456"), null);
  assert.equal(cellDate("45658"), "2025-01-01");
});

test("spreadsheet dates: no impossible days, and text dates keep their day east of UTC", async () => {
  const { cellDate } = await import("../src/lib/xlsx-read-core.ts");
  assert.equal(cellDate("2026-02-30"), null);
  assert.equal(cellDate("13/01/2026"), null, "day-first dates are not read as month 13");
  assert.equal(cellDate("2/29/2027"), null);
  assert.equal(cellDate("2/29/2028"), "2028-02-29");
  assert.equal(cellDate("2026-11-20T08:30:00Z"), "2026-11-20");
  const tz = process.env.TZ;
  try {
    process.env.TZ = "Europe/Berlin";
    assert.equal(cellDate("Dec 10, 2026"), "2026-12-10", "local midnight is still the 10th");
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
});

test("a text date keeps its day on a server east of UTC", () => {
  const tz = process.env.TZ;
  try {
    process.env.TZ = "Europe/Berlin";
    assert.equal(isoDate("Dec 10, 2026"), "2026-12-10", "local midnight is still the 10th");
    assert.equal(isoDate("2026-11-20T08:30:00Z"), "2026-11-20");
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
});

test("inventory summed for a system, and its filters, order and CSV row across systems", async () => {
  const { summarizeInventory, inventoryMatches, inventoryOrder, inventoryFilterOf, inventoryCsvRow } = await import("../src/lib/inventory-core.ts");
  const comps = [
    comp({ name: "old01", eol_date: "2020-01-14" }),
    comp({ name: "esu01", eol_date: "2020-01-14", extended_eol_date: "2027-01-01" }),
    comp({ name: "soon01", eol_date: "2027-03-01" }),
    comp({ name: "srv01", os: "Windows Server 2012 R2" }),
    comp({ name: "App", kind: "Software", eol_date: "2030-01-01" }),
    comp({ name: "Link", kind: "Interconnection" }),
  ];
  const hosts = [host({ key: "old01", fqdn: "old01.example.test", ip: "10.0.0.1", name: "" }), host({ key: "rogue", fqdn: "rogue.example.test", ip: "10.0.0.9", name: "" })];
  const r = summarizeInventory(comps, hosts, [{ host: "rogue", plugin: "1 Unsupported OS" }, { host: "rogue", plugin: "2 SEoL" }], today);
  assert.deepEqual(r.summary, { hw: 4, sw: 1, other: 1, unsupported: 1, exception: 1, soon: 1, unknown: 1, unmanaged: 1, scanned: 2, seolHosts: 1, suggest: 1 },
    "the interconnection's unknown date doesn't count; the Windows Server 2012 R2 server has a reference date");
  assert.deepEqual(r.unmanaged.map((h) => h.key), ["rogue"]);
  assert.deepEqual(inventoryCsvRow(r.summary), ["4", "1", "1", "1", "1", "1", "1", "1", "2", "1", "1"]);

  const z = { hw: 0, sw: 0, other: 0, unsupported: 0, exception: 0, soon: 0, unknown: 0, unmanaged: 0, scanned: 0, seolHosts: 0, suggest: 0 };
  const none = z, clean = { ...z, hw: 2 }, unk = { ...z, hw: 2, unknown: 1 }, soon = { ...z, sw: 1, soon: 1 }, rogue = { ...z, hw: 1, unmanaged: 2 }, seol = { ...z, hw: 1, seolHosts: 1 }, eol = { ...z, hw: 1, unsupported: 3 };
  const all = [none, clean, unk, soon, rogue, seol, eol];
  const m = (k: Parameters<typeof inventoryMatches>[1]) => all.map((x) => inventoryMatches(x, k));
  assert.deepEqual(m("attention"), [false, false, false, false, true, true, true]);
  assert.deepEqual(m("unsupported"), [false, false, false, false, false, false, true]);
  assert.deepEqual(m("seol"), [false, false, false, false, false, true, false]);
  assert.deepEqual(m("unmanaged"), [false, false, false, false, true, false, false]);
  assert.deepEqual(m("soon"), [false, false, false, true, false, false, false]);
  assert.deepEqual(m("unknown"), [false, false, true, false, false, false, false]);
  assert.deepEqual(m("none"), [true, false, false, false, false, false, false]);
  assert.ok(m("all").every(Boolean));
  assert.deepEqual([inventoryFilterOf(null), inventoryFilterOf("bogus"), inventoryFilterOf("seol")], ["attention", "attention", "seol"]);
  assert.deepEqual([...all].sort(inventoryOrder), [eol, seol, rogue, soon, unk, clean, none], "past end of support, unsupported software, unmanaged hosts, ending soon, unknown, the rest, no inventory");
});
