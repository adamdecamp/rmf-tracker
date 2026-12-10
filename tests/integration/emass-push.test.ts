// Pushing POA&M items to eMASS, against a stand-in eMASS API on loopback.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { all, run, setSetting } from "../../src/lib/db.ts";
import { system, user } from "./fixtures.ts";

type Ms = { milestoneId: number; description: string; scheduledCompletionDate: number };
type Remote = { poamId: number; displayPoamId: number; externalUid: string; status: string; milestones: Ms[] };

async function fakeEmass(eid: number) {
  const poams: Remote[] = [];
  let nextPoam = 500, nextMs = 900;
  const srv = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const send = (data: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ meta: { code: 200 }, data })); };
      const url = new URL(req.url!, "http://x");
      const ms = url.pathname.match(new RegExp(`^/api/systems/${eid}/poams/(\\d+)/milestones$`));
      if (req.method === "GET" && url.pathname === `/api/systems/${eid}/poams`) return send(poams.map(({ milestones: _m, ...p }) => p));
      if (req.method === "POST" && url.pathname === `/api/systems/${eid}/poams`) {
        return send((JSON.parse(body) as { externalUid: string; milestones?: { description: string; scheduledCompletionDate: number }[] }[]).map((b) => {
          const p: Remote = { poamId: ++nextPoam, displayPoamId: nextPoam + 10000, externalUid: b.externalUid, status: "Ongoing", milestones: (b.milestones ?? []).map((m) => ({ milestoneId: ++nextMs, ...m })) };
          poams.push(p);
          return { success: true, poamId: p.poamId, externalUid: b.externalUid };
        }));
      }
      if (req.method === "GET" && ms) return send(poams.find((p) => p.poamId === Number(ms[1]))?.milestones ?? []);
      res.statusCode = 404; res.end("{}");
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  return { srv, poams, url: `http://127.0.0.1:${(srv.address() as { port: number }).port}` };
}

test("a new item's milestones each get their own eMASS milestone ID, even when two read the same", async () => {
  const { pushPoams } = await import("../../src/lib/emass-api.ts");
  const eid = 4242, fake = await fakeEmass(eid);
  try {
    process.env.RMF_EMASS_API_KEY = "test-key";
    setSetting("emass_url", fake.url);
    setSetting("emass_user_uid", "1234567890");
    setSetting("org_name", "TEST Org");
    const s = system("TEST emass push"), u = user({ admin: true, name: "emass-push" });
    run("UPDATE systems SET emass_system_id = ? WHERE id = ?", eid, s);
    const pid = Number(run("INSERT INTO poam_items(system_id, weakness, description, source, severity, status, resources, scheduled_completion) VALUES (?, 'TEST weakness', 'd', 'Test', 'Moderate', 'Ongoing', 'Staff time', '2030-01-31')", s).lastInsertRowid);
    for (const d of ["Patch the servers", "Patch the servers", "Rescan"]) run("INSERT INTO poam_milestones(poam_id, description, due_date) VALUES (?, ?, '2030-01-15')", pid, d);

    const r = await pushPoams(s, u);
    assert.deepEqual([r.created, r.failures.length], [1, 0], JSON.stringify(r.failures));
    const ids = all<{ id: number; m: number | null }>("SELECT id, emass_milestone_id m FROM poam_milestones WHERE poam_id = ? ORDER BY id", pid).map((x) => x.m);
    assert.ok(ids.every((x) => x), "every milestone was matched");
    assert.equal(new Set(ids).size, 3, `two identical milestones keep separate eMASS IDs: ${ids}`);
    assert.deepEqual(new Set(ids), new Set(fake.poams[0].milestones.map((m) => m.milestoneId)));
  } finally {
    fake.srv.close();
    setSetting("emass_url", "");
  }
});
