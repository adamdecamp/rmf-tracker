// The read API's org-wide module endpoints: each gives what its page lists, for the token owner's systems, filtered and
// narrowed as the page is, and only while its module is on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, setSetting } from "../../src/lib/db.ts";
import { createToken } from "../../src/lib/api.ts";
import { user, system, role } from "./fixtures.ts";
import * as pentest from "../../src/app/api/v1/pentest/route.ts";
import * as contingency from "../../src/app/api/v1/contingency/route.ts";
import * as scans from "../../src/app/api/v1/scans/route.ts";
import * as stigs from "../../src/app/api/v1/stigs/route.ts";
import * as ppsm from "../../src/app/api/v1/ppsm/route.ts";
import * as inventory from "../../src/app/api/v1/inventory/route.ts";
import * as supply from "../../src/app/api/v1/supply-chain/route.ts";
import * as crypto from "../../src/app/api/v1/crypto/route.ts";
import * as privacy from "../../src/app/api/v1/privacy/route.ts";

const call = async (h: { GET: (r: Request) => Promise<Response> }, path: string, token: string | null) => {
  const r = await h.GET(new Request(`https://ramp.example.test${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }));
  return { status: r.status, body: await r.json() as any };
};

test("read API across systems: every module page's endpoint, with the page's filters, visibility and module switch", async () => {
  setSetting("api_enabled", "1");
  const { stigAcross, stigMatches } = await import("../../src/lib/stig.ts");
  const { inventoryAcross } = await import("../../src/lib/inventory.ts");
  const mine = system("TEST apix mine"), other = system("TEST apix other");
  run("INSERT INTO stig_checklists(system_id, host_name, stig_id, stig_title, format, filename, sha256, open_cat1) VALUES (?, 'h', 'S', 'TEST', 'CKLB', 'x.cklb', 'sha-apix', 3)", mine);
  run("INSERT INTO stig_checklists(system_id, host_name, stig_id, stig_title, format, filename, sha256, open_cat1) VALUES (?, 'h', 'S', 'TEST', 'CKLB', 'y.cklb', 'sha-apix-o', 1)", other);
  const isso = user({ name: "apix-isso" });
  role(isso, mine, "ISSO");
  const tok = createToken(isso, "TEST apix", "read", 30);

  const routes = [[pentest, "pentest"], [contingency, "contingency"], [scans, "scans"], [stigs, "stigs"], [ppsm, "ppsm"], [inventory, "inventory"], [supply, "supply-chain"], [crypto, "crypto"], [privacy, "privacy"]] as const;
  for (const [h, path] of routes) {
    assert.equal((await call(h, `/api/v1/${path}`, null)).status, 401, `${path} needs a token`);
    const all = await call(h, `/api/v1/${path}?show=all`, tok);
    assert.equal(all.status, 200, path);
    assert.equal(all.body.show, "all");
    assert.ok(all.body.filters.some((f: { key: string }) => f.key === "attention"), `${path} lists its filters`);
    assert.deepEqual(all.body.systems.map((x: any) => x.system.name).filter((n: string) => n.startsWith("TEST apix")), ["TEST apix mine"], `${path}: only the token owner's systems`);
  }

  // The same rows and summaries as the page, filtered the same way.
  const st = await call(stigs, "/api/v1/stigs?show=cat1", tok);
  assert.deepEqual(st.body.systems, stigAcross(isso).filter((x) => stigMatches(x.sum, "cat1")).map(({ s, sum }) => ({ system: { id: s.id, name: s.name, acronym: s.acronym }, summary: JSON.parse(JSON.stringify(sum)) })));
  assert.equal(st.body.systems[0].summary.cat1, 3);
  const inv = await call(inventory, "/api/v1/inventory?show=all", tok);
  assert.deepEqual(inv.body.systems.find((x: any) => x.system.id === mine).summary, JSON.parse(JSON.stringify(inventoryAcross(isso).find((x) => x.s.id === mine)!.sum)));
  assert.equal((await call(stigs, "/api/v1/stigs?show=bogus", tok)).body.show, "attention", "an unknown filter falls back to the page's default");

  setSetting("modules_off", JSON.stringify(["stigs"]));
  try { assert.equal((await call(stigs, "/api/v1/stigs", tok)).status, 404, "a module turned off has no endpoint"); } finally { setSetting("modules_off", ""); }
});
