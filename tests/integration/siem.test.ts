// Elastic and Sentinel connectors through their full sync path against simulated servers (the fetcher is injected;
// the real one goes through the outbound guard). Checks the requests sent, paging, the saved position and storage.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { connector as loadConnector } from "../../src/lib/integ.ts";
import { testApi, syncApi } from "../../src/lib/integ-connectors.ts";
import { user, system, connector, count } from "./fixtures.ts";

const hit = (i: number, t: string) => ({ _id: `al-${i}`, fields: { "@timestamp": [t], "kibana.alert.rule.name": [`TEST rule ${i}`], "kibana.alert.severity": ["medium"], "kibana.alert.workflow_status": ["open"], "host.name": [`h${i}.example.test`] } });

test("Elastic: API key header, kbn-xsrf, space path, time windows from the latest alert, position saved", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_ELASTIC = "dGVzdDp0ZXN0";
  const cid = connector({ impl: "elastic_api", product: "elastic", system_id: system("TEST elastic"), config: { baseUrl: "https://kibana.example.test/", space: "soc", apiKeyEnv: "RMF_INTEG_TEST_ELASTIC", pageSize: "2" } });
  const seen: { url: string; headers: Headers; body: any }[] = [];
  // Inside the 7-day first-sync window whatever day the test runs.
  const at = (h: number) => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() - 1, h)).toISOString();
  const all = [hit(1, at(1)), hit(2, at(2)), hit(3, at(3))];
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
  assert.deepEqual(JSON.parse(get<{ cursor: string }>("SELECT cursor FROM integ_connectors WHERE id = ?", cid)!.cursor), { since: at(3) });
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
  // Inside the 7-day first-sync window whatever day the test runs.
  const at = (h: number) => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() - 1, h)).toISOString().replace(/\.\d{3}Z$/, "Z");
  const seen: string[] = [];
  const pages: Record<string, unknown> = {
    first: { value: [inc(5, at(5)), inc(4, at(4))], nextLink: "https://management.azure.com/next?$skipToken=b" },
    b: { value: [inc(3, at(3), "Closed"), inc(1, "2020-01-01T00:00:00Z")], nextLink: "https://management.azure.com/next?$skipToken=c" },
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
  assert.deepEqual(JSON.parse(get<{ cursor: string }>("SELECT cursor FROM integ_connectors WHERE id = ?", cid)!.cursor), { since: at(5) });
  assert.equal(count("SELECT * FROM integ_obs WHERE product = 'sentinel' AND connector_id = ? AND source_ref LIKE 'https://portal.azure.com/%'", cid), 3);
  // A nextLink to another host is not followed.
  pages.first = { value: [inc(6, at(6))], nextLink: "https://evil.example/next?$skipToken=x" };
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

test("QRadar: SEC token, Range paging, the changed-since filter, address and type lookups, cursor at the latest update", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_QRADAR = "TEST-TOKEN";
  const cid = connector({ impl: "qradar_api", product: "qradar", system_id: system("TEST qradar"), config: { baseUrl: "https://qradar.example.test/", tokenEnv: "RMF_INTEG_TEST_QRADAR", pageSize: "10" } });
  const offenses = Array.from({ length: 13 }, (_, i) => ({ id: 500 + i, description: `TEST offense ${i}`, offense_type: 3, status: "OPEN", severity: 6, start_time: 1764460800000, last_updated_time: 1764460800000 + i * 1000, source_address_ids: [1], local_destination_address_ids: [2] }));
  const seen: { url: string; h: Headers }[] = [];
  const fake = async (url: string, init: RequestInit) => {
    const h = new Headers(init.headers); seen.push({ url, h });
    if (h.get("sec") !== "TEST-TOKEN") return new Response("{}", { status: 401 });
    const u = new URL(url);
    const json = (b: unknown, extra: Record<string, string> = {}) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json", ...extra } });
    if (u.pathname === "/api/siem/offenses") {
      const m = /items=(\d+)-(\d+)/.exec(h.get("range") ?? "")!; const a = Number(m[1]), z = Number(m[2]);
      return json(offenses.slice(a, z + 1), { "content-range": `items ${a}-${Math.min(z, offenses.length - 1)}/${offenses.length}` });
    }
    if (u.pathname === "/api/siem/source_addresses") return json([{ id: 1, source_ip: "198.51.100.9" }]);
    if (u.pathname === "/api/siem/local_destination_addresses") return json([{ id: 2, local_destination_ip: "10.9.9.9" }]);
    if (u.pathname === "/api/siem/offense_types") return json([{ id: 3, name: "Destination IP" }]);
    return json([]);
  };
  assert.match(await testApi(loadConnector(cid)!, fake), /Connected: QRadar accepted the token \(13 offense\(s\)/);
  assert.equal(seen[0].h.get("range"), "items=0-0"); assert.equal(seen[0].h.get("accept"), "application/json"); assert.equal(seen[0].h.get("version"), "29.0");
  seen.length = 0;
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /13 new/);
  const offenseCalls = seen.filter((x) => new URL(x.url).pathname === "/api/siem/offenses");
  assert.deepEqual(offenseCalls.map((x) => x.h.get("range")), ["items=0-9", "items=10-19"]);
  assert.deepEqual([...new Set(seen.map((x) => x.h.get("version")))], ["29.0"], "every call asks for API 29.0 in the Version header");
  assert.match(new URL(offenseCalls[0].url).searchParams.get("filter")!, /^last_updated_time > \d+ and status != CLOSED$/);
  assert.equal(new URL(seen.find((x) => x.url.includes("source_addresses"))!.url).searchParams.get("filter"), "id in (1)");
  assert.equal(count("SELECT * FROM integ_obs WHERE product = 'qradar' AND connector_id = ? AND title LIKE 'Offense 5%'", cid), 13);
  assert.deepEqual(JSON.parse(get<{ cursor: string }>("SELECT cursor FROM integ_connectors WHERE id = ?", cid)!.cursor), { since: 1764460800000 + 12000 });
  assert.ok(get("SELECT 1 x FROM integ_assets WHERE ip = '10.9.9.9'"), "the local destination became the asset");
  delete process.env.RMF_INTEG_TEST_QRADAR;
});

test("Intune: client credentials, the documented list URL, nextLink followed on the same host, devices and compliance stored", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_INTUNE = "TEST-SECRET";
  const ids = { tenantId: "11111111-1111-1111-1111-111111111111", clientId: "22222222-2222-2222-2222-222222222222" };
  const cid = connector({ impl: "intune_api", product: "intune", system_id: system("TEST intune"), config: { cloud: "commercial", ...ids, clientSecretEnv: "RMF_INTEG_TEST_INTUNE" } });
  const seen: string[] = [];
  const d = (id: string, state: string) => ({ id, deviceName: `TEST-INT-${id}`, operatingSystem: "Windows", osVersion: "10", complianceState: state, lastSyncDateTime: new Date().toISOString() });
  const fake = async (url: string, init: RequestInit) => {
    seen.push(url);
    if (url.includes("/oauth2/v2.0/token")) { assert.equal(new URLSearchParams(String(init.body)).get("scope"), "https://graph.microsoft.com/.default"); return new Response(JSON.stringify({ access_token: "T" }), { status: 200 }); }
    if (url.includes("skiptoken=2")) return new Response(JSON.stringify({ value: [d("3", "compliant")], "@odata.nextLink": "https://evil.example/v1.0/x" }), { status: 200 });
    return new Response(JSON.stringify({ value: [d("1", "noncompliant"), d("2", "inGracePeriod")], "@odata.nextLink": "https://graph.microsoft.com/v1.0/deviceManagement/managedDevices?$skiptoken=2" }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /3 new/);
  assert.equal(seen[1], "https://graph.microsoft.com/v1.0/deviceManagement/managedDevices");
  assert.ok(!seen.some((u) => u.includes("evil.example")), "a nextLink to another host is not followed");
  assert.equal(count("SELECT * FROM integ_obs WHERE product = 'intune' AND connector_id = ? AND type = 'configuration'", cid), 3);
  const gov = connector({ impl: "intune_api", product: "intune", config: { cloud: "dod", ...ids, clientSecretEnv: "RMF_INTEG_TEST_INTUNE" } });
  await assert.rejects(testApi(loadConnector(gov)!, fake), /GCC High or DoD/);
  delete process.env.RMF_INTEG_TEST_INTUNE;
});

test("Graph security alerts: SecurityAlert scope, alerts_v2 with the changed-since filter, nextLink, products, cursor", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_GRAPHSEC = "TEST-SECRET";
  const ids = { tenantId: "11111111-1111-1111-1111-111111111111", clientId: "22222222-2222-2222-2222-222222222222" };
  const cid = connector({ impl: "graph_alerts_api", product: "defender_xdr", system_id: system("TEST graph alerts"), config: { cloud: "commercial", ...ids, clientSecretEnv: "RMF_INTEG_TEST_GRAPHSEC", sources: "microsoftDefenderForOffice365, microsoftDefenderForEndpoint" } });
  const seen: string[] = [];
  const a = (id: string, src: string, upd: string) => ({ id, title: `TEST alert ${id}`, severity: "high", status: "new", serviceSource: src, createdDateTime: upd, lastUpdateDateTime: upd, evidence: [] });
  const fake = async (url: string) => {
    seen.push(url);
    if (url.includes("/oauth2/v2.0/token")) return new Response(JSON.stringify({ access_token: "T" }), { status: 200 });
    if (url.includes("skiptoken=2")) return new Response(JSON.stringify({ value: [a("g3", "microsoftDefenderForEndpoint", "2026-11-29T12:00:00Z")] }), { status: 200 });
    return new Response(JSON.stringify({ value: [a("g1", "microsoftDefenderForOffice365", "2026-11-29T10:00:00Z"), a("g2", "microsoftDefenderForEndpoint", "2026-11-29T11:00:00Z")], "@odata.nextLink": "https://graph.microsoft.com/v1.0/security/alerts_v2?$skiptoken=2" }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /3 new/);
  const q = new URL(seen[1]);
  assert.equal(q.pathname, "/v1.0/security/alerts_v2");
  assert.match(q.searchParams.get("$filter")!, /^lastUpdateDateTime ge \S+ and \(serviceSource eq 'microsoftDefenderForOffice365' or serviceSource eq 'microsoftDefenderForEndpoint'\)$/);
  assert.equal(count("SELECT * FROM integ_obs WHERE product = 'defender_o365' AND connector_id = ?", cid), 1);
  assert.equal(count("SELECT * FROM integ_obs WHERE product = 'defender_endpoint' AND connector_id = ?", cid), 2);
  assert.deepEqual(JSON.parse(get<{ cursor: string }>("SELECT cursor FROM integ_connectors WHERE id = ?", cid)!.cursor), { since: "2026-11-29T12:00:00Z" });
  delete process.env.RMF_INTEG_TEST_GRAPHSEC;
});

test("Entra accounts: $select with signInActivity at 500 a page, nextLink, identities and inactive-account findings stored", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_ENTRA = "TEST-SECRET";
  const ids = { tenantId: "11111111-1111-1111-1111-111111111111", clientId: "22222222-2222-2222-2222-222222222222" };
  const cid = connector({ impl: "entra_users_api", product: "entra_id", system_id: system("TEST entra"), config: { cloud: "commercial", ...ids, clientSecretEnv: "RMF_INTEG_TEST_ENTRA", inactiveDays: "30" } });
  const seen: string[] = [];
  const old = new Date(Date.now() - 60 * 86400000).toISOString(), recent = new Date().toISOString();
  const usr = (id: string, last: string) => ({ id, userPrincipalName: `${id}@entra.example.test`, accountEnabled: true, userType: "Member", createdDateTime: "2024-01-01T00:00:00Z", signInActivity: { lastSuccessfulSignInDateTime: last } });
  const fake = async (url: string) => {
    seen.push(url);
    if (url.includes("/oauth2/v2.0/token")) return new Response(JSON.stringify({ access_token: "T" }), { status: 200 });
    if (url.includes("skiptoken=2")) return new Response(JSON.stringify({ value: [usr("e3", recent)] }), { status: 200 });
    return new Response(JSON.stringify({ value: [usr("e1", old), usr("e2", recent)], "@odata.nextLink": "https://graph.microsoft.com/v1.0/users?$skiptoken=2" }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /3 new/);
  const q = new URL(seen[1]);
  assert.equal(q.pathname, "/v1.0/users"); assert.equal(q.searchParams.get("$top"), "500"); assert.match(q.searchParams.get("$select")!, /signInActivity/);
  assert.equal(count("SELECT * FROM integ_identities WHERE upn LIKE '%@entra.example.test'"), 3);
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 1, "only the account idle 60 days is open");
  delete process.env.RMF_INTEG_TEST_ENTRA;
});

test("Okta accounts: SSWS token, limit 200, Link rel=next on the same host, identities and findings stored", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_OKTA = "TEST-TOKEN";
  const cid = connector({ impl: "okta_users_api", product: "okta", system_id: system("TEST okta"), config: { baseUrl: "https://ex.okta.test", tokenEnv: "RMF_INTEG_TEST_OKTA", inactiveDays: "30" } });
  const seen: { url: string; auth: string | null }[] = [];
  const old = new Date(Date.now() - 60 * 86400000).toISOString();
  const usr = (id: string, last: string | null) => ({ id, status: "ACTIVE", created: "2024-01-01T00:00:00.000Z", lastLogin: last, profile: { login: `${id}@okta.example.test` } });
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, auth: new Headers(init.headers).get("authorization") });
    if (url.includes("after=2")) return new Response(JSON.stringify([usr("o3", new Date().toISOString())]), { status: 200, headers: { link: '<https://evil.example/api/v1/users?after=3>; rel="next"' } });
    return new Response(JSON.stringify([usr("o1", old), usr("o2", new Date().toISOString())]), { status: 200, headers: { link: '<https://ex.okta.test/api/v1/users?limit=200>; rel="self", <https://ex.okta.test/api/v1/users?after=2&limit=200>; rel="next"' } });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /3 new/);
  assert.equal(seen[0].url, "https://ex.okta.test/api/v1/users?limit=200"); assert.equal(seen[0].auth, "SSWS TEST-TOKEN");
  assert.ok(!seen.some((x) => x.url.includes("evil.example")));
  assert.equal(count("SELECT * FROM integ_identities WHERE upn LIKE '%@okta.example.test'"), 3);
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 1);
  delete process.env.RMF_INTEG_TEST_OKTA;
});

test("PingOne accounts: regional token and API hosts, limit 200, _links.next on the same host, identities and findings stored", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_PING = "TEST-SECRET";
  const env = "11111111-2222-3333-4444-555555555555";
  const cid = connector({ impl: "ping_users_api", product: "ping", system_id: system("TEST ping"), config: { region: "EU", envId: env, clientId: "TEST-CLIENT", clientSecretEnv: "RMF_INTEG_TEST_PING", inactiveDays: "30" } });
  const seen: { url: string; auth: string | null; body: string }[] = [];
  const old = new Date(Date.now() - 60 * 86400000).toISOString();
  const usr = (id: string, last: string | null, enabled = true) => ({ id, username: `${id}@ping.example.test`, enabled, createdAt: "2024-01-01T00:00:00.000Z", ...(last ? { lastSignOn: { at: last, remoteIp: "192.0.2.1" } } : {}), account: { status: "OK", canAuthenticate: true } });
  const users = `https://api.pingone.eu/v1/environments/${env}/users`;
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, auth: new Headers(init.headers).get("authorization"), body: String(init.body ?? "") });
    if (url.endsWith("/as/token")) return new Response(JSON.stringify({ access_token: "TEST-TOKEN", token_type: "Bearer", expires_in: 3600 }), { status: 200 });
    if (url.includes("cursor=2")) return new Response(JSON.stringify({ _links: { self: { href: url }, next: { href: "https://evil.example/next" } }, _embedded: { users: [usr("p3", null, false)] }, count: 4, size: 1 }), { status: 200 });
    return new Response(JSON.stringify({ _links: { self: { href: url }, next: { href: `${users}?limit=200&cursor=2` } }, _embedded: { users: [usr("p1", old), usr("p2", new Date().toISOString())] }, count: 4, size: 2 }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /2 new and 0 updated/);
  assert.equal(seen[0].url, `https://auth.pingone.eu/${env}/as/token`); assert.match(seen[0].body, /grant_type=client_credentials/);
  assert.equal(seen[1].url, `${users}?limit=200`); assert.equal(seen[1].auth, "Bearer TEST-TOKEN");
  assert.ok(!seen.some((x) => x.url.includes("evil.example")));
  assert.equal(count("SELECT * FROM integ_identities WHERE upn LIKE '%@ping.example.test'"), 3);
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 1, "p1 idle 60 days; p3 disabled");
  assert.match(String(get<{ messages: string }>("SELECT messages FROM integ_runs WHERE connector_id = ? ORDER BY id DESC LIMIT 1", cid)?.messages ?? ""), /reported 4 users but 3 were read/);
  delete process.env.RMF_INTEG_TEST_PING;
});

test("Proofpoint TAP: Basic auth, issues endpoint, hour intervals from the cursor, every threat status, alerts stored", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_TAP_P = "TEST-PRINCIPAL"; process.env.RMF_INTEG_TEST_TAP_S = "TEST-SECRET";
  const cid = connector({ impl: "proofpoint_tap_api", product: "proofpoint", system_id: system("TEST tap"), config: { principalEnv: "RMF_INTEG_TEST_TAP_P", secretEnv: "RMF_INTEG_TEST_TAP_S", events: "issues", lookbackHours: "3" } });
  const seen: { url: string; auth: string | null }[] = [];
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, auth: new Headers(init.headers).get("authorization") });
    const first = seen.length === 1;
    return new Response(JSON.stringify({ queryEndTime: "2026-11-30T11:00:00Z", messagesDelivered: first ? [{ GUID: "g1", messageTime: new Date().toISOString(), subject: "TEST", recipient: ["a@example.test"], threatsInfoMap: [{ threatID: "t1", classification: "phish", threatStatus: "active" }] }] : [], messagesBlocked: [], clicksPermitted: [], clicksBlocked: [] }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /1 new and 0 updated/);
  assert.equal(seen.length, 3, "three one-hour intervals");
  assert.equal(seen[0].auth, `Basic ${Buffer.from("TEST-PRINCIPAL:TEST-SECRET").toString("base64")}`);
  const u0 = new URL(seen[0].url);
  assert.equal(u0.origin + u0.pathname, "https://tap-api-v2.proofpoint.com/v2/siem/issues");
  assert.deepEqual(u0.searchParams.getAll("threatStatus"), ["active", "cleared", "falsePositive"]); assert.equal(u0.searchParams.get("format"), "json");
  const [a0, b0] = u0.searchParams.get("interval")!.split("/"); assert.equal(Date.parse(b0) - Date.parse(a0), 3_600_000);
  const cur = JSON.parse(get<{ cursor: string }>("SELECT cursor FROM integ_connectors WHERE id = ?", cid)!.cursor);
  assert.equal(cur.since, Date.parse(new URL(seen[2].url).searchParams.get("interval")!.split("/")[1]));
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 1);
  delete process.env.RMF_INTEG_TEST_TAP_P; delete process.env.RMF_INTEG_TEST_TAP_S;
});

test("SailPoint accounts: token, limit 250 with offset and X-Total-Count, orphaned account stored as an open finding", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_SP = "TEST-SECRET";
  const cid = connector({ impl: "sailpoint_accounts_api", product: "sailpoint", system_id: system("TEST sailpoint"), config: { baseUrl: "https://test.api.identitynow.test", clientId: "TEST-CLIENT", clientSecretEnv: "RMF_INTEG_TEST_SP" } });
  const seen: { url: string; auth: string | null }[] = [];
  const acct = (i: number, o: Record<string, unknown> = {}) => ({ id: `sp${i}`, name: `sp.user${i}`, sourceId: "s1", sourceName: "TEST LDAP", nativeIdentity: `uid=sp${i}`, disabled: false, locked: false, systemAccount: false, uncorrelated: false, identityState: "ACTIVE", attributes: {}, authoritative: false, ...o });
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, auth: new Headers(init.headers).get("authorization") });
    if (url.endsWith("/oauth/token")) return new Response(JSON.stringify({ access_token: "TEST-TOKEN" }), { status: 200 });
    const off = Number(new URL(url).searchParams.get("offset"));
    const page = off === 0 ? Array.from({ length: 250 }, (_, i) => acct(i)) : [acct(250, { uncorrelated: true })];
    return new Response(JSON.stringify(page), { status: 200, headers: off === 0 ? { "x-total-count": "251" } : {} });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /251 new and 0 updated/);
  assert.equal(seen[0].url, "https://test.api.identitynow.test/oauth/token");
  assert.equal(seen[1].url, "https://test.api.identitynow.test/v3/accounts?limit=250&offset=0&count=true"); assert.equal(seen[1].auth, "Bearer TEST-TOKEN");
  assert.equal(seen[2].url, "https://test.api.identitynow.test/v3/accounts?limit=250&offset=250&count=false");
  assert.equal(seen.length, 3, "stops when the total is reached");
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 1);
  delete process.env.RMF_INTEG_TEST_SP;
});

test("Trellix ePO: Basic auth, core.executeQuery on EPOLeafNode in JSON, stale agent stored under the ESS / HBSS product", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_EPO = "TEST-PASSWORD";
  const cid = connector({ impl: "epo_api", product: "ess_hbss", system_id: system("TEST epo"), config: { baseUrl: "https://epo.example.test:8443", username: "TEST-READER", passwordEnv: "RMF_INTEG_TEST_EPO", staleDays: "7" } });
  const seen: { url: string; auth: string | null }[] = [];
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, auth: new Headers(init.headers).get("authorization") });
    return new Response("OK:\r\n" + JSON.stringify([
      { "EPOLeafNode.NodeName": "TEST-A", "EPOLeafNode.LastUpdate": new Date().toISOString(), "EPOLeafNode.ManagedState": 1, "EPOLeafNode.AgentGUID": "G-A" },
      { "EPOLeafNode.NodeName": "TEST-B", "EPOLeafNode.LastUpdate": new Date(Date.now() - 30 * 86400000).toISOString(), "EPOLeafNode.ManagedState": 1, "EPOLeafNode.AgentGUID": "G-B" }]), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /2 new and 0 updated/);
  const u0 = new URL(seen[0].url);
  assert.equal(u0.origin + u0.pathname, "https://epo.example.test:8443/remote/core.executeQuery");
  assert.equal(u0.searchParams.get("target"), "EPOLeafNode"); assert.equal(u0.searchParams.get(":output"), "json");
  assert.match(u0.searchParams.get("select")!, /^\(select EPOLeafNode\.NodeName EPOLeafNode\.LastUpdate .*EPOComputerProperties\.Description\)$/);
  assert.equal(seen[0].auth, `Basic ${Buffer.from("TEST-READER:TEST-PASSWORD").toString("base64")}`);
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 1);
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND product = 'ess_hbss'", cid), 2);
  delete process.env.RMF_INTEG_TEST_EPO;
});

test("HCL BigFix: Basic auth, three relevance queries in JSON, assets, patch vulnerabilities and not-detected on the next sync", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_BF = "TEST-PASSWORD";
  const cid = connector({ impl: "bigfix_api", product: "bigfix", system_id: system("TEST bigfix"), config: { baseUrl: "https://bigfix.example.test:52311", username: "TEST-OP", passwordEnv: "RMF_INTEG_TEST_BF", scope: "cve" } });
  const seen: { url: string; auth: string | null }[] = [];
  let relevant = "201||Patches/1;;Patches/2";
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, auth: new Headers(init.headers).get("authorization") });
    const rel = decodeURIComponent(new URL(url).search.match(/relevance=([^&]*)/)![1]);
    const result = rel.endsWith("of bes computers") && rel.includes("last report times") ? [`201||${new Date().toUTCString()}||Win||11||10.9.9.9||h201.example.test||H201`]
      : rel.includes("of bes fixlets whose") ? ["Patches||1||Critical||CVE-2026-1000||||TEST patch one", "Patches||2||Moderate||CVE-2026-2000||||TEST patch two"] : [relevant];
    return new Response(JSON.stringify({ result, plural: true, type: "string", evaltime_ms: 1 }), { status: 200 });
  };
  let r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /3 new and 0 updated/);
  assert.equal(seen.length, 3);
  assert.ok(seen.every((x) => x.url.startsWith("https://bigfix.example.test:52311/api/query?relevance=") && x.url.endsWith("&output=json") && !x.url.includes("+")));
  assert.equal(seen[0].auth, `Basic ${Buffer.from("TEST-OP:TEST-PASSWORD").toString("base64")}`);
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.type = 'vulnerability' AND f.status = 'Open'", cid), 2);
  relevant = "201||Patches/1";
  r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.type = 'vulnerability' AND f.status = 'Open'", cid), 1, "patch two no longer relevant");
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Closed'", cid), 0, "never closed by absence");
  delete process.env.RMF_INTEG_TEST_BF;
});

test("SonarQube: Bearer token, projects of the organization, security issues paged at 500, project re-checked when complete", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_SONAR = "TEST-TOKEN";
  const cid = connector({ impl: "sonar_api", product: "sonarqube", system_id: system("TEST sonar"), config: { baseUrl: "https://sonar.example.test", organization: "test-org", tokenEnv: "RMF_INTEG_TEST_SONAR" } });
  const seen: { url: string; auth: string | null }[] = [];
  const iss = (n: number) => ({ key: `k${n}`, project: "p1", component: "p1:src/a.js", rule: "jssecurity:S1", message: `TEST ${n}`, issueStatus: "OPEN", impacts: [{ softwareQuality: "SECURITY", severity: "HIGH" }] });
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, auth: new Headers(init.headers).get("authorization") });
    const u = new URL(url);
    if (u.pathname === "/api/projects/search") return new Response(JSON.stringify({ paging: { pageIndex: 1, pageSize: 500, total: 1 }, components: [{ key: "p1", name: "TEST" }] }), { status: 200 });
    const page = Number(u.searchParams.get("p"));
    return new Response(JSON.stringify({ paging: { pageIndex: page, pageSize: 500, total: 501 }, issues: page === 1 ? Array.from({ length: 500 }, (_, i) => iss(i)) : [iss(500)], components: [] }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /501 new and 0 updated/);
  assert.equal(seen[0].url, "https://sonar.example.test/api/projects/search?ps=500&p=1&organization=test-org"); assert.equal(seen[0].auth, "Bearer TEST-TOKEN");
  const q = new URL(seen[1].url).searchParams;
  assert.equal(q.get("componentKeys"), "p1"); assert.equal(q.get("impactSoftwareQualities"), "SECURITY"); assert.equal(q.get("issueStatuses"), "OPEN,CONFIRMED,FALSE_POSITIVE,ACCEPTED,FIXED,DEFERRED"); assert.equal(q.get("ps"), "500");
  assert.equal(seen.length, 3, "stops when the total is read");
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 501);
  delete process.env.RMF_INTEG_TEST_SONAR;
});

test("CyberArk: logon, accounts paged by offset with limit 1000, logoff even after an error, secrets never stored", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_CA = "TEST-PASSWORD";
  const cid = connector({ impl: "cyberark_accounts_api", product: "cyberark", system_id: system("TEST cyberark"), config: { baseUrl: "https://pvwa.example.test", method: "LDAP", username: "TEST-AUDITOR", passwordEnv: "RMF_INTEG_TEST_CA" } });
  const seen: { url: string; method: string; auth: string | null; body: string }[] = [];
  const acct = (i: number, sm: Record<string, unknown> = {}) => ({ id: `${i}_1`, userName: `adm${i}`, address: "db.example.test", safeName: "TEST", secret: "TEST-NOT-A-SECRET", secretManagement: { automaticManagementEnabled: true, status: "Success", ...sm } });
  let fail = false;
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, method: init.method ?? "GET", auth: new Headers(init.headers).get("authorization"), body: String(init.body ?? "") });
    if (url.endsWith("/Logon/")) return new Response(JSON.stringify("TEST-SESSION"), { status: 200 });
    if (url.endsWith("/Logoff/")) return new Response("{}", { status: 200 });
    if (fail) return new Response("TEST bad request", { status: 400 });
    const off = Number(new URL(url).searchParams.get("offset"));
    return new Response(JSON.stringify({ value: off === 0 ? Array.from({ length: 1000 }, (_, i) => acct(i)) : [acct(1000, { status: "Failure" })], count: 1001 }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /1001 new and 0 updated/);
  assert.equal(seen[0].url, "https://pvwa.example.test/PasswordVault/API/auth/LDAP/Logon/"); assert.equal(seen[0].method, "POST");
  assert.deepEqual(JSON.parse(seen[0].body), { username: "TEST-AUDITOR", password: "TEST-PASSWORD" });
  assert.equal(seen[1].url, "https://pvwa.example.test/PasswordVault/API/Accounts?offset=0&limit=1000"); assert.equal(seen[1].auth, "TEST-SESSION");
  assert.equal(seen[2].url, "https://pvwa.example.test/PasswordVault/API/Accounts?offset=1000&limit=1000");
  assert.equal(seen[3].url, "https://pvwa.example.test/PasswordVault/API/Auth/Logoff/"); assert.equal(seen.length, 4);
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 1);
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND raw LIKE '%TEST-NOT-A-SECRET%'", cid), 0, "the secret is never stored");
  fail = true; seen.length = 0;
  await assert.rejects(syncApi(admin, loadConnector(cid)!, {}, fake), /HTTP 400/);
  assert.ok(seen.some((x) => x.url.endsWith("/Logoff/")), "the session is logged off even when a call fails");
  delete process.env.RMF_INTEG_TEST_CA;
});

test("Delinea Secret Server: password grant token, Search Secrets paged by nextSkip, out-of-sync secret stored open", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_SS = "TEST-PASSWORD";
  const cid = connector({ impl: "delinea_secrets_api", product: "delinea", system_id: system("TEST delinea"), config: { baseUrl: "https://ss.example.test/SecretServer", username: "TEST\\auditor", passwordEnv: "RMF_INTEG_TEST_SS", flagManual: "no" } });
  const seen: { url: string; auth: string | null; body: string }[] = [];
  const sec = (i: number, o: Record<string, unknown> = {}) => ({ id: i, name: `TEST ${i}`, active: true, isOutOfSync: false, lastHeartBeatStatus: "Success", ...o });
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, auth: new Headers(init.headers).get("authorization"), body: String(init.body ?? "") });
    if (url.endsWith("/oauth2/token")) return new Response(JSON.stringify({ access_token: "TEST-TOKEN", token_type: "bearer", expires_in: 1200 }), { status: 200 });
    const skip = Number(new URL(url).searchParams.get("skip"));
    return new Response(JSON.stringify(skip === 0 ? { records: [sec(1), sec(2, { isOutOfSync: true })], hasNext: true, nextSkip: 2, total: 3 } : { records: [sec(3)], hasNext: false, nextSkip: 3, total: 3 }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /3 new and 0 updated/);
  assert.equal(seen[0].url, "https://ss.example.test/SecretServer/oauth2/token");
  const form = new URLSearchParams(seen[0].body); assert.equal(form.get("grant_type"), "password"); assert.equal(form.get("username"), "TEST\\auditor");
  const q = new URL(seen[1].url);
  assert.equal(q.pathname, "/SecretServer/api/v2/secrets"); assert.equal(q.searchParams.get("take"), "500"); assert.equal(q.searchParams.get("filter.includeInactive"), "false"); assert.equal(seen[1].auth, "Bearer TEST-TOKEN");
  assert.equal(new URL(seen[2].url).searchParams.get("skip"), "2"); assert.equal(seen.length, 3);
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 1);
  delete process.env.RMF_INTEG_TEST_SS;
});

test("Tenable OT Security: X-APIKeys, GraphQL assets with the hidden filter and cursor, plugin details, vulnerabilities stored", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_TOT = "TEST-KEY";
  const cid = connector({ impl: "tenable_ot_api", product: "tenable_ot", system_id: system("TEST tenable ot"), config: { baseUrl: "https://ot.example.test", apiKeyEnv: "RMF_INTEG_TEST_TOT" } });
  const seen: { url: string; key: string | null; body: any }[] = [];
  const fake = async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    seen.push({ url, key: new Headers(init.headers).get("x-apikeys"), body });
    if (body.query.startsWith("query plugins")) return new Response(JSON.stringify({ data: { plugins: { pageInfo: { endCursor: null }, nodes: [{ id: 1, name: "TEST", severity: "Critical", details: { refs: [{ name: "CVE", value: "CVE-2026-2222" }], cvssV3BaseScore: "9.8" } }] } } }), { status: 200 });
    return new Response(JSON.stringify({ data: { assets: { pageInfo: { endCursor: "c1" }, count: 2, nodes: [
      { id: "u-1", name: "TEST HMI", ips: { nodes: ["10.30.0.1"] }, macs: { nodes: [] }, plugins: { nodes: [{ id: 1, name: "TEST crit", severity: "Critical" }] } },
      { id: "u-2", name: "TEST PLC", ips: { nodes: ["10.30.0.2"] }, macs: { nodes: [] }, plugins: { nodes: [] } }] } } }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /1 new and 0 updated/);
  assert.equal(seen[0].url, "https://ot.example.test/graphql"); assert.equal(seen[0].key, "key=TEST-KEY");
  assert.deepEqual(seen[0].body.variables.filter, { op: "Equal", field: "hidden", values: "false" }); assert.equal(seen[0].body.variables.limit, 200);
  assert.equal(seen.length, 2, "assets complete by count, then one plugins page");
  assert.equal(get<{ cves: string }>("SELECT f.cves FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ?", cid)!.cves, '["CVE-2026-2222"]');
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open' AND f.severity = 'critical'", cid), 1);
  delete process.env.RMF_INTEG_TEST_TOT;
});

test("Splunk SOAR: ph-auth-token, newest containers by id with type and label filters, status change on the next sync", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_SOAR = "TEST-TOKEN";
  const cid = connector({ impl: "soar_api", product: "splunk_soar", system_id: system("TEST soar"), config: { baseUrl: "https://soar.example.test", tokenEnv: "RMF_INTEG_TEST_SOAR", containerType: "case", labels: "incident, TEST label" } });
  const seen: { url: string; token: string | null }[] = [];
  let st = "open";
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, token: new Headers(init.headers).get("ph-auth-token") });
    return new Response(JSON.stringify({ count: 2, num_pages: 1, data: [{ id: 9, name: "TEST case", status: st, severity: "high", label: "incident", container_type: "case" }, { id: 8, name: "TEST other", status: "new", severity: "low", label: "incident", container_type: "case" }] }), { status: 200 });
  };
  let r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /2 new and 0 updated/);
  const q = new URL(seen[0].url).searchParams;
  assert.equal(new URL(seen[0].url).pathname, "/rest/container"); assert.equal(seen[0].token, "TEST-TOKEN");
  assert.equal(q.get("sort"), "id"); assert.equal(q.get("order"), "desc"); assert.equal(q.get("page"), "0"); assert.equal(q.get("page_size"), "200");
  assert.equal(q.get("_filter_container_type"), '"case"'); assert.equal(q.get("_filter_label__in"), '["incident", "TEST label"]');
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 2);
  st = "closed";
  r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND source_id = ? AND status_orig = ?", cid, "soar:9", "closed"), 1, "the closed status comes through");
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 1);
  delete process.env.RMF_INTEG_TEST_SOAR;
});

test("Cortex XSOAR: API key and key ID headers, incidents search paged by page and size, stored as alerts", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_XSOAR = "TEST-KEY";
  const cid = connector({ impl: "xsoar_api", product: "xsoar", system_id: system("TEST xsoar"), config: { baseUrl: "https://api-test.xdr.example.test/xsoar", apiKeyEnv: "RMF_INTEG_TEST_XSOAR", keyId: "7", maxIncidents: "600" } });
  const seen: { url: string; auth: string | null; id: string | null; body: any }[] = [];
  const inc = (n: number) => ({ id: String(n), name: `TEST ${n}`, status: n === 0 ? 1 : 2, severity: 3 });
  const fake = async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)); const h = new Headers(init.headers);
    seen.push({ url, auth: h.get("authorization"), id: h.get("x-xdr-auth-id"), body });
    const start = body.filter.page * body.filter.size;
    return new Response(JSON.stringify({ total: 700, data: Array.from({ length: Math.max(0, Math.min(body.filter.size, 700 - start)) }, (_, i) => inc(start + i)) }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /600 new and 0 updated/);
  assert.equal(seen[0].url, "https://api-test.xdr.example.test/xsoar/incidents/search"); assert.equal(seen[0].auth, "TEST-KEY"); assert.equal(seen[0].id, "7");
  assert.deepEqual(seen[0].body, { filter: { query: "-category:job", page: 0, size: 500, sort: [{ field: "modified", asc: false }] } });
  assert.equal(seen[1].body.filter.page, 1); assert.equal(seen.length, 2, "stops at the configured 600");
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 1);
  delete process.env.RMF_INTEG_TEST_XSOAR;
});

test("Mimecast: client credentials token, SIEM stream per event type, nextPage token kept for the next sync", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_MC = "TEST-SECRET";
  const cid = connector({ impl: "mimecast_api", product: "mimecast", system_id: system("TEST mimecast"), config: { gateway: "us", clientId: "TEST-CLIENT", clientSecretEnv: "RMF_INTEG_TEST_MC" } });
  const seen: { url: string; auth: string | null }[] = [];
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, auth: new Headers(init.headers).get("authorization") });
    if (url.endsWith("/oauth/token")) return new Response(JSON.stringify({ access_token: "TEST-TOKEN", token_type: "Bearer", expires_in: 1800 }), { status: 200 });
    const q = new URL(url).searchParams, type = q.get("types")!;
    const value = type === "impersonation protect" ? [{ aggregateId: `agg-${q.get("nextPage") ?? "first"}`, eventType: type, action: "None", recipients: "a@example.test", timestamp: Date.now() }] : [];
    return new Response(JSON.stringify({ value, "@nextPage": `tok-${type.split(" ")[0]}-${q.get("nextPage") ? 2 : 1}`, pageSize: 100, isCaughtUp: true }), { status: 200 });
  };
  let r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /1 new and 0 updated/);
  assert.equal(seen[0].url, "https://us-api.services.mimecast.com/oauth/token");
  const q1 = new URL(seen[1].url).searchParams;
  assert.equal(new URL(seen[1].url).pathname, "/siem/v1/events/cg"); assert.equal(q1.get("types"), "url protect"); assert.equal(q1.get("pageSize"), "100"); assert.ok(q1.get("dateRangeStartsAt")); assert.equal(seen[1].auth, "Bearer TEST-TOKEN");
  assert.equal(seen.length, 4, "token, then one call per event type when caught up");
  seen.length = 0;
  r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.equal(new URL(seen[3].url).searchParams.get("nextPage"), "tok-impersonation-1", "the saved token is used"); assert.equal(new URL(seen[3].url).searchParams.get("dateRangeStartsAt"), null);
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 2);
  delete process.env.RMF_INTEG_TEST_MC;
});

test("Symantec DLP: Basic then JSESSIONID, pages by creation date without repeats, cursor resumes after the last incident", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_SD_PWD = "TEST-PWD";
  const cid = connector({ impl: "symantec_dlp_api", product: "symantec_dlp", system_id: system("TEST symantec dlp"), config: { baseUrl: "https://enforce.example.test:8443/ProtectManager", username: "rampapi", passwordEnv: "RMF_INTEG_TEST_SD_PWD" } });
  const all = Array.from({ length: 1001 }, (_, i) => ({ incidentId: i + 1, creationDate: `2026-11-30T10:${String(Math.floor(i / 60) % 60).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`, severityId: 2, incidentStatusName: "New", policyName: "PII" }));
  const seen: { url: string; h: Headers; body: any }[] = [];
  const fake = async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)); seen.push({ url, h: new Headers(init.headers), body });
    const since = body.filter.operandTwoValues[0];
    const rows = all.filter((r) => r.creationDate >= since).slice(0, body.limit);
    return new Response(JSON.stringify({ incidents: rows }), { status: 200, headers: { "set-cookie": "JSESSIONID=TEST-SESSION; Path=/ProtectManager; Secure; HttpOnly" } });
  };
  const c0 = loadConnector(cid)!;
  run("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ since: "2026-11-30T00:00:00" }), cid);
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.ok(c0);
  assert.match(r.message!, /1001 new and 0 updated/);
  assert.equal(seen[0].url, "https://enforce.example.test:8443/ProtectManager/webservices/v2/incidents");
  assert.equal(seen[0].h.get("authorization"), `Basic ${Buffer.from("rampapi:TEST-PWD").toString("base64")}`); assert.equal(seen[0].h.get("cookie"), null);
  assert.equal(seen[1].h.get("cookie"), "JSESSIONID=TEST-SESSION");
  assert.equal(seen[1].body.filter.operandTwoValues[0], all[999].creationDate, "the next page starts at the last creation time read");
  const cur = JSON.parse(loadConnector(cid)!.cursor!);
  assert.equal(cur.since, all[1000].creationDate); assert.deepEqual(cur.ids, ["1001"]);
  seen.length = 0;
  const again = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(again.message!, /0 new and 0 updated/, "the last incident is not read twice");
  delete process.env.RMF_INTEG_TEST_SD_PWD;
});

test("Forcepoint DLP: header sign-in once, Bearer access token, busy window split, 420 is empty, cursor saved", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_FP_PWD = "TEST-PWD";
  const cid = connector({ impl: "forcepoint_dlp_api", product: "forcepoint_dlp", system_id: system("TEST forcepoint"), config: { baseUrl: "https://dlp.example.test:9443", username: "rampapp", passwordEnv: "RMF_INTEG_TEST_FP_PWD", kinds: "INCIDENTS", lookbackDays: "1" } });
  const seen: { url: string; h: Headers; body: any }[] = [];
  let n = 0;
  const fake = async (url: string, init: RequestInit) => {
    const h = new Headers(init.headers); seen.push({ url, h, body: init.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith("/auth/refresh-token")) return new Response(JSON.stringify({ refresh_token: "TEST-R", access_token: "TEST-A", token_type: "JWT" }), { status: 200 });
    n++;
    if (n === 1) return new Response(JSON.stringify({ incidents: [{ id: 1, status: "NEW", severity: "HIGH" }], total_count: 2, total_returned: 1 }), { status: 200 });
    if (n === 2) return new Response(JSON.stringify({ incidents: [{ id: 1, status: "NEW", severity: "HIGH" }], total_count: 1, total_returned: 1 }), { status: 200 });
    if (n === 3) return new Response(JSON.stringify({ incidents: [{ id: 2, status: "NEW", severity: "LOW" }], total_count: 1, total_returned: 1 }), { status: 200 });
    return new Response(JSON.stringify({ incidents: [], total_count: 0, total_returned: 0, not_found_ids: [] }), { status: 420 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /2 new and 0 updated/);
  assert.equal(seen[0].url, "https://dlp.example.test:9443/dlp/rest/v1/auth/refresh-token"); assert.equal(seen[0].h.get("username"), "rampapp"); assert.equal(seen[0].h.get("password"), "TEST-PWD");
  assert.equal(seen.filter((x) => x.url.includes("/auth/")).length, 1, "one sign-in; the access token from it is used");
  assert.equal(seen[1].h.get("authorization"), "Bearer TEST-A"); assert.equal(seen[1].body.type, "INCIDENTS"); assert.equal(seen[1].body.sort_by, "INSERT_DATE");
  assert.match(seen[1].body.from_date, /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/);
  assert.equal(seen[2].body.from_date, seen[1].body.from_date, "the busy window was split from its start");
  assert.ok(typeof JSON.parse(loadConnector(cid)!.cursor!).since === "number");
  delete process.env.RMF_INTEG_TEST_FP_PWD;
});

test("Nozomi OpenAPI: Basic auth, nodes then node_cves queries URI-encoded, a CVE that disappears is not detected", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_NZ_PWD = "TEST-PWD";
  const cid = connector({ impl: "nozomi_api", product: "nozomi", system_id: system("TEST nozomi"), config: { baseUrl: "https://guardian.example.test/", username: "rampreader", passwordEnv: "RMF_INTEG_TEST_NZ_PWD" } });
  const seen: { url: string; auth: string | null }[] = [];
  let withCve = true;
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, auth: new Headers(init.headers).get("authorization") });
    const q = new URL(url).searchParams.get("query") ?? "";
    if (q.startsWith("nodes")) return new Response(JSON.stringify({ header: [], total: 1, result: [{ id: "n1", label: "plc-01", ip: "192.0.2.21", is_broadcast: false, is_public: false }] }), { status: 200 });
    return new Response(JSON.stringify({ header: [], total: 1, result: withCve ? [{ id: "c1", node_id: "n1", cve: "CVE-2024-0001", cve_score: 9.8, resolved: false }] : [] }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /1 new and 0 updated/);
  assert.equal(seen.length, 2);
  assert.equal(seen[0].auth, `Basic ${Buffer.from("rampreader:TEST-PWD").toString("base64")}`);
  assert.ok(seen[0].url.startsWith("https://guardian.example.test/api/open/query/do?query=nodes%20%7C%20select%20id%20"));
  assert.ok(new URL(seen[1].url).searchParams.get("query")!.startsWith("node_cves | select id node_id cve "));
  withCve = false;
  await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND state = 'not detected'", cid), 1);
  delete process.env.RMF_INTEG_TEST_NZ_PWD;
});

test("Tenable OT events: newest first until older than the last sync, alert placed on the read asset, cursor saved", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_TOTE = "TEST-KEY";
  const cid = connector({ impl: "tenable_ot_api", product: "tenable_ot", system_id: system("TEST tenable ot events"), config: { baseUrl: "https://ot2.example.test", apiKeyEnv: "RMF_INTEG_TEST_TOTE", events: "yes", lookbackDays: "1" } });
  const now = Date.now(), bodies: any[] = [];
  const ev = (i: number, hoursAgo: number) => ({ id: `ev-${i}`, time: new Date(now - hoursAgo * 3600_000).toISOString(), severity: "High", resolved: false, policy: { title: "Unauthorized write" }, srcAssets: { nodes: [] }, dstAssets: { nodes: [{ id: "asset-1", name: "plc-1" }] } });
  const fake = async (_url: string, init: RequestInit) => {
    const b = JSON.parse(String(init.body)); bodies.push(b);
    if (b.query.includes("assets(")) return new Response(JSON.stringify({ data: { assets: { pageInfo: { endCursor: null }, count: 1, nodes: [{ id: "asset-1", name: "plc-1", ips: { nodes: ["192.0.2.61"] }, macs: { nodes: [] }, plugins: { nodes: [] } }] } } }), { status: 200 });
    if (b.query.includes("plugins(")) return new Response(JSON.stringify({ data: { plugins: { pageInfo: { endCursor: null }, nodes: [] } } }), { status: 200 });
    const page = b.variables.startAt == null ? Array.from({ length: 200 }, (_, i) => ev(i, 1 + i * 0.01)) : [ev(200, 3), ev(201, 30), ev(202, 40)];
    return new Response(JSON.stringify({ data: { events: { pageInfo: { endCursor: b.variables.startAt == null ? "P2" : "P3" }, nodes: page } } }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  const evq = bodies.filter((b) => b.query.includes("events("));
  assert.equal(evq.length, 2, "stopped after the page that reached past the lookback");
  assert.deepEqual(evq[0].variables.sort, [{ field: "eventId", direction: "DescNullLast" }]);
  assert.match(r.message!, /201 new and 0 updated/, "200 + the one within a day; the 30- and 40-hour-old ones are left out");
  assert.equal(count("SELECT * FROM integ_obs o JOIN integ_assets a ON a.id = o.asset_id WHERE o.connector_id = ? AND a.ip = '192.0.2.61'", cid), 201, "placed on the asset read in the same sync");
  assert.ok(Math.abs(JSON.parse(loadConnector(cid)!.cursor!).eventsSince - (now - 3600_000)) < 5000);
  delete process.env.RMF_INTEG_TEST_TOTE;
});

test("Nozomi alerts: read since the last sync, a later closure closes the alert, cursor saved", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_NZA_PWD = "TEST-PWD";
  const cid = connector({ impl: "nozomi_api", product: "nozomi", system_id: system("TEST nozomi alerts"), config: { baseUrl: "https://guardian2.example.test", username: "rampreader", passwordEnv: "RMF_INTEG_TEST_NZA_PWD", alerts: "security alerts", lookbackDays: "2" } });
  const queries: string[] = [];
  let closed = 0;
  const fake = async (url: string) => {
    const q = new URL(url).searchParams.get("query") ?? ""; queries.push(q);
    if (q.startsWith("nodes")) return new Response(JSON.stringify({ result: [{ id: "n7", label: "hmi-07", ip: "192.0.2.77" }] }), { status: 200 });
    if (q.startsWith("node_cves")) return new Response(JSON.stringify({ result: [] }), { status: 200 });
    return new Response(JSON.stringify({ result: [{ id: "al1", type_id: "SIGN:MALWARE-DETECTED", name: "Malware detected", risk: 8, id_src: "n7", time: Date.now() - 3600_000, closed_time: closed, is_security: true }] }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /1 new and 0 updated/);
  assert.equal(queries.length, 3);
  const since = Number(queries[2].match(/where time > (\d+) OR closed_time > (\d+)/)![1]);
  assert.ok(Math.abs(since - (Date.now() - 2 * 86400000)) < 120_000, "first sync reads the lookback");
  const cur = JSON.parse(loadConnector(cid)!.cursor!);
  assert.ok(cur.alertsSince > Date.now() - 300_000);
  closed = Date.now();
  await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.equal(Number(queries[5].match(/where time > (\d+)/)![1]), cur.alertsSince, "the next sync continues from the cursor");
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND state = 'open'", cid), 0, "closed in Nozomi");
  delete process.env.RMF_INTEG_TEST_NZA_PWD;
});

test("Forescout Web API: login once, JWT on every call, exact 64-bit rule ID in matchRuleId, no longer matching is not detected", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_FS_PWD = "TEST-PWD";
  const cid = connector({ impl: "forescout_api", product: "forescout", system_id: system("TEST forescout"), config: { baseUrl: "https://em.example.test", username: "rampreader", passwordEnv: "RMF_INTEG_TEST_FS_PWD", rules: "Antivirus Not Running" } });
  const seen: { url: string; method: string; auth: string | null; body: string }[] = [];
  let matched = true;
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, method: init.method ?? "GET", auth: new Headers(init.headers).get("authorization"), body: String(init.body ?? "") });
    if (url.endsWith("/api/login")) return new Response("TEST.JWT.TOKEN", { status: 200, headers: { "content-type": "text/plain" } });
    if (url.endsWith("/api/policies")) return new Response('{ "policies": [{ "policyId": 7680533389306876001, "name": "AV", "rules": [{ "ruleId": -1585781564882007777, "name": "Antivirus Not Running", "description": "" }] }] }', { status: 200 });
    if (url.includes("matchRuleId=")) return new Response(JSON.stringify({ hosts: matched ? [{ hostId: 11, ip: "192.0.2.11", mac: null }] : [] }), { status: 200 });
    return new Response(JSON.stringify({ hosts: [{ hostId: 11, ip: "192.0.2.11", mac: null }, { hostId: 12, ip: "192.0.2.12", mac: null }] }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /1 new and 0 updated/);
  assert.equal(seen[0].url, "https://em.example.test/api/login"); assert.equal(seen[0].method, "POST");
  assert.equal(new URLSearchParams(seen[0].body).get("username"), "rampreader");
  assert.equal(seen.filter((x) => x.url.endsWith("/api/login")).length, 1);
  assert.equal(seen[1].url, "https://em.example.test/api/hosts"); assert.equal(seen[1].auth, "TEST.JWT.TOKEN");
  assert.equal(seen[3].url, "https://em.example.test/api/hosts?matchRuleId=-1585781564882007777");
  matched = false;
  await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND state = 'not detected'", cid), 1, "stopped matching: not detected, not closed");
  delete process.env.RMF_INTEG_TEST_FS_PWD;
});

test("Delinea Platform: xpmplatform token with scope xpmheadless, Bearer on the Secret Server API", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_DP = "TEST-SECRET";
  const cid = connector({ impl: "delinea_secrets_api", product: "delinea", system_id: system("TEST delinea platform"), config: { baseUrl: "https://example.secretservercloud.test", signIn: "Delinea Platform service user", platformUrl: "https://example.delinea.test", username: "ramp-client", passwordEnv: "RMF_INTEG_TEST_DP", flagManual: "no" } });
  const seen: { url: string; body: string; auth: string | null }[] = [];
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, body: String(init.body ?? ""), auth: new Headers(init.headers).get("authorization") });
    if (url.endsWith("/identity/api/oauth2/token/xpmplatform")) return new Response(JSON.stringify({ access_token: "TEST-AT", token_type: "Bearer", expires_in: 3602, scope: "xpmheadless" }), { status: 200 });
    return new Response(JSON.stringify({ records: [{ id: 7, name: "svc account", folderId: 3, active: true, isOutOfSync: true, autoChangeEnabled: true }], total: 1, skip: 0, take: 500, hasNext: false }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /1 new and 0 updated/);
  assert.equal(seen[0].url, "https://example.delinea.test/identity/api/oauth2/token/xpmplatform");
  const form = new URLSearchParams(seen[0].body);
  assert.deepEqual([form.get("grant_type"), form.get("client_id"), form.get("client_secret"), form.get("scope")], ["client_credentials", "ramp-client", "TEST-SECRET", "xpmheadless"]);
  assert.ok(seen[1].url.startsWith("https://example.secretservercloud.test/api/v2/secrets?")); assert.equal(seen[1].auth, "Bearer TEST-AT");
  assert.ok(!seen.some((x) => x.url.endsWith("/oauth2/token")), "the Secret Server password grant isn't used");
  delete process.env.RMF_INTEG_TEST_DP;
});

test("CyberArk Privilege Cloud: platform token from the identity tenant, Bearer on the Gen 2 API, no logoff, secrets still dropped", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_CA_PC = "TEST-PWD";
  const cid = connector({ impl: "cyberark_accounts_api", product: "cyberark", system_id: system("TEST cyberark cloud"), config: { baseUrl: "https://example.privilegecloud.cyberark.test", method: "Privilege Cloud platform token", identityTenant: "abc1234", username: "ramp-svc@example.test", passwordEnv: "RMF_INTEG_TEST_CA_PC" } });
  const seen: { url: string; body: string; auth: string | null }[] = [];
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, body: String(init.body ?? ""), auth: new Headers(init.headers).get("authorization") });
    if (url.endsWith("/oauth2/platformtoken")) return new Response(JSON.stringify({ access_token: "TEST-PT", token_type: "Bearer", expires_in: 900 }), { status: 200 });
    return new Response(JSON.stringify({ value: [{ id: "12_3", name: "Operating System-WinDomain-example-svc_sql", userName: "svc_sql", address: "example.test", safeName: "SQL", platformId: "WinDomain", secret: "MUST-NOT-BE-KEPT", secretManagement: { automaticManagementEnabled: true, status: "success", lastModifiedTime: Math.floor(Date.now() / 1000) } }], count: 1 }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /new and 0 updated/);
  assert.equal(seen[0].url, "https://abc1234.id.cyberark.cloud/oauth2/platformtoken");
  const form = new URLSearchParams(seen[0].body);
  assert.deepEqual([form.get("grant_type"), form.get("client_id"), form.get("client_secret")], ["client_credentials", "ramp-svc@example.test", "TEST-PWD"]);
  assert.ok(seen[1].url.startsWith("https://example.privilegecloud.cyberark.test/PasswordVault/API/Accounts?")); assert.equal(seen[1].auth, "Bearer TEST-PT");
  assert.ok(!seen.some((x) => /Logoff/i.test(x.url)), "no logoff for a platform token");
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND raw LIKE '%MUST-NOT-BE-KEPT%'", cid), 0);
  delete process.env.RMF_INTEG_TEST_CA_PC;
});

test("SailPoint campaigns: read only when chosen, overdue access review open beside the accounts", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_SP_C = "TEST-SECRET";
  const cid = connector({ impl: "sailpoint_accounts_api", product: "sailpoint", system_id: system("TEST sailpoint campaigns"), config: { baseUrl: "https://test2.api.identitynow.test", clientId: "TEST-CLIENT", clientSecretEnv: "RMF_INTEG_TEST_SP_C", campaigns: "yes" } });
  const urls: string[] = [];
  const fake = async (url: string) => {
    urls.push(url);
    if (url.endsWith("/oauth/token")) return new Response(JSON.stringify({ access_token: "TEST-AT" }), { status: 200 });
    if (url.includes("/v3/accounts")) return new Response(JSON.stringify([]), { status: 200, headers: { "x-total-count": "0" } });
    return new Response(JSON.stringify([{ id: "camp-1", name: "Quarterly manager review", deadline: "2026-01-01T00:00:00Z", type: "MANAGER", status: "ACTIVE", totalCertifications: 4, completedCertifications: 1 }]), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /1 new and 0 updated/);
  assert.ok(urls.some((u) => u === "https://test2.api.identitynow.test/v3/campaigns?limit=250&offset=0"));
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND state = 'open'", cid), 1);
  delete process.env.RMF_INTEG_TEST_SP_C;
});

test("PingOne activities: one action type per query with a recordedAt range, next links followed, too-wide range narrowed, cursor saved", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_PING_LOG = "TEST-SECRET";
  const cid = connector({ impl: "ping_logs_api", product: "ping", system_id: system("TEST ping log"), config: { region: "NA", envId: "11111111-2222-3333-4444-555555555555", clientId: "client-1", clientSecretEnv: "RMF_INTEG_TEST_PING_LOG", actionTypes: "USER.LOCKED, ROLE_ASSIGNMENT.CREATED", lookbackDays: "1" } });
  const urls: string[] = [];
  let narrowed = false;
  const fake = async (url: string) => {
    urls.push(url);
    if (url.endsWith("/as/token")) return new Response(JSON.stringify({ access_token: "TEST-AT" }), { status: 200 });
    const filter = new URL(url).searchParams.get("filter") ?? "";
    if (!narrowed && filter.includes("USER.LOCKED")) { narrowed = true; return new Response(JSON.stringify({ code: "INVALID_DATA", message: "Request cannot be served for the given filter. Narrow the time range and try again." }), { status: 400 }); }
    if (url.includes("cursor=")) return new Response(JSON.stringify({ _links: {}, _embedded: { activities: [{ id: "p2", recordedAt: new Date().toISOString(), action: { type: "USER.LOCKED" }, resources: [{ type: "USER", name: "kim" }] }] } }), { status: 200 });
    const first = filter.includes("USER.LOCKED") && !urls.some((u) => u.includes("cursor="));
    return new Response(JSON.stringify({ _links: first ? { next: { href: "https://api.pingone.com/v1/environments/11111111-2222-3333-4444-555555555555/activities?cursor=C1" } } : {}, _embedded: { activities: first ? [{ id: "p1", recordedAt: new Date().toISOString(), action: { type: "USER.LOCKED" }, resources: [{ type: "USER", name: "kim" }] }] : [] } }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /2 new and 0 updated/);
  const acts = urls.filter((u) => u.includes("/activities"));
  assert.ok(acts[0].startsWith("https://api.pingone.com/v1/environments/11111111-2222-3333-4444-555555555555/activities?"));
  assert.match(new URL(acts[0]).searchParams.get("filter")!, /^recordedAt gt "[^"]+" AND recordedAt lt "[^"]+" AND action\.type eq "USER\.LOCKED"$/);
  assert.ok(acts.some((u) => u.includes("cursor=C1")), "the next link was followed");
  assert.ok(acts.some((u) => new URL(u).searchParams.get("filter")?.includes("ROLE_ASSIGNMENT.CREATED")));
  const f2 = new URL(acts[1]).searchParams.get("filter")!.match(/gt "([^"]+)" AND recordedAt lt "([^"]+)"/)!;
  assert.ok(Date.parse(f2[2]) - Date.parse(f2[1]) <= 12 * 3600_000 + 1000, "the range was halved after Ping asked for a narrower one");
  assert.ok(JSON.parse(loadConnector(cid)!.cursor!).since > Date.now() - 300_000);
  delete process.env.RMF_INTEG_TEST_PING_LOG;
});

test("Okta OAuth 2.0: private key JWT for an access token with the connector's scope, Bearer on the API, DPoP refusal explained", async () => {
  const { generateKeyPairSync, createVerify } = await import("node:crypto");
  const admin = user({ admin: true });
  const kp = generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.RMF_INTEG_TEST_OKTA_KEY = kp.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const cid = connector({ impl: "okta_users_api", product: "okta", system_id: system("TEST okta oauth"), config: { baseUrl: "https://oauth.okta.test", auth: "OAuth 2.0 service app (private key JWT)", clientId: "0oaTEST", privateKeyEnv: "RMF_INTEG_TEST_OKTA_KEY", keyId: "k1" } });
  const seen: { url: string; body: string; auth: string | null }[] = [];
  let dpop = false;
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, body: String(init.body ?? ""), auth: new Headers(init.headers).get("authorization") });
    if (url.endsWith("/oauth2/v1/token")) return dpop ? new Response(JSON.stringify({ error: "invalid_dpop_proof", error_description: "The DPoP proof JWT header is missing." }), { status: 400 }) : new Response(JSON.stringify({ token_type: "Bearer", expires_in: 3600, access_token: "TEST-AT", scope: "okta.users.read" }), { status: 200 });
    return new Response(JSON.stringify([{ id: "00u1", status: "ACTIVE", profile: { login: "oauth.user@example.test" }, lastLogin: new Date().toISOString() }]), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /new and 0 updated/);
  const form = new URLSearchParams(seen[0].body);
  assert.equal(seen[0].url, "https://oauth.okta.test/oauth2/v1/token");
  assert.deepEqual([form.get("grant_type"), form.get("scope"), form.get("client_assertion_type")], ["client_credentials", "okta.users.read", "urn:ietf:params:oauth:client-assertion-type:jwt-bearer"]);
  const [h, pl, sig] = form.get("client_assertion")!.split(".");
  assert.ok(createVerify("sha256").update(`${h}.${pl}`).verify(kp.publicKey, Buffer.from(sig, "base64url")), "signed with the app's key");
  assert.equal(JSON.parse(Buffer.from(pl, "base64url").toString()).aud, "https://oauth.okta.test/oauth2/v1/token");
  assert.equal(seen[1].auth, "Bearer TEST-AT"); assert.equal(seen.filter((x) => x.url.endsWith("/token")).length, 1, "one token for the sync");
  dpop = true;
  await assert.rejects(() => testApi(loadConnector(cid)!, fake), /asks for DPoP, which RAMP doesn't send/);
  delete process.env.RMF_INTEG_TEST_OKTA_KEY;
});

test("Okta System Log: polling request with the type filter, next link saved and followed, other hosts refused", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_OKTA_LOG = "TEST-TOKEN";
  const cid = connector({ impl: "okta_logs_api", product: "okta", system_id: system("TEST okta log"), config: { baseUrl: "https://example.okta.test", tokenEnv: "RMF_INTEG_TEST_OKTA_LOG", eventTypes: "user.account.lock, security.threat.detected", lookbackDays: "2" } });
  const urls: string[] = [], auths: (string | null)[] = [];
  let n = 0;
  const fake = async (url: string, init: RequestInit) => {
    urls.push(url); auths.push(new Headers(init.headers).get("authorization")); n++;
    const rows = n === 1 ? [{ uuid: "e1", published: new Date().toISOString(), eventType: "user.account.lock", actor: { type: "User", alternateId: "sam@example.test" }, target: [] }] : [];
    const next = n === 1 ? "https://example.okta.test/api/v1/logs?after=TOKEN1" : "https://evil.example/api/v1/logs?after=X";
    return new Response(JSON.stringify(rows), { status: 200, headers: { link: `<${url}>; rel="self", <${next}>; rel="next"` } });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /1 new and 0 updated/);
  const q = new URL(urls[0]).searchParams;
  assert.equal(q.get("sortOrder"), "ASCENDING"); assert.equal(q.get("limit"), "1000"); assert.equal(q.get("until"), null, "a polling request");
  assert.equal(q.get("filter"), 'eventType eq "user.account.lock" or eventType eq "security.threat.detected"');
  assert.equal(auths[0], "SSWS TEST-TOKEN");
  assert.equal(urls.length, 1, "a short page means caught up");
  assert.equal(JSON.parse(loadConnector(cid)!.cursor!).next, "https://example.okta.test/api/v1/logs?after=TOKEN1");
  await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.equal(urls[1], "https://example.okta.test/api/v1/logs?after=TOKEN1", "the saved next link is followed");
  assert.equal(JSON.parse(loadConnector(cid)!.cursor!).next, "https://example.okta.test/api/v1/logs?after=TOKEN1", "a next link on another host is not saved");
  assert.equal(count("SELECT * FROM integ_identities WHERE account = 'sam'"), 1);
  delete process.env.RMF_INTEG_TEST_OKTA_LOG;
});

test("Tanium Patch: the applicability sensor is requested only when chosen, missing patches open", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_TANIUM_P = "TEST-TOKEN";
  const cid = connector({ impl: "tanium_api", product: "tanium", system_id: system("TEST tanium patch"), config: { baseUrl: "https://example2-api.cloud.tanium.test", tokenEnv: "RMF_INTEG_TEST_TANIUM_P", compliance: "no", cves: "no", patches: "yes" } });
  const queries: string[] = [];
  const fake = async (_url: string, init: RequestInit) => {
    queries.push(JSON.parse(String(init.body)).query);
    return new Response(JSON.stringify({ data: { endpoints: { edges: [{ node: { id: "p1", name: "ws-p1", ipAddress: "192.0.2.131", sensorReadings: { columns: [
      { name: "Title", values: ["Update A (KB5000010)", "Update B (KB5000011)"] }, { name: "Install Status", values: ["Not Installed", "Installed"] },
      { name: "Severity", values: ["Critical", "Important"] }, { name: "KB Articles", values: ["KB5000010", "KB5000011"] }, { name: "Superseded", values: ["False", "False"] } ] } } }], pageInfo: { hasNextPage: false, endCursor: null } } } }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(queries[0], /sensorReadings\(sensors: \[\{name: "Patch - Patch List Applicability"\}\]\)/); assert.doesNotMatch(queries[0], /compliance \{/);
  assert.match(r.message!, /2 new and 0 updated/);
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND state = 'open'", cid), 1, "only the missing one");
  delete process.env.RMF_INTEG_TEST_TANIUM_P;
});

test("Tanium Gateway: session header, Relay pages followed by endCursor, Comply fields requested", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_TANIUM = "TEST-TOKEN";
  const cid = connector({ impl: "tanium_api", product: "tanium", system_id: system("TEST tanium"), config: { baseUrl: "https://example-api.cloud.tanium.test/", tokenEnv: "RMF_INTEG_TEST_TANIUM", compliance: "yes", cves: "yes" } });
  const seen: { url: string; session: string | null; body: any }[] = [];
  const node = (id: string) => ({ id, computerID: id, name: `ws${id}`, ipAddress: "192.0.2.10", compliance: { complianceFindings: [{ category: "Fail", excepted: false, id: `R${id}`, ruleId: "r1", rule: "Rule", state: "fail" }], cveFindings: [] } });
  const fake = async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    seen.push({ url, session: new Headers(init.headers).get("session"), body });
    const first = body.variables.after == null;
    return new Response(JSON.stringify({ data: { endpoints: { edges: [{ node: node(first ? "1" : "2") }], pageInfo: { hasNextPage: first, endCursor: first ? "C1" : "C2" } } } }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /2 new and 0 updated/);
  assert.equal(seen.length, 2);
  assert.equal(seen[0].url, "https://example-api.cloud.tanium.test/plugin/products/gateway/graphql"); assert.equal(seen[0].session, "TEST-TOKEN");
  assert.deepEqual(seen[0].body.variables, { first: 50, after: null }); assert.deepEqual(seen[1].body.variables, { first: 50, after: "C1" });
  assert.match(seen[0].body.query, /complianceFindings \{/); assert.match(seen[0].body.query, /cveFindings \{/);
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 2);
  delete process.env.RMF_INTEG_TEST_TANIUM;
});

test("BeyondTrust Password Safe: PS-Auth sign-in, session cookie on every call, systems then accounts, sign-out", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_BT_KEY = "TEST-KEY"; process.env.RMF_INTEG_TEST_BT_PWD = "TEST-PWD";
  const cid = connector({ impl: "beyondtrust_api", product: "beyondtrust", system_id: system("TEST beyondtrust"), config: { baseUrl: "https://bi.example.test/BeyondTrust", apiKeyEnv: "RMF_INTEG_TEST_BT_KEY", runAs: "TEST\\auditor", passwordEnv: "RMF_INTEG_TEST_BT_PWD", flagManual: "no" } });
  const seen: { url: string; method: string; auth: string | null; cookie: string | null }[] = [];
  const fake = async (url: string, init: RequestInit) => {
    const h = new Headers(init.headers);
    seen.push({ url, method: init.method ?? "GET", auth: h.get("authorization"), cookie: h.get("cookie") });
    if (url.endsWith("/Auth/SignAppin")) return new Response(JSON.stringify({ UserId: 1, Name: "TEST" }), { status: 200, headers: [["set-cookie", "ASP.NET_SessionId=TEST-SESSION; path=/; HttpOnly"], ["set-cookie", "XSRF=TEST-X; path=/"]] });
    if (url.endsWith("/Auth/Signout")) return new Response("", { status: 200 });
    if (url.includes("/managedsystems?")) return new Response(JSON.stringify({ TotalCount: 1, Data: [{ ManagedSystemID: 7, SystemName: "DB01", HostName: "db01", AssetID: 3 }] }), { status: 200 });
    return new Response(JSON.stringify([{ ManagedAccountID: 70, AccountName: "sa", AutoManagementFlag: true, ChangeState: 0, LastChangeDate: new Date().toISOString(), NextChangeDate: new Date(Date.now() - 5 * 86400000).toISOString() }]), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /1 new and 0 updated/);
  assert.equal(seen[0].url, "https://bi.example.test/BeyondTrust/api/public/v3/Auth/SignAppin"); assert.equal(seen[0].method, "POST");
  assert.equal(seen[0].auth, "PS-Auth key=TEST-KEY; runas=TEST\\auditor; pwd=[TEST-PWD];");
  assert.equal(seen[1].url, "https://bi.example.test/BeyondTrust/api/public/v3/managedsystems?limit=1000&offset=0"); assert.equal(seen[1].cookie, "ASP.NET_SessionId=TEST-SESSION; XSRF=TEST-X"); assert.equal(seen[1].auth, null);
  assert.equal(seen[2].url, "https://bi.example.test/BeyondTrust/api/public/v3/managedsystems/7/managedaccounts");
  assert.equal(seen[3].url, "https://bi.example.test/BeyondTrust/api/public/v3/Auth/Signout"); assert.equal(seen.length, 4);
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 1, "the overdue rotation");
  delete process.env.RMF_INTEG_TEST_BT_KEY; delete process.env.RMF_INTEG_TEST_BT_PWD;
});

test("Defender for Cloud: Resource Manager token, metadata and assessments at api-version 2020-01-01, nextLink, findings stored", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_MDC = "TEST-SECRET";
  const ids = { tenantId: "11111111-1111-1111-1111-111111111111", clientId: "22222222-2222-2222-2222-222222222222", subscriptionId: "33333333-3333-3333-3333-333333333333" };
  const cid = connector({ impl: "mdc_api", product: "defender_cloud", system_id: system("TEST mdc"), config: { cloud: "commercial", ...ids, clientSecretEnv: "RMF_INTEG_TEST_MDC" } });
  const seen: string[] = [];
  const vm = (n: number) => `/subscriptions/${ids.subscriptionId}/resourceGroups/rg/providers/Microsoft.Compute/virtualMachines/TEST-MDC-${n}`;
  const as = (n: number, code: string) => ({ id: `${vm(n)}/providers/Microsoft.Security/assessments/k1`, name: "k1", properties: { status: { code }, resourceDetails: { source: "Azure", id: vm(n) } } });
  const fake = async (url: string) => {
    seen.push(url);
    if (url.includes("/oauth2/v2.0/token")) { return new Response(JSON.stringify({ access_token: "T" }), { status: 200 }); }
    if (url.includes("/assessmentMetadata")) return new Response(JSON.stringify({ value: [{ name: "k1", properties: { displayName: "TEST encrypt disks", severity: "Medium" } }] }), { status: 200 });
    if (url.includes("skiptoken=2")) return new Response(JSON.stringify({ value: [as(3, "Healthy")] }), { status: 200 });
    return new Response(JSON.stringify({ value: [as(1, "Unhealthy"), as(2, "Unhealthy")], nextLink: `https://management.azure.com/subscriptions/${ids.subscriptionId}/providers/Microsoft.Security/assessments?api-version=2020-01-01&$skiptoken=2` }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /3 new/);
  assert.ok(seen.includes(`https://management.azure.com/subscriptions/${ids.subscriptionId}/providers/Microsoft.Security/assessments?api-version=2020-01-01`));
  assert.equal(count("SELECT * FROM integ_findings f JOIN integ_obs o ON o.finding_id = f.id WHERE o.connector_id = ? AND f.status = 'Open'", cid), 2);
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND title LIKE 'TEST encrypt disks (TEST-MDC-%'", cid), 3);
  delete process.env.RMF_INTEG_TEST_MDC;
});

test("GitHub alerts: Bearer token and API version, newest updates first until older than the last sync, hide_secret always sent, no secret stored", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_GH = "TEST-TOKEN";
  const cid = connector({ impl: "github_api", product: "github_ghas", system_id: system("TEST github"), config: { org: "example-org", tokenEnv: "RMF_INTEG_TEST_GH", kinds: "code,dependabot,secret", lookbackDays: "3650" } });
  const seen: { url: string; h: Headers }[] = [];
  const repo = { full_name: "example-org/svc" };
  const fake = async (url: string, init: RequestInit) => {
    const h = new Headers(init.headers); seen.push({ url, h });
    const u = new URL(url);
    if (u.pathname.endsWith("/code-scanning/alerts")) {
      if (u.searchParams.get("state") === "closed") return new Response("[]", { status: 200 });
      if (u.searchParams.get("page") === "2") return new Response(JSON.stringify([{ number: 2, state: "fixed", updated_at: "2026-11-01T00:00:00Z", repository: repo, rule: { id: "r2", severity: "note" } }]), { status: 200 });
      return new Response(JSON.stringify([{ number: 1, state: "open", updated_at: "2026-11-20T00:00:00Z", repository: repo, rule: { id: "r1", security_severity_level: "critical" } }]), { status: 200, headers: { link: '<https://api.github.com/orgs/example-org/code-scanning/alerts?page=2>; rel="next"' } });
    }
    if (u.pathname.endsWith("/dependabot/alerts")) return new Response("[]", { status: 200 });
    if (u.searchParams.get("state") === "resolved") return new Response("[]", { status: 200 });
    return new Response(JSON.stringify([{ number: 9, state: "open", updated_at: "2026-11-21T00:00:00Z", repository: repo, secret_type: "slack_api_token", secret: "xoxb-TEST-LEAK" }]), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /3 new/);
  assert.equal(seen[0].h.get("authorization"), "Bearer TEST-TOKEN"); assert.equal(seen[0].h.get("x-github-api-version"), "2026-03-10"); assert.equal(seen[0].h.get("accept"), "application/vnd.github+json");
  const sec = new URL(seen.find((x) => x.url.includes("secret-scanning"))!.url);
  assert.equal(sec.searchParams.get("hide_secret"), "true"); assert.equal(sec.searchParams.get("sort"), "updated");
  assert.deepEqual(seen.filter((y) => y.url.includes("/code-scanning/") && !y.url.includes("page=2")).map((y) => new URL(y.url).searchParams.get("state")), ["open", "closed"], "every state is asked for");
  assert.equal(new URL(seen.find((y) => y.url.includes("/dependabot/"))!.url).searchParams.get("state"), "auto_dismissed,dismissed,fixed,open");
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND (raw LIKE '%xoxb-TEST-LEAK%' OR description LIKE '%xoxb-TEST-LEAK%' OR title LIKE '%xoxb-TEST-LEAK%')", cid) + count("SELECT * FROM integ_findings WHERE title LIKE '%xoxb-TEST-LEAK%'"), 0, "the secret value is nowhere in the database");
  assert.deepEqual(Object.keys(JSON.parse(get<{ cursor: string }>("SELECT cursor FROM integ_connectors WHERE id = ?", cid)!.cursor)).sort(), ["code", "secret"]);
  delete process.env.RMF_INTEG_TEST_GH;
});

test("Prisma Cloud: login with the access key, x-redlock-auth, relative window with nextPageToken, findings stored", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_PC_A = "TEST-AK"; process.env.RMF_INTEG_TEST_PC_S = "TEST-SK";
  const cid = connector({ impl: "prisma_api", product: "prisma_cloud", system_id: system("TEST prisma"), config: { baseUrl: "https://api.gov.prismacloud.test", accessKeyEnv: "RMF_INTEG_TEST_PC_A", secretKeyEnv: "RMF_INTEG_TEST_PC_S", lookbackDays: "7" } });
  const seen: { url: string; init: RequestInit }[] = [];
  const item = (id: string) => ({ id, status: "open", firstSeen: 1764460800000, policy: { name: `TEST policy ${id}`, severity: "medium", policyType: "config" }, resource: { id: `res-${id}`, name: `r-${id}` } });
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    const u = new URL(url);
    if (u.pathname === "/login") return new Response(JSON.stringify({ token: "JWT-1" }), { status: 200 });
    if (new Headers(init.headers).get("x-redlock-auth") !== "JWT-1") return new Response("{}", { status: 401 });
    if (u.searchParams.get("pageToken") === "p2") return new Response(JSON.stringify({ items: [item("c")] }), { status: 200 });
    return new Response(JSON.stringify({ items: [item("a"), item("b")], nextPageToken: "p2" }), { status: 200 });
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /3 new/);
  assert.deepEqual(JSON.parse(String(seen[0].init.body)), { username: "TEST-AK", password: "TEST-SK" });
  const q = new URL(seen[1].url).searchParams;
  assert.deepEqual([q.get("timeType"), q.get("timeAmount"), q.get("timeUnit"), q.get("detailed")], ["relative", "7", "day", "true"]);
  assert.equal(count("SELECT * FROM integ_obs WHERE product = 'prisma_cloud' AND connector_id = ?", cid), 3);
  delete process.env.RMF_INTEG_TEST_PC_A; delete process.env.RMF_INTEG_TEST_PC_S;
});

test("QRadar API version: the setting pins it; only a major or major.minor number is accepted", async () => {
  const { qradarVersion } = await import("../../src/lib/integ-connectors.ts");
  const cfg = (apiVersion?: string) => ({ config: JSON.stringify(apiVersion === undefined ? {} : { apiVersion }) });
  assert.equal(qradarVersion(cfg() as never), "29.0");
  assert.equal(qradarVersion(cfg("20") as never), "20");
  assert.equal(qradarVersion(cfg(" 20.0 ") as never), "20.0");
  assert.throws(() => qradarVersion(cfg("latest") as never), /a number such as 20\.0/);
});
