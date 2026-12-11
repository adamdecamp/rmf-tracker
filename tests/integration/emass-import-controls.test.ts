// Importing control details from eMASS, against a stand-in eMASS API on loopback. "fill" sets only fields that are
// empty here; "overwrite" takes eMASS's values. Controls inherited from a provider tracked here, and controls not
// selected here, are left alone. Only this system's rows change.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { all, get, run, setSetting } from "../../src/lib/db.ts";
import { system, user } from "./fixtures.ts";

run("INSERT OR IGNORE INTO control_families(id, title) VALUES ('zq', 'eMASS Import Test')");
for (const n of [1, 2, 3, 4, 5]) run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id) VALUES (?, 'rev5', 'zq', ?, 'TEST', ?)", `zq-${n}`, `ZQ-${n}`, `zq-0${n}`);
const unix = (d: string) => Date.parse(`${d}T12:00:00Z`) / 1000;

async function fakeEmass(eid: number, controls: Record<string, unknown>[]) {
  const asked: string[] = [];
  const srv = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const send = (data: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ meta: { code: 200 }, data })); };
      const url = new URL(req.url!, "http://x");
      if (req.method === "GET" && url.pathname === `/api/systems/${eid}`) return send({ systemId: eid, name: "Remote" });
      if (req.method === "GET" && url.pathname === `/api/systems/${eid}/controls`) {
        const want = (url.searchParams.get("acronyms") ?? "").split(",");
        asked.push(...want);
        return send(controls.filter((c) => want.includes(String(c.acronym))));
      }
      if (req.method === "GET" && url.pathname === `/api/systems/${eid}/poams`) return send([]);
      res.statusCode = 404; res.end("{}");
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  return { srv, asked, url: `http://127.0.0.1:${(srv.address() as { port: number }).port}` };
}

const row = (sid: number, id: string) => ({ ...get<{ impl_status: string; impl_statement: string; responsible_role: string; control_type: string; planned_date: string | null }>(
  "SELECT impl_status, impl_statement, responsible_role, control_type, planned_date FROM system_controls WHERE system_id = ? AND control_id = ?", sid, id) });

test("importControls: fill sets only empty fields, overwrite takes eMASS's, inherited and unselected controls stay", async () => {
  const { importControls } = await import("../../src/lib/emass-api.ts");
  const eid = 5151;
  const s = system("TEST emass controls"), other = system("TEST emass controls other"), provider = system("TEST emass provider");
  const u = user({ admin: true, name: "emass-controls" });
  run("UPDATE systems SET emass_system_id = ? WHERE id = ?", eid, s);
  const sc = (sid: number, id: string, x: Record<string, string | number | null> = {}) => {
    const cols = ["system_id", "control_id", "included", ...Object.keys(x)];
    run(`INSERT INTO system_controls(${cols.join(", ")}) VALUES (${cols.map(() => "?").join(",")})`, sid, id, 1, ...Object.values(x));
  };
  sc(s, "zq-1");                                                                        // all empty here
  sc(s, "zq-2", { impl_status: "Implemented", impl_statement: "Ours", responsible_role: "ISSO" }); // filled here
  sc(s, "zq-3", { control_type: "Common", inherited_from: provider });                 // inherited from a tracked provider
  sc(other, "zq-1");                                                                    // another system's row
  // zq-4 is not selected here; eMASS still reports it.
  const remote = [
    { acronym: "ZQ-1", implementationStatus: "Planned", implementationNarrative: "From eMASS 1", responsibleEntities: "Ops", controlDesignation: "Hybrid", estimatedCompletionDate: unix("2027-06-30") },
    { acronym: "ZQ-2", implementationStatus: "Not Applicable", implementationNarrative: "", naJustification: "No wireless", responsibleEntities: "Network team", controlDesignation: "System-Specific" },
    { acronym: "ZQ-3", implementationStatus: "Implemented", implementationNarrative: "Provider says", controlDesignation: "Common" },
    { acronym: "ZQ-4", implementationStatus: "Implemented", implementationNarrative: "Not ours" },
  ];
  const fake = await fakeEmass(eid, remote);
  try {
    process.env.RMF_EMASS_API_KEY = "test-key";
    setSetting("emass_url", fake.url);
    setSetting("emass_user_uid", "1234567890");

    assert.equal(await importControls(s, u, "fill"), 1, "only ZQ-1 has empty fields eMASS can fill");
    assert.ok(!fake.asked.includes("ZQ-4"), "only controls selected here are asked for");
    assert.deepEqual(row(s, "zq-1"), { impl_status: "Planned", impl_statement: "From eMASS 1", responsible_role: "Ops", control_type: "Hybrid", planned_date: "2027-06-30" });
    assert.deepEqual(row(s, "zq-2"), { impl_status: "Implemented", impl_statement: "Ours", responsible_role: "ISSO", control_type: "System-Specific", planned_date: null }, "fill leaves filled fields alone");
    assert.deepEqual(row(other, "zq-1"), { impl_status: "Planned", impl_statement: "", responsible_role: "", control_type: "System-Specific", planned_date: null }, "another system's row is untouched");

    await assert.rejects(importControls(s, u, "fill"), /No control details to import/, "a second fill finds nothing");

    assert.equal(await importControls(s, u, "overwrite"), 1);
    assert.deepEqual(row(s, "zq-2"), { impl_status: "Not Applicable", impl_statement: "No wireless", responsible_role: "Network team", control_type: "System-Specific", planned_date: null }, "overwrite takes eMASS's values, N/A justification as the statement");
    assert.deepEqual(row(s, "zq-3"), { impl_status: "Planned", impl_statement: "", responsible_role: "", control_type: "Common", planned_date: null }, "an inherited control is never overwritten");
    assert.equal(all("SELECT 1 FROM system_controls WHERE system_id = ? AND control_id = 'zq-4'", s).length, 0, "eMASS doesn't add a control that isn't selected");

    const log = all<{ kind: string }>("SELECT kind FROM emass_push_log WHERE system_id = ? ORDER BY id", s).map((r) => r.kind);
    assert.deepEqual(log, ["Import controls", "Import controls"]);
  } finally {
    fake.srv.close();
    setSetting("emass_url", "");
  }
});
