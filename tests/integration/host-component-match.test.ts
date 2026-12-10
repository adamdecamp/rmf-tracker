// Scan and STIG imports link each host to a component: a unique name match first, then a unique address match.
// When two components fit, the host is left unlinked rather than pinned to whichever row SQLite returned first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { system, user, count } from "./fixtures.ts";

const comp = (sid: number, name: string, addr = "") => Number(run("INSERT INTO components(system_id, name, kind, ip_or_fqdn) VALUES (?,?,'Hardware',?)", sid, name, addr).lastInsertRowid);
const host = (o: Partial<{ name: string; ip: string; fqdn: string; netbios: string }>) => ({ name: "", ip: "", fqdn: "", netbios: "", os: "", mac: "", credentialed: true, start: null, end: null, vulns: [], compliance: 0, info: 0, ports: [], ...o });

test("findHostComponent: name beats address, and two fits at the deciding step are ambiguous", async () => {
  const { findHostComponent } = await import("../../src/lib/host-component.ts");
  const s = system("TEST hcm find");
  const web = comp(s, "web01", "10.0.0.5"), other = comp(s, "other", "10.0.0.9");
  assert.deepEqual(findHostComponent(s, ["WEB01"], ["10.0.0.9"]), { id: web }, "the name wins over another component's address");
  assert.deepEqual(findHostComponent(s, ["nope"], ["10.0.0.9"]), { id: other });
  assert.equal(findHostComponent(s, ["nope"], ["10.9.9.9"]), "none");
  comp(s, "dup"); comp(s, "DUP");
  assert.equal(findHostComponent(s, ["dup"], ["10.0.0.5"]), "ambiguous", "a shared name is not settled by the address");
  comp(s, "a", "10.1.1.1"); comp(s, "b", "10.1.1.1");
  assert.equal(findHostComponent(s, ["zzz"], ["10.1.1.1"]), "ambiguous");
  assert.deepEqual(findHostComponent(s, ["web01", "WEB01", ""], []), { id: web }, "the same name twice is one candidate");
});

test("scan import leaves a host with two matching components unlinked and creates no third", async () => {
  const { importScan } = await import("../../src/lib/scan.ts");
  const s = system("TEST hcm scan"), u = user({ name: "hcm-scan" });
  const one = comp(s, "app01"), dupA = comp(s, "db01"), dupB = comp(s, "DB01");
  const r = importScan(s, "a.nessus", Buffer.from("hcm-scan-1"), { reportName: "r", policyName: "p", hosts: [host({ name: "app01", ip: "10.0.0.1" }), host({ name: "db01", ip: "10.0.0.2" }), host({ name: "new01", ip: "10.0.0.3" })] }, u.id, true);
  assert.equal(r.ambiguous, 1);
  const linked = (n: string) => get<{ c: number | null }>("SELECT component_id c FROM scan_hosts WHERE system_id = ? AND name = ?", s, n)!.c;
  assert.equal(linked("app01"), one);
  assert.equal(linked("db01"), null, "neither db01 row is guessed");
  assert.ok(linked("new01"), "an unknown host still gets a component");
  assert.equal(count("SELECT 1 FROM components WHERE system_id = ? AND lower(name) = 'db01'", s), 2, "no third db01 is created");
  assert.ok(dupA && dupB);
});

test("STIG import leaves a host with two matching components unlinked", async () => {
  const { importChecklist } = await import("../../src/lib/stig.ts");
  const s = system("TEST hcm stig"), u = user({ name: "hcm-stig" });
  comp(s, "srv", "10.2.0.1"); comp(s, "srv-b", "10.2.0.1");
  const rev = get<{ r: string }>("SELECT control_rev r FROM systems WHERE id = ?", s)!.r;
  const cl = { format: "ckl" as const, host: { name: "srv9", ip: "10.2.0.1", fqdn: "", mac: "", role: "", techArea: "", webOrDb: false, webDbSite: "", webDbInstance: "" },
    stigs: [{ stigId: "TEST_STIG", title: "Test STIG", version: "1", release: "1", findings: [] }] };
  const res = importChecklist(s, rev as never, "a.ckl", Buffer.from("hcm-stig-1"), cl as never, u.id, true);
  assert.equal(res[0].ambiguous, true);
  assert.equal(get<{ c: number | null }>("SELECT component_id c FROM stig_checklists WHERE system_id = ?", s)!.c, null);
  assert.equal(count("SELECT 1 FROM components WHERE system_id = ?", s), 2, "no component created for srv9");
});
