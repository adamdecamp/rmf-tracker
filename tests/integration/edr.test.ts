// CrowdStrike and Splunk connectors through their full sync path against simulated servers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, all } from "../../src/lib/db.ts";
import { connector as loadConnector } from "../../src/lib/integ.ts";
import { testApi, syncApi, impl } from "../../src/lib/integ-connectors.ts";
import { user, system, connector, count } from "./fixtures.ts";

test("CrowdStrike: form-encoded token, IDs newest first, details by composite_ids, stop at the last sync", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_FALCON = "TEST-SECRET";
  const cid = connector({ impl: "crowdstrike_api", product: "crowdstrike", system_id: system("TEST falcon"), config: { cloud: "us-gov-1", clientId: "0123456789abcdef0123456789abcdef", clientSecretEnv: "RMF_INTEG_TEST_FALCON", lookbackDays: "3650" } });
  const alerts = [5, 4, 3].map((n) => ({ composite_id: `c-${n}`, name: `TEST alert ${n}`, severity_name: "Medium", status: n === 3 ? "closed" : "new", created_timestamp: `2026-11-30T0${n}:00:00Z`, updated_timestamp: `2026-11-30T0${n}:00:00Z` }));
  const seen: { url: string; init: RequestInit }[] = [];
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (url.endsWith("/oauth2/token")) { const p = new URLSearchParams(String(init.body)); assert.equal(p.get("client_secret"), "TEST-SECRET"); return json({ access_token: "TEST-TOKEN", expires_in: 1799 }, 201); }
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer TEST-TOKEN");
    if (url.includes("/alerts/queries/alerts/v2")) { const off = Number(new URL(url).searchParams.get("offset") ?? 0); return json({ meta: { pagination: { offset: off, limit: 100, total: alerts.length } }, resources: alerts.slice(off, off + 100).map((a) => a.composite_id) }); }
    if (url.endsWith("/alerts/entities/alerts/v2")) { const ids = JSON.parse(String(init.body)).composite_ids as string[]; return json({ resources: alerts.filter((a) => ids.includes(a.composite_id)) }); }
    return json({}, 404);
  };
  assert.match(await testApi(loadConnector(cid)!, fake), /Connected/);
  assert.equal(seen[0].url, "https://api.laggar.gcw.crowdstrike.com/oauth2/token", "the GovCloud host");
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /3 new and 0 updated observation\(s\)/);
  assert.match(seen.find((x) => x.url.includes("/queries/") && x.url.includes("sort="))!.url, /sort=updated_timestamp%7Cdesc&limit=100&offset=0/);
  assert.equal(JSON.parse(get<{ cursor: string }>("SELECT cursor FROM integ_connectors WHERE id = ?", cid)!.cursor).since, "2026-11-30T05:00:00Z");
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND state = 'open'", cid), 2, "the closed alert is recorded as not open");
  // A second sync reads only what changed since: the newest page's oldest alert is older, so it stops there.
  alerts.unshift({ composite_id: "c-6", name: "TEST alert 6", severity_name: "High", status: "new", created_timestamp: "2026-11-30T06:00:00Z", updated_timestamp: "2026-11-30T06:00:00Z" });
  assert.match((await syncApi(admin, loadConnector(cid)!, {}, fake)).message!, /1 new and 1 updated observation\(s\)|1 new and 0 updated observation\(s\)/);
  delete process.env.RMF_INTEG_TEST_FALCON;
});

test("Splunk: your search through search/v2/jobs/export as CSV, mapped columns, a time window, writes refused", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_SPLUNK = "TEST-SPLUNK-TOKEN";
  const cfg = { baseUrl: "https://splunk.example.test:8089", auth: "token", tokenEnv: "RMF_INTEG_TEST_SPLUNK", search: "search index=notable | table _time event_id rule_name urgency dest status",
    type: "alert", title: "rule_name", severity: "urgency", host: "dest", id: "event_id", firstSeen: "_time", status: "status", openValues: "new, in progress", closedValues: "closed, resolved" };
  const cid = connector({ impl: "splunk_search_api", product: "splunk_es", system_id: system("TEST splunk"), config: cfg });
  const seen: { url: string; body: URLSearchParams; auth: string | null }[] = [];
  const csv = "_time,event_id,rule_name,urgency,dest,status\n2026-11-30T10:00:00Z,E1,TEST brute force,high,web01.example.test,new\n_time,event_id,rule_name,urgency,dest,status\n2026-11-30T11:00:00Z,E2,TEST malware,critical,10.70.0.1,closed\n";
  const fake = async (url: string, init: RequestInit) => {
    seen.push({ url, body: new URLSearchParams(String(init.body)), auth: new Headers(init.headers).get("authorization") });
    return new Response(seen[seen.length - 1].body.get("search")!.startsWith("| makeresults") ? "_time\n2026-11-30T00:00:00Z\n" : csv, { status: 200, headers: { "content-type": "text/csv" } });
  };
  assert.match(await testApi(loadConnector(cid)!, fake), /makeresults/);
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /2 new and 0 updated observation\(s\)/, "the repeated header is not a record");
  const call = seen[1];
  assert.equal(call.url, "https://splunk.example.test:8089/services/search/v2/jobs/export");
  assert.equal(call.auth, "Bearer TEST-SPLUNK-TOKEN"); assert.equal(call.body.get("output_mode"), "csv"); assert.match(call.body.get("earliest_time")!, /^\d+\.\d{3}$/);
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND state = 'open'", cid), 1);
  assert.throws(() => impl("splunk_search_api")!.validate!({ ...cfg, search: "search index=x | collect index=y" }), /only reads/);
  delete process.env.RMF_INTEG_TEST_SPLUNK;
});

test("Tenable VM: X-ApiKeys, two exports, status then chunks, resumed when still processing, cursor from the request time", async () => {
  const { syncApi } = await import("../../src/lib/integ-connectors.ts");
  const { connector: loadC } = await import("../../src/lib/integ.ts");
  const { get: g } = await import("../../src/lib/db.ts");
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_TVM_A = "AK"; process.env.RMF_INTEG_TEST_TVM_S = "SK";
  const cid = connector({ impl: "tenable_vm_api", product: "tenable_vm", system_id: system("TEST tenable vm"), config: { accessKeyEnv: "RMF_INTEG_TEST_TVM_A", secretKeyEnv: "RMF_INTEG_TEST_TVM_S" } });
  let ready = false; const posts: any[] = []; const keys: (string | null)[] = [];
  const vuln = (pid: number, state: string) => ({ asset: { uuid: "tvm-a1", hostname: "tvm01", ipv4: ["10.7.7.7"] }, plugin: { id: pid, name: `TEST plugin ${pid}` }, port: { port: 22, protocol: "tcp" }, severity: "high", state, last_found: "2026-11-29T00:00:00Z" });
  const fake = async (url: string, init: RequestInit) => {
    keys.push(new Headers(init.headers).get("x-apikeys"));
    const u = new URL(url);
    if (u.pathname === "/vulns/export") { posts.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ export_uuid: `exp-${posts.length}` }), { status: 200 }); }
    if (/\/status$/.test(u.pathname)) return new Response(JSON.stringify(ready ? { status: "FINISHED", chunks_available: [1] } : { status: "PROCESSING", chunks_available: [] }), { status: 200 });
    if (u.pathname === "/vulns/export/exp-1/chunks/1") return new Response(JSON.stringify([vuln(1001, "OPEN")]), { status: 200 });
    if (u.pathname === "/vulns/export/exp-2/chunks/1") return new Response(JSON.stringify([vuln(1002, "FIXED")]), { status: 200 });
    return new Response("[]", { status: 404 });
  };
  // First sync: Tenable still processing; the exports are kept and nothing is re-requested next time.
  const realNow = Date.now; let t = realNow(); Date.now = () => (t += 300_000);
  try { const r1 = await syncApi(admin, loadC(cid)!, {}, fake); assert.match(r1.message!, /still preparing 2 export/); } finally { Date.now = realNow; }
  assert.equal(posts.length, 2); assert.deepEqual(posts.map((p) => Object.keys(p.filters).sort().join(",")), ["last_found,state", "last_fixed,state"]);
  assert.equal(keys[0], "accessKey=AK;secretKey=SK;");
  assert.equal(JSON.parse(g<{ cursor: string }>("SELECT cursor FROM integ_connectors WHERE id = ?", cid)!.cursor).pending.length, 2);
  ready = true;
  const r2 = await syncApi(admin, loadC(cid)!, {}, fake);
  assert.match(r2.message!, /2 new/);
  assert.equal(posts.length, 2, "the pending exports were collected, not requested again");
  const cur = JSON.parse(g<{ cursor: string }>("SELECT cursor FROM integ_connectors WHERE id = ?", cid)!.cursor);
  assert.ok(cur.since > 1_700_000_000 && !cur.pending);
  delete process.env.RMF_INTEG_TEST_TVM_A; delete process.env.RMF_INTEG_TEST_TVM_S;
});

test("Tenable VM: a pending export older than 20 hours is dropped and requested again, not retried forever", async () => {
  const { syncApi } = await import("../../src/lib/integ-connectors.ts");
  const { connector: loadC } = await import("../../src/lib/integ.ts");
  const { run: r } = await import("../../src/lib/db.ts");
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_TVM_A = "AK"; process.env.RMF_INTEG_TEST_TVM_S = "SK";
  const cid = connector({ impl: "tenable_vm_api", product: "tenable_vm", system_id: system("TEST tenable vm stale"), config: { accessKeyEnv: "RMF_INTEG_TEST_TVM_A", secretKeyEnv: "RMF_INTEG_TEST_TVM_S" } });
  r("UPDATE integ_connectors SET cursor = ? WHERE id = ?", JSON.stringify({ since: 1700000000, pending: [{ uuid: "old-1", kind: "found", startedAt: Math.floor(Date.now() / 1000) - 30 * 3600 }] }), cid);
  const asked: string[] = [];
  const fake = async (url: string, init: RequestInit) => {
    const u = new URL(url); asked.push(`${init.method ?? "GET"} ${u.pathname}`);
    if (u.pathname === "/vulns/export") return new Response(JSON.stringify({ export_uuid: `new-${asked.length}` }), { status: 200 });
    if (/\/status$/.test(u.pathname)) return new Response(JSON.stringify({ status: "FINISHED", chunks_available: [] }), { status: 200 });
    return new Response("{}", { status: 404 });
  };
  const res = await syncApi(admin, loadC(cid)!, {}, fake);
  assert.ok(!asked.some((x) => x.includes("old-1")), "the expired export is not polled");
  assert.equal(asked.filter((x) => x === "POST /vulns/export").length, 2);
  assert.match(res.message!, /older than 20 hours and were requested again/);
  delete process.env.RMF_INTEG_TEST_TVM_A; delete process.env.RMF_INTEG_TEST_TVM_S;
});

test("Rapid7: Basic auth, zero-based pages of 500, findings per asset, details once per vulnerability; a missed finding is not detected, not closed", async () => {
  const { syncApi } = await import("../../src/lib/integ-connectors.ts");
  const { connector: loadC } = await import("../../src/lib/integ.ts");
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_R7 = "TEST-PASS";
  const cid = connector({ impl: "rapid7_api", product: "rapid7", system_id: system("TEST rapid7"), config: { baseUrl: "https://r7.example.test:3780", username: "svc-ramp", passwordEnv: "RMF_INTEG_TEST_R7" } });
  let second = false; const urls: string[] = []; const auths = new Set<string | null>();
  const fake = async (url: string, init: RequestInit) => {
    urls.push(url); auths.add(new Headers(init.headers).get("authorization"));
    const u = new URL(url);
    if (u.pathname === "/api/3/assets") return new Response(JSON.stringify(u.searchParams.get("page") === "0" ? { resources: [{ id: 1, hostName: "r7host", ip: "10.9.8.7", vulnerabilities: { total: 2 } }], page: { totalPages: 2 } } : { resources: [{ id: 2, hostName: "clean", vulnerabilities: { total: 0 } }], page: { totalPages: 2 } }), { status: 200 });
    if (u.pathname === "/api/3/assets/1/vulnerabilities") return new Response(JSON.stringify({ resources: second ? [{ id: "v1", status: "vulnerable", results: [{ port: 22, protocol: "tcp" }] }] : [{ id: "v1", status: "vulnerable", results: [{ port: 22, protocol: "tcp" }] }, { id: "v2", status: "vulnerable", results: [{ port: 443, protocol: "tcp" }] }], page: { totalPages: 1 } }), { status: 200 });
    if (u.pathname.startsWith("/api/3/vulnerabilities/")) return new Response(JSON.stringify({ title: `TEST ${u.pathname.split("/").pop()}`, severity: "Severe", cvss: { v3: { score: 7.5 } } }), { status: 200 });
    return new Response("{}", { status: 404 });
  };
  const r = await syncApi(admin, loadC(cid)!, {}, fake);
  assert.match(r.message!, /2 new/);
  assert.deepEqual([...auths], [`Basic ${Buffer.from("svc-ramp:TEST-PASS").toString("base64")}`]);
  assert.ok(urls.includes("https://r7.example.test:3780/api/3/assets?page=0&size=500") && urls.includes("https://r7.example.test:3780/api/3/assets?page=1&size=500"));
  assert.ok(!urls.some((x) => x.includes("/assets/2/vulnerabilities")), "an assessed asset with no vulnerabilities needs no call");
  // Next sync: v2 is no longer reported on the re-checked asset: not detected (pending verification), not closed.
  second = true;
  await syncApi(admin, loadC(cid)!, {}, fake);
  const states = all<{ title: string; state: string }>("SELECT title, state FROM integ_obs WHERE connector_id = ? ORDER BY title", cid);
  assert.deepEqual(states.map((x) => [x.title, x.state]), [["TEST v1", "open"], ["TEST v2", "not detected"]]);
  delete process.env.RMF_INTEG_TEST_R7;
});

test("Qualys: Basic auth with X-Requested-With, every status, the WARNING next batch, KnowledgeBase lookup, cursor from the request time", async () => {
  const { syncApi } = await import("../../src/lib/integ-connectors.ts");
  const { connector: loadC } = await import("../../src/lib/integ.ts");
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_QUALYS = "TEST-PASS";
  const cid = connector({ impl: "qualys_api", product: "qualys", system_id: system("TEST qualys"), config: { baseUrl: "https://qualysapi.gov1.example.test", username: "ramp_ro", passwordEnv: "RMF_INTEG_TEST_QUALYS" } });
  const seen: { url: string; h: Headers }[] = [];
  const h = (id: string, qid: string) => `<HOST><ID>${id}</ID><IP>10.0.5.${id}</IP><DETECTION_LIST><DETECTION><QID>${qid}</QID><TYPE>Confirmed</TYPE><SEVERITY>5</SEVERITY><STATUS>New</STATUS></DETECTION></DETECTION_LIST></HOST>`;
  const wrap = (x: string, w = "") => `<HOST_LIST_VM_DETECTION_OUTPUT><RESPONSE><HOST_LIST>${x}</HOST_LIST>${w}</RESPONSE></HOST_LIST_VM_DETECTION_OUTPUT>`;
  const fake = async (url: string, init: RequestInit) => {
    const hd = new Headers(init.headers); seen.push({ url, h: hd });
    const u = new URL(url);
    if (u.pathname.includes("knowledge_base")) return new Response(`<KNOWLEDGE_BASE_VULN_LIST_OUTPUT><RESPONSE><VULN_LIST><VULN><QID>100</QID><TITLE>TEST qualys vuln</TITLE><CVSS_V3><BASE>9.8</BASE></CVSS_V3></VULN></VULN_LIST></RESPONSE></KNOWLEDGE_BASE_VULN_LIST_OUTPUT>`, { status: 200 });
    if (u.searchParams.get("id_min") === "2") return new Response(wrap(h("2", "100")), { status: 200 });
    return new Response(wrap(h("1", "100"), "<WARNING><URL><![CDATA[https://qualysapi.gov1.example.test/api/2.0/fo/asset/host/vm/detection/?action=list&id_min=2]]></URL></WARNING>"), { status: 200 });
  };
  const r = await syncApi(admin, loadC(cid)!, {}, fake);
  assert.match(r.message!, /2 new/);
  assert.equal(seen[0].h.get("x-requested-with"), "RAMP integration (read-only)"); assert.equal(seen[0].h.get("authorization"), `Basic ${Buffer.from("ramp_ro:TEST-PASS").toString("base64")}`);
  const q = new URL(seen[0].url).searchParams;
  assert.deepEqual([q.get("status"), q.get("show_results"), q.get("truncation_limit")], ["New,Active,Re-Opened,Fixed", "1", "1000"]);
  assert.ok(seen.some((x) => x.url.includes("id_min=2")) && seen.some((x) => x.url.includes("knowledge_base") && x.url.includes("ids=100")));
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND title = 'TEST qualys vuln' AND severity = 'critical'", cid), 2);
  delete process.env.RMF_INTEG_TEST_QUALYS;
});

test("CrowdStrike hosts: combined devices with the field list, next offset followed, stale and RFM sensors open", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_FALCON_H = "TEST-SECRET";
  const cid = connector({ impl: "crowdstrike_api", product: "crowdstrike", system_id: system("TEST falcon hosts"), config: { cloud: "us-gov-1", clientId: "0123456789abcdef0123456789abcdef", clientSecretEnv: "RMF_INTEG_TEST_FALCON_H", lookbackDays: "1", hosts: "yes", staleDays: "7" } });
  const urls: string[] = [];
  const now = Date.now();
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  const fake = async (url: string) => {
    urls.push(url);
    if (url.endsWith("/oauth2/token")) return json({ access_token: "TEST-TOKEN", expires_in: 1799 }, 201);
    if (url.includes("/alerts/queries/alerts/v2")) return json({ meta: { pagination: { offset: 0, limit: 100, total: 0 } }, resources: [] });
    if (url.includes("/devices/combined/devices/v1")) {
      const off = new URL(url).searchParams.get("offset");
      if (!off) return json({ meta: { pagination: { total: 3, next: "NEXT-1" } }, resources: [
        { device_id: "d1", hostname: "ws01", machine_domain: "example.test", local_ip: "192.0.2.41", mac_address: "00-15-5d-01-02-03", os_version: "Windows 11", platform_name: "Windows", agent_version: "7.20", status: "normal", reduced_functionality_mode: "no", last_seen: new Date(now - 3600_000).toISOString() },
        { device_id: "d2", hostname: "ws02", local_ip: "192.0.2.42", platform_name: "Linux", reduced_functionality_mode: "yes", last_seen: new Date(now - 3600_000).toISOString() } ] });
      return json({ meta: { pagination: { total: 3 } }, resources: [{ device_id: "d3", hostname: "old03", local_ip: "192.0.2.43", platform_name: "Mac", reduced_functionality_mode: "no", last_seen: new Date(now - 30 * 86400000).toISOString() }] });
    }
    return json({}, 404);
  };
  const r = await syncApi(admin, loadConnector(cid)!, {}, fake);
  assert.match(r.message!, /3 new and 0 updated/);
  const dev = urls.filter((u) => u.includes("/devices/combined/devices/v1"));
  assert.equal(dev.length, 2); assert.equal(new URL(dev[1]).searchParams.get("offset"), "NEXT-1");
  assert.match(new URL(dev[0]).searchParams.get("fields")!, /^device_id,hostname,local_ip,mac_address/);
  assert.equal(count("SELECT * FROM integ_obs WHERE connector_id = ? AND state = 'open'", cid), 2, "the RFM sensor and the stale one");
  delete process.env.RMF_INTEG_TEST_FALCON_H;
});
