// Importing POA&M items from eMASS, against a stand-in eMASS API on loopback: items not tracked here are created with
// their milestones, items that carry this system's External UID are linked to the local item, and a second import
// finds nothing new.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { all, get, run, setSetting } from "../../src/lib/db.ts";
import { system, user } from "./fixtures.ts";

const unix = (d: string) => Date.parse(`${d}T12:00:00Z`) / 1000;

async function fakeEmass(eid: number, poams: Record<string, unknown>[], milestones: Record<number, unknown[]>) {
  const calls: string[] = [];
  const srv = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      calls.push(`${req.method} ${req.url}`);
      const send = (data: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ meta: { code: 200 }, data })); };
      const url = new URL(req.url!, "http://x");
      const ms = url.pathname.match(new RegExp(`^/api/systems/${eid}/poams/(\\d+)/milestones$`));
      if (req.method === "GET" && url.pathname === `/api/systems/${eid}`) return send({ systemId: eid, name: "Remote" });
      if (req.method === "GET" && url.pathname === `/api/systems/${eid}/controls`) return send([]);
      if (req.method === "GET" && url.pathname === `/api/systems/${eid}/poams`) return send(poams);
      if (req.method === "GET" && ms) return send(milestones[Number(ms[1])] ?? []);
      res.statusCode = 404; res.end("{}");
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  return { srv, calls, url: `http://127.0.0.1:${(srv.address() as { port: number }).port}` };
}

test("importPoams creates untracked items with milestones, links this system's own, and then finds nothing new", async () => {
  const { importPoams } = await import("../../src/lib/emass-api.ts");
  const eid = 4343;
  const s = system("TEST emass import"), other = system("TEST emass other"), u = user({ admin: true, name: "emass-import" });
  run("UPDATE systems SET acronym = 'TEI', emass_system_id = ? WHERE id = ?", eid, s);
  const mine = Number(run("INSERT INTO poam_items(system_id, weakness, source, severity, status) VALUES (?, 'Pushed earlier', 'Test', 'Moderate', 'Ongoing')", s).lastInsertRowid);
  const theirs = Number(run("INSERT INTO poam_items(system_id, weakness, source, severity, status) VALUES (?, 'Other system', 'Test', 'Moderate', 'Ongoing')", other).lastInsertRowid);
  const remote = [
    { poamId: 701, displayPoamId: 11701, externalUid: `TEI-${mine}`, status: "Ongoing", vulnerabilityDescription: "Pushed earlier" },
    // Carries another system's item ID under this system's tag: not ours, so it is imported, never linked to that item.
    { poamId: 702, displayPoamId: 11702, externalUid: `TEI-${theirs}`, status: "Ongoing", vulnerabilityDescription: "Looks like ours\nBut isn't", severity: "High" },
    { poamId: 703, displayPoamId: 11703, externalUid: "", status: "Risk Accepted", vulnerabilityDescription: "Accepted weakness", controlAcronym: "AC-2", severity: "Low", comments: "AO accepted", pocFirstName: "Pat", pocLastName: "Lee" },
  ];
  const fake = await fakeEmass(eid, remote, { 702: [{ milestoneId: 9001, description: "Fix it", scheduledCompletionDate: unix("2030-03-01") }] });
  try {
    process.env.RMF_EMASS_API_KEY = "test-key";
    setSetting("emass_url", fake.url);
    setSetting("emass_user_uid", "1234567890");
    const r = await importPoams(s, u);
    assert.deepEqual(r, { imported: 2, linked: 1 });
    assert.deepEqual({ ...get<{ emass_poam_id: number; emass_display_id: number }>("SELECT emass_poam_id, emass_display_id FROM poam_items WHERE id = ?", mine) }, { emass_poam_id: 701, emass_display_id: 11701 });
    assert.equal(get<{ e: number | null }>("SELECT emass_poam_id e FROM poam_items WHERE id = ?", theirs)!.e, null, "another system's item is never linked");

    const made = all<{ id: number; weakness: string; description: string; severity: string; status: string; control_id: string | null; poc: string; risk_acceptance: string; emass_poam_id: number }>(
      "SELECT id, weakness, description, severity, status, control_id, poc, risk_acceptance, emass_poam_id FROM poam_items WHERE system_id = ? AND id <> ? ORDER BY emass_poam_id", s, mine);
    assert.deepEqual(made.map((p) => [p.emass_poam_id, p.weakness, p.description, p.severity, p.status]), [
      [702, "Looks like ours", "But isn't", "High", "Ongoing"],
      [703, "Accepted weakness", "", "Low", "Risk Accepted"],
    ]);
    assert.match(made[1].control_id ?? "", /ac-2$/);
    assert.equal(made[1].poc, "Pat Lee");
    assert.equal(made[1].risk_acceptance, "AO accepted");
    const ms = all<{ description: string; due_date: string; emass_milestone_id: number }>("SELECT description, due_date, emass_milestone_id FROM poam_milestones WHERE poam_id = ?", made[0].id);
    assert.deepEqual(ms.map((m) => ({ ...m })), [{ description: "Fix it", due_date: "2030-03-01", emass_milestone_id: 9001 }]);
    assert.ok(!fake.calls.some((c) => c.includes("/poams/701/milestones")), "a linked item's milestones aren't fetched");

    await assert.rejects(importPoams(s, u), /already tracked here/);
    assert.equal(all("SELECT id FROM poam_items WHERE system_id = ?", s).length, 3);
  } finally {
    fake.srv.close();
    setSetting("emass_url", "");
  }
});
