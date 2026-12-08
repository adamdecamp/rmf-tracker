// PPSM across systems: the systems the user can see, each with its registry compared with its current scans as its PPSM tab compares them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

test("PPSM across systems: visibility, disposed systems, superseded hosts, registration, and the same summary as each system's tab", async () => {
  const { ppsmAcross, ppsmPicture } = await import("../../src/lib/ppsm.ts");
  const red = system("TEST ppx red"), open = system("TEST ppx open"), clean = system("TEST ppx clean"), none = system("TEST ppx none"), hidden = system("TEST ppx hidden"), gone = system("TEST ppx gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  const pps = (sid: number, port: number, o: { cal?: string; status?: string; boundary?: string; classification?: string } = {}) =>
    run("INSERT INTO ppsm_entries(system_id, port_low, port_high, protocol, direction, cal, status, boundary, classification) VALUES (?,?,?,'TCP','Inbound',?,?,?,?)", sid, port, port, o.cal ?? "Green", o.status ?? "Registered", o.boundary ?? "Enclave (internal)", o.classification ?? "Unclassified");
  let n = 0;
  const host = (sid: number, key: string, ports: number[] | null, superseded = 0) => {
    const imp = Number(run("INSERT INTO scan_imports(system_id, filename, sha256, hosts) VALUES (?, 'a.nessus', ?, 1)", sid, `sha-ppx-${++n}`).lastInsertRowid);
    run("INSERT INTO scan_hosts(import_id, system_id, host_key, name, scan_end, superseded, ports) VALUES (?,?,?,?,datetime('now'),?,?)", imp, sid, key, key, superseded, ports && JSON.stringify(ports.map((p) => ({ port: p, protocol: "tcp", service: "" }))));
  };
  pps(red, 23, { cal: "Red", boundary: "Internet" });
  pps(red, 443, { classification: "Secret" });
  run("INSERT INTO registrations(system_id, networks, classification) VALUES (?, ?, 'CUI')", red, JSON.stringify(["NIPRNet"]));
  host(red, "r1", [23, 443]);
  pps(open, 443);
  pps(open, 8443, { status: "Pending review", cal: "Not checked" });
  host(open, "o1", [443, 3389]); host(open, "o2", [5900]); host(open, "o3", null);
  host(open, "o1", [1, 2, 3], 1);
  pps(clean, 443); host(clean, "c1", [443]);
  pps(gone, 23, { cal: "Red" });

  const viewer = user({ name: "ppx-view" }), admin = user({ name: "ppx-admin", admin: true });
  for (const s of [red, open, clean, none]) role(viewer, s, "ISSO");
  const mine = ppsmAcross(viewer).filter((x) => x.s.name.startsWith("TEST ppx"));
  assert.deepEqual(mine.map((x) => x.s.name), ["TEST ppx red", "TEST ppx open", "TEST ppx clean", "TEST ppx none"], "CAL Red, unregistered ports, the rest, no registry; hidden and disposed left out");
  for (const { s, sum } of mine) assert.deepEqual(sum, ppsmPicture(s.id).summary, s.name);
  assert.deepEqual([mine[0].sum.red, mine[0].sum.mismatched], [1, 2], "Internet off the profile's networks, and Secret above CUI");
  assert.deepEqual([mine[1].sum.undeclared, mine[1].sum.undeclaredHosts, mine[1].sum.pending, mine[1].sum.scanned, mine[1].sum.withoutPorts], [2, 2, 1, 2, 1], "the superseded host's ports don't count");

  const every = ppsmAcross(admin).map((x) => x.s.id);
  assert.ok(every.includes(hidden) && !every.includes(gone));
});

test("PPSM reminders are gathered from each live system's summary, and not while the module is off", async () => {
  const { ppsmSummaries, ppsmPicture } = await import("../../src/lib/ppsm.ts");
  const { gatherReminders } = await import("../../src/lib/reminders.ts");
  const { setModules, MODULE_IDS } = await import("../../src/lib/modules.ts");
  const bad = system("TEST ppr bad"), clean = system("TEST ppr clean"), gone = system("TEST ppr gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  const pps = (sid: number, port: number, cal: string, status = "Registered") =>
    run("INSERT INTO ppsm_entries(system_id, port_low, port_high, protocol, direction, cal, status) VALUES (?,?,?,'TCP','Inbound',?,?)", sid, port, port, cal, status);
  const host = (sid: number, key: string, ports: number[]) => {
    const imp = Number(run("INSERT INTO scan_imports(system_id, filename, sha256, hosts) VALUES (?, 'a.nessus', ?, 1)", sid, `sha-ppr-${key}`).lastInsertRowid);
    run("INSERT INTO scan_hosts(import_id, system_id, host_key, name, scan_end, ports) VALUES (?,?,?,?,datetime('now'),?)", imp, sid, key, key, JSON.stringify(ports.map((p) => ({ port: p, protocol: "tcp", service: "" }))));
  };
  pps(bad, 23, "Red"); pps(bad, 8443, "Not checked", "Pending review"); host(bad, "ppr1", [23, 3389]);
  pps(clean, 443, "Green"); host(clean, "ppr2", [443]);
  pps(gone, 23, "Red");
  const of = ppsmSummaries();
  for (const id of [bad, clean]) assert.deepEqual(of(id), ppsmPicture(id).summary, "the lookup gives what the tab gives");
  const mine = () => gatherReminders().filter((r) => r.kind === "PPSM" && r.system.startsWith("TEST ppr")).map((r) => `${r.system}: ${r.urgency} ${r.title.split(" (")[0]}`).sort();
  assert.deepEqual(mine(), [
    "TEST ppr bad: Overdue 1 listening port on 1 host not in the PPSM registry",
    "TEST ppr bad: Overdue 1 port, protocol or service in use is CAL Red",
    "TEST ppr bad: Waiting 1 PPSM registry entry is pending review.",
  ], "the clean system and the disposed one aren't reminded");
  try {
    setModules(null, MODULE_IDS.filter((x) => x !== "ppsm"));
    assert.deepEqual(mine(), []);
  } finally { setModules(null, [...MODULE_IDS]); }
});
