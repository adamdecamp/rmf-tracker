// Elastic and Sentinel connectors through their full sync path against simulated servers (the fetcher is injected;
// the real one goes through the outbound guard). Checks the requests sent, paging, the saved position and storage.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { connector as loadConnector } from "../../src/lib/integ.ts";
import { testApi, syncApi } from "../../src/lib/integ-connectors.ts";
import { user, system, connector, count } from "./fixtures.ts";

const hit = (i: number, t: string) => ({ _id: `al-${i}`, fields: { "@timestamp": [t], "kibana.alert.rule.name": [`TEST rule ${i}`], "kibana.alert.severity": ["medium"], "kibana.alert.workflow_status": ["open"], "host.name": [`h${i}.example.test`] } });

test("Elastic: API key header, kbn-xsrf, space path, time windows from the latest alert, position saved", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_ELASTIC = "dGVzdDp0ZXN0";
  const cid = connector({ impl: "elastic_api", product: "elastic", system_id: system("TEST elastic"), config: { baseUrl: "https://kibana.example.test/", space: "soc", apiKeyEnv: "RMF_INTEG_TEST_ELASTIC", pageSize: "2" } });
  const seen: { url: string; headers: Headers; body: any }[] = [];
  const all = [hit(1, "2026-11-30T01:00:00.000Z"), hit(2, "2026-11-30T02:00:00.000Z"), hit(3, "2026-11-30T03:00:00.000Z")];
  const fake = async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)); seen.push({ url, headers: new Headers(init.headers), body });
    if (new Headers(init.headers).get("authorization") !== "ApiKey dGVzdDp0ZXN0") return new Response("{}", { status: 401 });
    const since = body.query?.bool?.filter?.[0]?.range?.["@timestamp"]?.gte ?? "";
    const page = all.filter((h) => h.fields["@timestamp"][0] >= since).slice(0, body.size);
    return new Response(JSON.stringify({ hits: { total: { value: all.length }, hits: page } }), { status: 200, headers: { "content-type": "application/json" } });
  };
  assert.match(await testApi(loadConnector(cid)!, fake), /Connected: Kibana accepted the API key \(3 alert\(s\)/);
  assert.equal(seen[0].url, "https://kibana.example.test/s/soc/api/detection_engine/signals/search");
  assert.equal(seen[0].headers.get("kbn-xsrf"), "true"); assert.equal(seen[0].body.size, 0);
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /3 new and \d+ updated observation\(s\)/);
  assert.equal(count("SELECT * FROM integ_obs WHERE product = 'elastic' AND connector_id = ?", cid), 3, "a window overlapping the last alert updates it, never duplicates it");
  assert.deepEqual(JSON.parse(get<{ cursor: string }>("SELECT cursor FROM integ_connectors WHERE id = ?", cid)!.cursor), { since: "2026-11-30T03:00:00.000Z" });
  assert.equal(get<{ format: string }>("SELECT format FROM integ_runs WHERE connector_id = ? AND kind = 'sync'", cid)!.format, "Elastic Security detection alerts API");
  assert.ok(!JSON.stringify(get("SELECT config FROM integ_connectors WHERE id = ?", cid)).includes("dGVzdDp0ZXN0"), "the key itself is never stored");
  process.env.RMF_INTEG_TEST_ELASTIC = "wrong";
  await assert.rejects(testApi(loadConnector(cid)!, fake), /HTTP 401/);
  delete process.env.RMF_INTEG_TEST_ELASTIC;
});

const inc = (n: number, mod: string, status = "Active") => ({ name: `inc-${n}`, properties: { title: `TEST incident ${n}`, severity: "High", status, incidentNumber: n, lastModifiedTimeUtc: mod, createdTimeUtc: mod, incidentUrl: `https://portal.azure.com/#incident/${n}` } });

test("Sentinel: client credentials, the documented list URL, newest first until older than the last sync, nextLink on the same host only", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_SENTINEL = "TEST-SECRET";
  const ids = { tenantId: "11111111-1111-1111-1111-111111111111", clientId: "22222222-2222-2222-2222-222222222222", subscriptionId: "33333333-3333-3333-3333-333333333333" };
  const cid = connector({ impl: "sentinel_api", product: "sentinel", system_id: system("TEST sentinel"), config: { cloud: "commercial", ...ids, clientSecretEnv: "RMF_INTEG_TEST_SENTINEL", resourceGroup: "rg-soc", workspace: "ws-soc" } });
  const seen: string[] = [];
  const pages: Record<string, unknown> = {
    first: { value: [inc(5, "2026-11-30T05:00:00Z"), inc(4, "2026-11-30T04:00:00Z")], nextLink: "https://management.azure.com/next?$skipToken=b" },
    b: { value: [inc(3, "2026-11-30T03:00:00Z", "Closed"), inc(1, "2020-01-01T00:00:00Z")], nextLink: "https://management.azure.com/next?$skipToken=c" },
  };
  const fake = async (url: string, init: RequestInit) => {
    seen.push(url);
    if (url.includes("/oauth2/v2.0/token")) {
      const p = new URLSearchParams(String(init.body));
      assert.equal(p.get("scope"), "https://management.azure.com/.default"); assert.equal(p.get("client_secret"), "TEST-SECRET");
      return new Response(JSON.stringify({ access_token: "TEST-TOKEN" }), { status: 200 });
    }
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer TEST-TOKEN");
    if (url.includes("$skipToken=c")) throw new Error("followed a page it should have stopped before");
    return new Response(JSON.stringify(url.includes("$skipToken=b") ? pages.b : pages.first), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /3 new and 0 updated observation\(s\)/, "stops at the incident older than the look-back");
  assert.equal(seen[0], `https://login.microsoftonline.com/${ids.tenantId}/oauth2/v2.0/token`);
  assert.equal(seen[1], `https://management.azure.com/subscriptions/${ids.subscriptionId}/resourceGroups/rg-soc/providers/Microsoft.OperationalInsights/workspaces/ws-soc/providers/Microsoft.SecurityInsights/incidents?api-version=2025-09-01&$orderby=properties/lastModifiedTimeUtc desc&$top=200`);
  assert.deepEqual(JSON.parse(get<{ cursor: string }>("SELECT cursor FROM integ_connectors WHERE id = ?", cid)!.cursor), { since: "2026-11-30T05:00:00Z" });
  assert.equal(count("SELECT * FROM integ_obs WHERE product = 'sentinel' AND connector_id = ? AND source_ref LIKE 'https://portal.azure.com/%'", cid), 3);
  // A nextLink to another host is not followed.
  pages.first = { value: [inc(6, "2026-11-30T06:00:00Z")], nextLink: "https://evil.example/next?$skipToken=x" };
  seen.length = 0;
  await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.ok(!seen.some((u) => u.includes("evil.example")));
  // Azure Government: the scope must be entered, since Microsoft's pages don't state it.
  const gov = connector({ impl: "sentinel_api", product: "sentinel", config: { cloud: "usgov", ...ids, clientSecretEnv: "RMF_INTEG_TEST_SENTINEL", resourceGroup: "rg", workspace: "ws1" } });
  await assert.rejects(testApi(loadConnector(gov)!, fake), /Azure Government token scope/);
  delete process.env.RMF_INTEG_TEST_SENTINEL;
});

test("Sentinel: a sync stopped by the page limit before the last sync's point is partial and names the gap", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_SENTINEL2 = "TEST-SECRET";
  const ids = { tenantId: "11111111-1111-1111-1111-111111111111", clientId: "22222222-2222-2222-2222-222222222222", subscriptionId: "33333333-3333-3333-3333-333333333333" };
  const cid = connector({ impl: "sentinel_api", product: "sentinel", system_id: system("TEST sentinel cap"), config: { cloud: "commercial", ...ids, clientSecretEnv: "RMF_INTEG_TEST_SENTINEL2", resourceGroup: "rg-soc", workspace: "ws-soc", lookbackDays: "3650" } });
  let n = 0;
  const fake = async (url: string) => {
    if (url.includes("/oauth2/v2.0/token")) return new Response(JSON.stringify({ access_token: "T" }), { status: 200 });
    n++; // always another page, every incident newer than the look-back
    return new Response(JSON.stringify({ value: [inc(10_000 - n, `2026-11-29T${String(23 - (n % 24)).padStart(2, "0")}:00:00Z`)], nextLink: `https://management.azure.com/next?$skipToken=${n}` }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.equal(n, 50);
  assert.match(r.message!, /Stopped at the page limit after 50 incidents/);
  assert.equal(get<{ status: string }>("SELECT status FROM integ_runs WHERE connector_id = ? ORDER BY id DESC", cid)!.status, "partial");
  delete process.env.RMF_INTEG_TEST_SENTINEL2;
});
