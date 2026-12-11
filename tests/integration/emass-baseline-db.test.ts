// The hardware and software baseline against a stand-in eMASS API on loopback: a push creates new assets and records
// their GUIDs (read back from the baseline), a second push sends only what changed, and importing adds eMASS-only
// assets to the inventory linked to their GUIDs.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { all, get, run, setSetting } from "../../src/lib/db.ts";
import { system, user } from "./fixtures.ts";

type Asset = Record<string, unknown>;
async function fakeEmass(eid: number) {
  const hw: Asset[] = [{ hardwareId: "g-fw", assetName: "fw01", manufacturer: "Palo Alto", componentType: "Firewall" }];
  const sw: Asset[] = [];
  const writes: string[] = [];
  let n = 0;
  const srv = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const send = (data: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ meta: { code: 200 }, data })); };
      const url = new URL(req.url!, "http://x");
      const m = url.pathname.match(new RegExp(`^/api/systems/${eid}/(hw|sw)-baseline$`));
      if (!m) { res.statusCode = 404; res.end("{}"); return; }
      const list = m[1] === "hw" ? hw : sw, key = m[1] === "hw" ? "hardwareId" : "softwareId";
      if (req.method === "GET") return send(list);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Asset[];
      writes.push(`${req.method} ${m[1]} ${body.length}`);
      if (req.method === "POST") { for (const a of body) list.push({ ...a, [key]: `g-${m[1]}-${++n}` }); return send(body.map(() => ({ success: true }))); }
      for (const a of body) { const i = list.findIndex((x) => x[key] === a[key]); if (i >= 0) list[i] = { ...list[i], ...a }; }
      return send(body.map(() => ({ success: true })));
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  return { srv, hw, sw, writes, url: `http://127.0.0.1:${(srv.address() as { port: number }).port}` };
}

test("baseline push creates and updates assets with their GUIDs; import adds eMASS-only assets", async () => {
  const { pushBaseline, importBaseline, baselinePlan } = await import("../../src/lib/emass-api.ts");
  const eid = 6161;
  const s = system("TEST emass baseline"), u = user({ admin: true, name: "emass-baseline" });
  run("UPDATE systems SET emass_system_id = ? WHERE id = ?", eid, s);
  const comp = (kind: string, name: string, vendor = "", version = "") => Number(run("INSERT INTO components(system_id, kind, name, vendor, version) VALUES (?,?,?,?,?)", s, kind, name, vendor, version).lastInsertRowid);
  const web = comp("Hardware", "web01", "Dell"), db = comp("Software", "PostgreSQL", "PGDG", "16.2"), bad = comp("Software", "Mystery");
  const fake = await fakeEmass(eid);
  try {
    process.env.RMF_EMASS_API_KEY = "test-key";
    setSetting("emass_url", fake.url);
    setSetting("emass_user_uid", "1234567890");

    const r1 = await pushBaseline(s, u);
    assert.deepEqual([r1.created, r1.updated, r1.failures.length], [2, 0, 0], "software without vendor and version is blocked, not sent");
    const ids = (id: number) => get<{ emass_asset_id: string | null; emass_hash: string | null }>("SELECT emass_asset_id, emass_hash FROM components WHERE id = ?", id)!;
    assert.match(ids(web).emass_asset_id ?? "", /^g-hw-/, "a new asset's GUID is read back from the baseline");
    assert.match(ids(db).emass_asset_id ?? "", /^g-sw-/);
    assert.equal(ids(bad).emass_asset_id, null);
    assert.ok(ids(web).emass_hash);

    const r2 = await pushBaseline(s, u);
    assert.deepEqual([r2.created, r2.updated], [0, 0], "nothing changed, nothing sent");
    run("UPDATE components SET location = 'Bldg 9' WHERE id = ?", web);
    const r3 = await pushBaseline(s, u);
    assert.deepEqual([r3.created, r3.updated], [0, 1]);
    assert.equal(fake.hw.find((a) => a.hardwareId === ids(web).emass_asset_id)?.location, "Bldg 9");
    assert.deepEqual(fake.writes, ["POST hw 1", "POST sw 1", "PUT hw 1"]);

    const plan = await baselinePlan(s);
    assert.deepEqual(plan.remoteOnly.map((x) => x.remote.assetName), ["fw01"]);
    assert.equal(await importBaseline(s, u), 1);
    const fw = get<{ name: string; vendor: string; emass_asset_id: string; source: string }>("SELECT name, vendor, emass_asset_id, source FROM components WHERE system_id = ? AND name = 'fw01'", s);
    assert.deepEqual({ ...fw }, { name: "fw01", vendor: "Palo Alto", emass_asset_id: "g-fw", source: "eMASS" });
    await assert.rejects(importBaseline(s, u), /already in the inventory/);
    const r4 = await pushBaseline(s, u);
    assert.deepEqual([r4.created, r4.updated], [0, 0], "an imported asset isn't pushed back as a change");
    assert.deepEqual(all<{ kind: string }>("SELECT kind FROM emass_push_log WHERE system_id = ? ORDER BY id", s).map((x) => x.kind), ["Baseline", "Baseline", "Baseline", "Import baseline", "Baseline"]);
  } finally {
    fake.srv.close();
    setSetting("emass_url", "");
  }
});
