import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePorts, portText, normProtocol, normDirection, cleartext, covers, comparePps, ppsmControlResults, ppsFromRows, ppsCsvRow, registrationProblems, PPS_CSV_HEAD, type PpsEntry } from "../src/lib/ppsm-core.ts";
import { parseNessus } from "../src/lib/scan-core.ts";
import { makeNessus } from "./scan/fixtures.ts";

let nextId = 1;
const entry = (o: Partial<PpsEntry>): PpsEntry => ({
  id: nextId++, port_low: 443, port_high: 443, protocol: "TCP", service: "HTTPS", direction: "Inbound", boundary: "DISN (NIPRNet)", remote: "", hosts: "",
  purpose: "Web application", data_type: "", classification: "Unclassified", cal: "Green", registration: "", status: "Registered", source: "Manual", ...o,
});

test("port parsing and vocabulary", () => {
  assert.deepEqual(parsePorts("443"), [[443, 443]]);
  assert.deepEqual(parsePorts("80, 443;8000-8080 9000–9001"), [[80, 80], [443, 443], [8000, 8080], [9000, 9001]]);
  assert.deepEqual(parsePorts("8000 - 8080"), [[8000, 8080]], "spaces around the dash");
  assert.deepEqual(parsePorts("443, 8000 – 8080 9000 -9001"), [[443, 443], [8000, 8080], [9000, 9001]]);
  assert.throws(() => parsePorts("80 -"), /not a port/);
  assert.throws(() => parsePorts(""), /Enter a port/);
  assert.throws(() => parsePorts("70000"), /outside/);
  assert.throws(() => parsePorts("90-80"), /reversed/);
  assert.throws(() => parsePorts("https"), /not a port/);
  assert.equal(portText({ port_low: 8000, port_high: 8080, protocol: "TCP" }), "8000-8080");
  assert.equal(portText({ port_low: 0, port_high: 0, protocol: "ICMP" }), "—");
  assert.deepEqual(["tcp", "IPsec", "icmp", "xyz", ""].map(normProtocol), ["TCP", "ESP", "ICMP", "Other", ""]);
  assert.deepEqual(["in", "Outbound", "Both", "In/Out", "sideways"].map(normDirection), ["Inbound", "Outbound", "Bidirectional", "Bidirectional", ""]);
  assert.deepEqual(cleartext({ port_low: 20, port_high: 25, protocol: "TCP" }), ["FTP (21)", "Telnet (23)"]);
  assert.deepEqual(cleartext({ port_low: 443, port_high: 443, protocol: "TCP" }), []);
  assert.deepEqual(cleartext({ port_low: 1, port_high: 65535, protocol: "TCP" }), [], "huge ranges are not flagged");
});

test("coverage: protocol, range, direction, status and host scoping", () => {
  const o = { port: 443, protocol: "tcp", service: "www" };
  assert.ok(covers(entry({}), "web01.example.test", o));
  assert.ok(covers(entry({ port_low: 400, port_high: 500 }), "x", o));
  assert.ok(!covers(entry({ protocol: "UDP" }), "x", o));
  assert.ok(!covers(entry({ direction: "Outbound" }), "x", o), "outbound entries do not permit listening ports");
  assert.ok(covers(entry({ direction: "Bidirectional" }), "x", o));
  assert.ok(!covers(entry({ status: "Removed" }), "x", o));
  assert.ok(covers(entry({ status: "Pending review" }), "x", o), "pending entries cover; they are flagged separately");
  assert.ok(covers(entry({ hosts: "web01, web02" }), "web01.example.test", o), "short name matches FQDN");
  assert.ok(!covers(entry({ hosts: "web01" }), "web011.example.test", o));
  assert.ok(!covers(entry({ hosts: "web01" }), "db01.example.test", o));
});

test("comparison with scans and the CM-7 result", () => {
  const entries = [entry({}), entry({ port_low: 22, port_high: 22, service: "SSH", hosts: "web01" }), entry({ port_low: 1433, port_high: 1433, service: "SQL" }), entry({ protocol: "ICMP", port_low: 0, port_high: 0 })];
  const hosts = [
    { key: "web01.example.test", ports: [{ port: 443, protocol: "TCP", service: "www" }, { port: 22, protocol: "TCP", service: "ssh" }] },
    { key: "db01.example.test", ports: [{ port: 22, protocol: "TCP", service: "ssh" }, { port: 23, protocol: "TCP", service: "telnet" }, { port: 161, protocol: "UDP", service: "" }] },
  ];
  const cmp = comparePps(entries, hosts);
  assert.deepEqual(cmp.undeclared.map((u) => `${u.protocol}/${u.port} ${u.hosts.join(",")}`), ["TCP/22 db01.example.test", "TCP/23 db01.example.test", "UDP/161 db01.example.test"]);
  assert.deepEqual(cmp.seen.get(entries[0].id), ["web01.example.test"]);
  assert.deepEqual(cmp.unseen.map((e) => e.service), ["SQL"], "ICMP has no port to see");
  const [r] = ppsmControlResults(entries, cmp, 2);
  assert.equal(r.control, "cm-7");
  assert.equal(r.result, "Other Than Satisfied");
  assert.match(r.finding, /Listening but not registered \(3\)/);
  assert.match(r.finding, /TCP 23 telnet on db01/);
  assert.equal(r.severity, "Moderate");

  const ok = comparePps([entry({})], [hosts[0]].map((h) => ({ ...h, ports: [h.ports[0]] })));
  assert.equal(ppsmControlResults([entry({})], ok, 1)[0].result, "Satisfied");
  const pend = [entry({ status: "Pending review" })];
  const p = ppsmControlResults(pend, comparePps(pend, []), 0)[0];
  assert.equal(p.result, "Other Than Satisfied");
  assert.equal(p.severity, "Low");
  assert.match(p.evidence, /No current scan data/);
  const red = [entry({ cal: "Red", service: "Telnet", port_low: 23, port_high: 23 })];
  assert.match(ppsmControlResults(red, comparePps(red, []), 0)[0].finding, /Banned by the PPSM CAL \(Red\).*Telnet/);
  assert.deepEqual(comparePps([entry({})], []).unseen, [], "nothing is 'unseen' without scans");
});

test("CSV import: header matching, multi-port cells, protocol pairs, errors, round trip", () => {
  const { entries, errors } = ppsFromRows([
    ["Port(s)", "Protocol", "Service", "Direction", "Boundary", "Justification", "PPSM CAL", "Hosts", "Classification"],
    ["80, 443", "TCP", "HTTP/HTTPS", "in", "Internet", "Public site", "yellow", "web01", ""],
    ["53", "TCP/UDP", "DNS", "Outbound", "DISN", "Name resolution", "", "", "CUI"],
    ["", "ICMP", "Echo", "Bidirectional", "Enclave", "Monitoring", "Green", "", ""],
    ["abc", "TCP", "Bad", "", "", "", "", "", ""],
    ["22", "", "SSH", "", "", "", "", "", ""],
  ]);
  assert.deepEqual(entries.map((e) => `${e.protocol} ${portText(e)} ${e.direction} ${e.cal}`), [
    "TCP 80 Inbound Yellow", "TCP 443 Inbound Yellow", "TCP 53 Outbound Not checked", "UDP 53 Outbound Not checked", "ICMP — Bidirectional Green",
  ]);
  assert.equal(entries[0].hosts, "web01");
  assert.equal(entries[0].classification, "Unclassified");
  assert.equal(entries[2].classification, "CUI");
  assert.equal(errors.length, 2);
  assert.match(errors[0], /Row 5: "abc"/);
  assert.match(errors[1], /Row 6: no protocol/);
  assert.match(ppsFromRows([["Service", "Notes"], ["x", "y"]]).errors[0], /Port.*Protocol/);

  const exported = [PPS_CSV_HEAD, ...entries.map((e, i) => ppsCsvRow({ ...e, id: i + 1 }, i === 0 ? ["web01.example.test"] : []).map(String))];
  const again = ppsFromRows(exported);
  assert.deepEqual(again.errors, []);
  assert.deepEqual(again.entries.map((e) => [e.protocol, e.port_low, e.port_high, e.direction, e.boundary, e.purpose, e.cal, e.hosts, e.service]),
    entries.map((e) => [e.protocol, e.port_low, e.port_high, e.direction, e.boundary, e.purpose, e.cal, e.hosts, e.service]), "the registry export re-imports unchanged");
  assert.equal(exported[1][PPS_CSV_HEAD.indexOf("Cleartext")], "HTTP (80)");
});

test("Nessus parsing records listening ports from every plugin, informational included", () => {
  const s = parseNessus(makeNessus([{ name: "web01", ip: "10.0.0.5", fqdn: "web01.example.test", vulns: [
    { id: 990002, sev: 3, name: "TEST SMB Signing not required", port: 445 },
    { id: 990020, sev: 0, name: "TEST Service Detection", port: 8443 },
    { id: 990021, sev: 0, name: "TEST Another 8443 plugin", port: 8443 },
    { id: 990004, sev: 1, name: "TEST host-level", port: 0 },
  ] }]));
  assert.deepEqual(s.hosts[0].ports, [{ port: 445, protocol: "TCP", service: "general" }, { port: 8443, protocol: "TCP", service: "general" }]);
});

test("registry entries agree with the registration profile's networks and classification", () => {
  const reg = { networks: ["NIPRNet"], classification: "CUI" };
  const e = (o: Partial<Pick<PpsEntry, "boundary" | "classification" | "status">>) => ({ boundary: "DISN (NIPRNet)", classification: "Unclassified", status: "Registered", ...o });
  assert.deepEqual(registrationProblems(e({}), reg), []);
  assert.deepEqual(registrationProblems(e({ boundary: "SIPRNet" }), reg), ["Crosses the SIPRNet boundary, but the registration profile does not list SIPRNet among the system's networks."]);
  assert.deepEqual(registrationProblems(e({ boundary: "Internet" }), reg), ["Crosses the Internet boundary, but the registration profile does not list Internet (public-facing) among the system's networks."]);
  assert.deepEqual(registrationProblems(e({ boundary: "Enclave (internal)" }), reg), [], "internal boundaries imply no network");
  assert.deepEqual(registrationProblems(e({ classification: "Secret" }), reg), ["Carries Secret data, but the system is registered to process at most CUI."]);
  assert.deepEqual(registrationProblems(e({ boundary: "SIPRNet", status: "Removed" }), reg), [], "removed entries are not checked");
  assert.deepEqual(registrationProblems(e({ boundary: "SIPRNet", classification: "Secret" }), { networks: [], classification: "" }), [], "a blank profile is not asked");
});

test("across systems: the tab's summary, filters, most urgent first, and the CSV row", async () => {
  const { ppsmOf, ppsmMatches, ppsmOrder, ppsmFilterOf, ppsmAcrossCsvRow } = await import("../src/lib/ppsm-core.ts");
  const reg = { networks: ["NIPRNet"], classification: "CUI" };
  const list = [
    entry({ id: 1, port_low: 443, port_high: 443, protocol: "TCP", cal: "Green", status: "Registered", direction: "Inbound", hosts: "", boundary: "DISN (NIPRNet)", classification: "CUI" }),
    entry({ id: 2, port_low: 23, port_high: 23, protocol: "TCP", cal: "Red", status: "Registered", direction: "Inbound", hosts: "", boundary: "Internet", classification: "Unclassified" }),
    entry({ id: 3, port_low: 8080, port_high: 8080, protocol: "TCP", cal: "Not checked", status: "Pending review", direction: "Inbound", hosts: "", boundary: "Enclave (internal)", classification: "Secret" }),
    entry({ id: 4, port_low: 21, port_high: 21, protocol: "TCP", cal: "Red", status: "Removed", direction: "Inbound", hosts: "", boundary: "Internet", classification: "Unclassified" }),
  ];
  const scan = { hosts: [{ key: "web01", ports: [{ port: 443, protocol: "tcp", service: "www" }, { port: 3389, protocol: "tcp", service: "msrdp" }] }, { key: "web02", ports: [{ port: 3389, protocol: "tcp", service: "" }, { port: 21, protocol: "tcp", service: "ftp" }] }], withoutPorts: 1 };
  const s = ppsmOf(list, scan, reg).summary;
  assert.deepEqual(s, { active: 3, pending: 1, red: 1, unchecked: 1, undeclared: 2, undeclaredHosts: 2, scanned: 2, withoutPorts: 1, mismatched: 2 },
    "a removed entry covers nothing and isn't counted; two unregistered ports on two hosts; Internet off the profile's networks, and Secret above CUI");

  const S = (o: Partial<typeof s> = {}) => ({ active: 2, pending: 0, red: 0, unchecked: 0, undeclared: 0, undeclaredHosts: 0, scanned: 1, withoutPorts: 0, mismatched: 0, ...o });
  const clean = S(), none = S({ active: 0 }), red = S({ red: 1 }), und = S({ undeclared: 3, undeclaredHosts: 1 }), pend = S({ pending: 1 }), unchk = S({ unchecked: 2 }), mis = S({ mismatched: 1 });
  const all = [clean, none, red, und, pend, unchk, mis];
  const m = (k: Parameters<typeof ppsmMatches>[1]) => all.map((x) => ppsmMatches(x, k));
  assert.deepEqual(m("attention"), [false, false, true, true, true, false, false]);
  assert.deepEqual(m("undeclared"), [false, false, false, true, false, false, false]);
  assert.deepEqual(m("red"), [false, false, true, false, false, false, false]);
  assert.deepEqual(m("pending"), [false, false, false, false, true, false, false]);
  assert.deepEqual(m("unchecked"), [false, false, false, false, false, true, false]);
  assert.deepEqual(m("mismatched"), [false, false, false, false, false, false, true]);
  assert.deepEqual(m("none"), [false, true, false, false, false, false, false]);
  assert.ok(m("all").every(Boolean));
  assert.deepEqual([ppsmFilterOf(null), ppsmFilterOf("bogus"), ppsmFilterOf("red")], ["attention", "attention", "red"]);
  assert.deepEqual([none, clean, mis, pend, und, red].sort(ppsmOrder), [red, und, pend, mis, clean, none], "CAL Red, unregistered ports, pending, disagreeing, the rest, no registry");
  assert.deepEqual(ppsmAcrossCsvRow(s), ["3", "1", "1", "1", "2", "2", "2", "2", "1"]);
});
