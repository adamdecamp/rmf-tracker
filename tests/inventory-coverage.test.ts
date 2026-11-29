import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeSeen, hardwareCoverage, coverageSummary, stateOf, exposureOf, type SeenHost } from "../src/lib/inventory-coverage-core.ts";
import { unmanagedHosts } from "../src/lib/inventory-core.ts";

const host = (o: Partial<SeenHost>): SeenHost => ({ key: "", ip: "", fqdn: "", netbios: "", name: "", os: "", component_id: null, via: [], vuln: null, config: null, endpoint: null, credentialed: null, ...o });

test("the same host from several tools merges; a reused IP with another name does not", () => {
  const m = mergeSeen([
    host({ key: "web01.example.test", fqdn: "web01.example.test", ip: "10.0.0.5", via: ["ACAS scans"], vuln: "2026-11-20T00:00:00", credentialed: true }),
    host({ key: "web01", name: "web01", ip: "10.0.0.5", via: ["Defender"], endpoint: "2026-11-27 10:00:00" }),
    host({ key: "web01.example.test", fqdn: "web01.example.test", via: ["SCC results"], config: "2026-11-25T00:00:00Z" }),
    host({ key: "db99", name: "db99", ip: "10.0.0.5", via: ["Nmap"] }),
    host({ key: "10.0.0.9", ip: "10.0.0.9", via: ["Suricata"] }),
    host({ key: "10.0.0.9", ip: "10.0.0.9", via: ["Nmap"] }),
  ]);
  assert.equal(m.length, 3);
  const web = m.find((h) => h.fqdn === "web01.example.test")!;
  assert.deepEqual(web.via, ["ACAS scans", "Defender", "SCC results"]);
  assert.deepEqual([web.vuln, web.config, web.endpoint, web.credentialed], ["2026-11-20T00:00:00", "2026-11-25T00:00:00Z", "2026-11-27 10:00:00", true]);
  assert.ok(m.some((h) => h.name === "db99"), "a different name on the same IP stays separate");
  assert.deepEqual(m.find((h) => h.ip === "10.0.0.9")!.via, ["Suricata", "Nmap"], "address-only reports of one IP merge");
});

test("hardware coverage: current, stale and missing per kind, and uncredentialed scans", () => {
  const comps = [
    { id: 1, name: "web01", ip_or_fqdn: "10.0.0.5", kind: "Hardware" },
    { id: 2, name: "db01.example.test", ip_or_fqdn: "", kind: "Hardware" },
    { id: 3, name: "spare-laptop", ip_or_fqdn: "", kind: "Hardware" },
    { id: 4, name: "Office", ip_or_fqdn: "", kind: "Software" },
  ];
  const hosts = [
    host({ key: "web01.example.test", fqdn: "web01.example.test", ip: "10.0.0.5", via: ["ACAS scans"], vuln: "2026-11-20", credentialed: false, endpoint: "2026-11-27" }),
    host({ key: "db01.example.test", fqdn: "db01.example.test", via: ["SCC results"], vuln: "2026-09-01", config: "2026-11-01" }),
    host({ key: "rogue01", name: "rogue01", ip: "10.0.0.66", via: ["Nmap"] }),
  ];
  const rows = hardwareCoverage(comps, hosts, "2026-11-28", 30);
  assert.equal(rows.length, 3, "software is not a host");
  const [web, db, spare] = rows;
  assert.deepEqual(web.state, { vuln: "Current", config: "Missing", endpoint: "Current" });
  assert.equal(web.credentialed, false);
  assert.deepEqual(db.state, { vuln: "Stale", config: "Current", endpoint: "Missing" });
  assert.deepEqual(spare.state, { vuln: "Missing", config: "Missing", endpoint: "Missing" });
  assert.deepEqual(spare.via, []);
  assert.deepEqual(coverageSummary(rows).vuln, { current: 1, stale: 1, missing: 1 });
  assert.deepEqual(unmanagedHosts(comps, hosts).map((h) => h.key), ["rogue01"], "seen by a tool but not in the inventory");
  assert.equal(stateOf("2026-10-29", "2026-11-28", 30), "Current");
  assert.equal(stateOf("2026-10-28", "2026-11-28", 30), "Stale");
});

test("a tool asset's exposure comes from the inventory component that stands for it, or is unknown", () => {
  const comps = [
    { id: 1, name: "web01", ip_or_fqdn: "10.0.0.5", kind: "Hardware", public_facing: 1, critical_asset: 0 },
    { id: 2, name: "db01.example.test", ip_or_fqdn: "", kind: "Hardware", public_facing: 0, critical_asset: 1 },
    { id: 3, name: "web01", ip_or_fqdn: "", kind: "Software", public_facing: 1, critical_asset: 1 },
  ];
  assert.deepEqual(exposureOf({ name: "web01.example.test", hostname: null, fqdn: "web01.example.test", ip: "10.0.0.5" }, comps), { publicFacing: true, critical: false, components: ["web01"] }, "software components are not hosts");
  assert.deepEqual(exposureOf({ name: "db01.example.test", hostname: "db01", fqdn: "db01.example.test", ip: null }, comps), { publicFacing: false, critical: true, components: ["db01.example.test"] });
  assert.deepEqual(exposureOf({ name: "rogue01", hostname: "rogue01", fqdn: null, ip: "10.0.0.66" }, comps), { publicFacing: null, critical: null, components: [] }, "no match is unknown, not internal");
});
