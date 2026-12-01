// FedRAMP Marketplace data: loaded whole, used to check a system's cloud providers, and the daily download (connected,
// allow-listed, fetch stubbed with the hand-written fixture; nothing is fetched from the network).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { get, run, setSetting } from "../../src/lib/db.ts";
import { user, system, role } from "./fixtures.ts";

const sample = fs.readFileSync("tests/fixtures/fedramp/marketplace-sample.json", "utf8");

test("Marketplace data checks a system's cloud providers; a provider's FedRAMP ID is validated; registration flags problems", async () => {
  const { saveMarketplace, parseMarketplace, providerMarketplace, mktStatus, clearMarketplace } = await import("../../src/lib/fedramp-mkt.ts");
  const { saveProvider } = await import("../../src/lib/crm.ts");
  const { registrationPicture } = await import("../../src/lib/registration.ts");
  const sid = system("TEST marketplace providers"), u = user(); role(u, sid, "ISSO");
  run("UPDATE systems SET conf = 'High', integ = 'Moderate', avail = 'Moderate' WHERE id = ?", sid);
  const a = Number(run("INSERT INTO external_providers(system_id, name) VALUES (?, 'IaaS')", sid).lastInsertRowid);
  const b = Number(run("INSERT INTO external_providers(system_id, name) VALUES (?, 'Ticketing')", sid).lastInsertRowid);
  saveProvider(u, sid, a, "IaaS", "FedRAMP High", "FRTEST0000001");
  saveProvider(u, sid, b, "Ticketing", "", "FRTEST0000002");
  assert.throws(() => saveProvider(u, sid, b, "Ticketing", "", "FR 123; DROP"), /letters and digits/);
  assert.equal(providerMarketplace(sid, "High")[0].check.state, "No Marketplace data");
  assert.equal(saveMarketplace(parseMarketplace(sample), "marketplace-sample.json"), 3);
  assert.equal(mktStatus().n, 3);
  const got = Object.fromEntries(providerMarketplace(sid, "High").map((p) => [p.name, p.check.state]));
  assert.deepEqual(got, { IaaS: "Authorized", Ticketing: "Below impact" });
  const checks = registrationPicture(sid).checks.map((c) => `${c.level}: ${c.text}`).join("\n");
  assert.match(checks, /red: Cloud provider Ticketing: Sample Tickets \(Sample SaaS LLC\) is authorized at 20x Moderate/);
  clearMarketplace();
  assert.equal(mktStatus().n, 0);
});

test("Marketplace daily download: off by default, refused off the allow list, loads when the fetch succeeds, skips unchanged data", async () => {
  const { scheduledMarketplaceRefresh, mktAutoState, mktStatus } = await import("../../src/lib/fedramp-mkt.ts");
  setSetting("network_mode", "connected");
  setSetting("allowed_hosts", "www.cisa.gov");
  assert.equal(await scheduledMarketplaceRefresh(), null, "off by default");
  setSetting("mkt_auto", "1");
  const r = await scheduledMarketplaceRefresh();
  assert.match(r?.error ?? "", /raw\.githubusercontent\.com is not on the allow list/);
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'FedRAMP Marketplace download failed (scheduled)'"));
  assert.equal(await scheduledMarketplaceRefresh(), null, "tried just now: waits");
  // Allowed, with fetch stubbed to return the fixture.
  setSetting("allowed_hosts", "raw.githubusercontent.com");
  setSetting("mkt_auto_try", "");
  const real = globalThis.fetch;
  const seen: string[] = [];
  globalThis.fetch = (async (u: URL | string) => { seen.push(String(u)); return new Response(sample, { status: 200 }); }) as typeof fetch;
  try {
    const ok = await scheduledMarketplaceRefresh();
    assert.deepEqual(ok, { changed: true, n: 3 });
    assert.deepEqual(seen, ["https://raw.githubusercontent.com/FedRAMP/marketplace-fedramp-gov-data/main/data.json"]);
    assert.equal(mktStatus().n, 3);
    assert.match(mktAutoState().result, /loaded 3 offerings/);
    assert.equal(await scheduledMarketplaceRefresh(), null, "loaded today: not due");
    const t = new Date(Date.now() + 25 * 3600_000);
    assert.deepEqual(await scheduledMarketplaceRefresh(t), { changed: false, n: 3 }, "same last_change: kept");
  } finally {
    globalThis.fetch = real;
    setSetting("mkt_auto", "");
    setSetting("network_mode", "airgapped");
  }
});
