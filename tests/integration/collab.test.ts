// Collaboration tools through the database (collab.ts): connections off until turned on, admin-only settings, who may
// push, one ticket per record and connection, status and approval read back, Teams notices in the background, SharePoint
// listing, download and upload confined to the connection's folder, the spillage screen on outgoing text, and the audit
// log. Replies are fakes in the documented shapes; nothing here reaches a real service.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run, setSetting } from "../../src/lib/db.ts";
import { user, system, role, count } from "./fixtures.ts";

const SYS_ID = "0123456789abcdef0123456789abcdef";
type Call = { url: URL; method: string; auth: string | null; body: string };
function fake(reply: (c: Call) => Response) {
  const calls: Call[] = [];
  const f = async (url: string, init: RequestInit) => {
    const c = { url: new URL(url), method: init.method ?? "GET", auth: new Headers(init.headers).get("authorization"), body: typeof init.body === "string" ? init.body : init.body instanceof URLSearchParams ? init.body.toString() : init.body ? "[binary]" : "" };
    calls.push(c); return reply(c);
  };
  return { f, calls };
}
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
const poam = (sid: number, weakness = "TEST weakness") => Number(run("INSERT INTO poam_items(system_id, weakness, description, severity, status, scheduled_completion) VALUES (?,?,?,?,?,?)", sid, weakness, "TEST description", "High", "Open", "2027-02-01").lastInsertRowid);

test("Jira: admin sets it up, it starts off, editors push one issue per item, status read back, everything audited", async () => {
  const { saveTarget, pushPoam, refreshLinks, linksFor, testTarget } = await import("../../src/lib/collab.ts");
  setSetting("network_mode", "connected");
  const sid = system("TEST collab jira"), admin = user({ admin: true }), isso = user(), viewer = user();
  role(isso, sid, "ISSO"); role(viewer, sid, "VIEW");
  const cfg = { deployment: "datacenter", baseUrl: "https://jira.example.test", tokenEnv: "RMF_INTEG_TEST_JIRA", project: "SEC", labels: "ramp", dueDate: "1" };
  await assert.rejects(() => saveTarget(isso, { kind: "jira", name: "Jira", config: cfg, enabled: true }), /administrator/);
  await assert.rejects(() => saveTarget(admin, { kind: "jira", name: "Jira", config: { ...cfg, tokenEnv: "plain-secret" }, enabled: false }), /RMF_INTEG_/);
  const tid = await saveTarget(admin, { kind: "jira", name: "TEST Jira", config: cfg, enabled: false });
  assert.ok(!get<{ config: string }>("SELECT config FROM collab_targets WHERE id = ?", tid)!.config.includes("TOKEN-VALUE"));
  const pid = poam(sid);
  const created = fake((c) => c.method === "POST" ? json({ id: "10001", key: "SEC-1", self: "x" }, 201) : json({ key: "SEC-1", fields: { status: { name: "In Progress", statusCategory: { key: "indeterminate" } }, resolution: null } }));
  await assert.rejects(() => pushPoam(isso, sid, pid, tid, created.f), /turned off/, "off until an admin turns it on");
  await saveTarget(admin, { id: tid, kind: "jira", name: "TEST Jira", config: cfg, enabled: true });
  await assert.rejects(() => pushPoam(viewer, sid, pid, tid, created.f), /roles on this system/);
  await assert.rejects(() => pushPoam(isso, sid, pid, tid, created.f), /RMF_INTEG_TEST_JIRA is not set/);
  process.env.RMF_INTEG_TEST_JIRA = "TOKEN-VALUE";
  setSetting("network_mode", "airgapped");
  await assert.rejects(() => pushPoam(isso, sid, pid, tid, created.f), /Air-gapped/);
  setSetting("network_mode", "connected");
  const made = await pushPoam(isso, sid, pid, tid, created.f);
  assert.equal(made.key, "SEC-1"); assert.equal(made.url, "https://jira.example.test/browse/SEC-1");
  const post = created.calls[0]!;
  assert.equal(post.url.pathname, "/rest/api/2/issue"); assert.equal(post.auth, "Bearer TOKEN-VALUE");
  const body = JSON.parse(post.body) as { fields: Record<string, unknown> };
  assert.equal(body.fields.duedate, "2027-02-01"); assert.ok(!String(body.fields.description).includes("TEST description"), "summary by default");
  await assert.rejects(() => pushPoam(isso, sid, pid, tid, created.f), /already SEC-1/);
  assert.match(await refreshLinks(isso, sid, "poam", pid, created.f), /SEC-1: In Progress/);
  const [l] = await linksFor("poam", pid);
  assert.deepEqual([l!.ext_state, l!.ext_status, l!.target], ["in_progress", "In Progress", "TEST Jira"]);
  assert.equal(created.calls.at(-1)!.url.searchParams.get("fields"), "status,resolution,resolutiondate");
  const t = fake((c) => c.url.pathname.endsWith("/myself") ? json({ displayName: "RAMP Bot" }) : json({ key: "SEC" }));
  assert.match(await testTarget(admin, tid, t.f), /Connected as RAMP Bot; project SEC/);
  assert.equal(count("SELECT * FROM audit_log WHERE action = 'Sent POA&M item to collaboration tool' AND system_id = ?", sid), 1);
  assert.equal(count("SELECT * FROM audit_log WHERE action IN ('Added collaboration connection','Updated collaboration connection')"), 2);
  delete process.env.RMF_INTEG_TEST_JIRA;
});

test("spillage screen: an item whose text matches an indicator is not sent anywhere", async () => {
  const { saveTarget, pushPoam } = await import("../../src/lib/collab.ts");
  setSetting("network_mode", "connected");
  const sid = system("TEST collab spill"), admin = user({ admin: true }), isso = user(); role(isso, sid, "ISSO");
  const tid = await saveTarget(admin, { kind: "jira", name: "TEST Jira spill", config: { deployment: "datacenter", baseUrl: "https://jira.example.test", tokenEnv: "RMF_INTEG_TEST_J2", project: "SEC" }, enabled: true });
  process.env.RMF_INTEG_TEST_J2 = "x";
  setSetting("integ_spill_words", "PROJECT ZEBRA");
  const pid = poam(sid, "Weakness in PROJECT ZEBRA enclave");
  const f = fake(() => json({ key: "SEC-9" }, 201));
  await assert.rejects(() => pushPoam(isso, sid, pid, tid, f.f), /spillage indicator #1/);
  assert.equal(f.calls.length, 0, "nothing left RAMP");
  setSetting("integ_spill_words", "");
  delete process.env.RMF_INTEG_TEST_J2;
});

test("ServiceNow: incident for a POA&M item, change request for a RAMP change, approval read back", async () => {
  const { saveTarget, pushPoam, pushChange, refreshLinks, linksFor } = await import("../../src/lib/collab.ts");
  setSetting("network_mode", "connected");
  const sid = system("TEST collab sn"), admin = user({ admin: true }), isso = user(); role(isso, sid, "ISSO");
  const tid = await saveTarget(admin, { kind: "servicenow", name: "TEST SN", enabled: true,
    config: { instance: "https://agency.service-now.test", username: "ramp.int", passwordEnv: "RMF_INTEG_TEST_SN2", assignmentGroup: "Information Security" } });
  process.env.RMF_INTEG_TEST_SN2 = "PW";
  const pid = poam(sid);
  const cid = Number(run("INSERT INTO change_requests(system_id, title, description, status, requested_by) VALUES (?,?,?, 'Proposed', ?)", sid, "TEST patch", "d", isso.id).lastInsertRowid);
  await assert.rejects(() => pushChange(isso, sid, cid, tid), /isn't set up to take change requests/);
  await saveTarget(admin, { id: tid, kind: "servicenow", name: "TEST SN", enabled: true,
    config: { instance: "https://agency.service-now.test", username: "ramp.int", passwordEnv: "RMF_INTEG_TEST_SN2", assignmentGroup: "Information Security", changes: "1" } });
  let approval = "requested";
  const f = fake((c) => {
    if (c.method === "POST") return json({ result: { sys_id: SYS_ID, number: c.url.pathname.endsWith("/incident") ? "INC0010001" : "CHG0030001" } }, 201);
    const table = c.url.pathname.split("/")[4];
    return json({ result: { number: { value: "N", display_value: "N" }, state: table === "incident" ? { value: "6", display_value: "Resolved" } : { value: "-3", display_value: "Authorize" }, approval: { value: approval, display_value: approval }, closed_at: { value: "", display_value: "" } } });
  });
  assert.equal((await pushPoam(isso, sid, pid, tid, f.f)).key, "INC0010001");
  const p = f.calls[0]!;
  assert.equal(p.url.pathname, "/api/now/table/incident"); assert.equal(p.url.searchParams.get("sysparm_input_display_value"), "true");
  assert.equal(p.auth, `Basic ${Buffer.from("ramp.int:PW").toString("base64")}`);
  assert.equal((JSON.parse(p.body) as { assignment_group: string; correlation_id: string }).correlation_id, `RAMP-POAM-${pid}`);
  assert.equal((await pushChange(isso, sid, cid, tid, f.f)).key, "CHG0030001");
  await refreshLinks(isso, sid, "poam", pid, f.f);
  assert.equal((await linksFor("poam", pid))[0]!.ext_state, "done");
  approval = "approved";
  assert.match(await refreshLinks(isso, sid, "change", cid, f.f), /approval: approved/);
  const get1 = f.calls.at(-1)!;
  assert.equal(get1.url.pathname, `/api/now/table/change_request/${SYS_ID}`); assert.equal(get1.url.searchParams.get("sysparm_display_value"), "all");
  assert.equal((await linksFor("change", cid))[0]!.ext_approval, "approved");
  delete process.env.RMF_INTEG_TEST_SN2;
});

test("Teams: notices go only to connections that take the event, failures recorded and audited, never thrown", async () => {
  const { saveTarget, postNotice, targetById } = await import("../../src/lib/collab.ts");
  setSetting("network_mode", "connected"); setSetting("classification_banner", "CUI");
  const admin = user({ admin: true });
  const a = await saveTarget(admin, { kind: "teams", name: "TEST Teams ATO", enabled: true, config: { cloud: "gcchigh", webhookEnv: "RMF_INTEG_TEST_TEAMS", events: "ato_decision" } });
  const b = await saveTarget(admin, { kind: "teams", name: "TEST Teams other", enabled: true, config: { cloud: "commercial", webhookEnv: "RMF_INTEG_TEST_TEAMS_B", events: "change_requested" } });
  process.env.RMF_INTEG_TEST_TEAMS = "https://agency.webhook.office365.test/hook?sig=SECRET";
  const f = fake(() => new Response("1", { status: 200 }));
  await postNotice({ event: "ato_decision", title: "Authorization decision: ATO", facts: [["System", "TMS"]], url: "https://ramp.test/x" }, f.f);
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0]!.url.hostname, "agency.webhook.office365.test");
  const msg = JSON.parse(f.calls[0]!.body) as { attachments: { content: { body: { text?: string }[] } }[] };
  assert.equal(msg.attachments[0]!.content.body[0]!.text, "CUI");
  assert.match((await targetById(a))!.last_result ?? "", /^Posted/);
  const bad = fake(() => new Response("no", { status: 400 }));
  await postNotice({ event: "ato_decision", title: "x", facts: [], url: null }, bad.f);
  assert.match((await targetById(a))!.last_result ?? "", /^Failed/);
  assert.ok(!((await targetById(a))!.last_result ?? "").includes("SECRET"), "the webhook URL is never recorded");
  assert.equal((await targetById(b))!.last_result, null, "other events' connections untouched");
  assert.ok(count("SELECT * FROM audit_log WHERE action = 'Teams notice failed'") >= 1);
  setSetting("classification_banner", ""); delete process.env.RMF_INTEG_TEST_TEAMS;
});

test("SharePoint: lists the connection's folder, downloads only inside it from the site's host, uploads without overwriting", async () => {
  const { saveTarget, spList, spDownload, spUpload, linksFor } = await import("../../src/lib/collab.ts");
  setSetting("network_mode", "connected");
  const sid = system("TEST collab sp"), admin = user({ admin: true }), isso = user(); role(isso, sid, "ISSO");
  run("UPDATE systems SET acronym = 'TSP' WHERE id = ?", sid);
  const tid = await saveTarget(admin, { kind: "sharepoint", name: "TEST SP", enabled: true, config: {
    cloud: "usgov", scope: "https://graph.microsoft.us/.default", tenantId: "00000000-0000-0000-0000-000000000001", clientId: "00000000-0000-0000-0000-000000000002",
    secretEnv: "RMF_INTEG_TEST_SP", siteUrl: "https://agency.sharepoint.us/sites/ISSO", folder: "RAMP/Evidence" } });
  process.env.RMF_INTEG_TEST_SP = "CS";
  let parentPath = "/drive/root:/RAMP/Evidence", dlHost = "agency.sharepoint.us";
  const f = fake((c) => {
    if (c.url.hostname === "login.microsoftonline.us") return json({ access_token: "AT", token_type: "Bearer" });
    if (c.url.hostname === "agency.sharepoint.us") return new Response("file bytes");
    const p = decodeURIComponent(c.url.pathname);
    if (p.startsWith("/v1.0/sites/agency.sharepoint.us:/sites/ISSO")) return json({ id: "site-1" });
    if (p.endsWith("/drives")) return json({ value: [{ id: "drive-1", name: "Documents" }] });
    if (p.endsWith(":/children")) return json({ value: [{ id: "I1", name: "scan.pdf", size: 10, file: {} }, { id: "F1", name: "Q1", folder: { childCount: 1 } }] });
    if (p.startsWith("/v1.0/drives/drive-1/items/")) return json({ id: "I1", name: "scan.pdf", size: 10, file: {}, webUrl: "https://agency.sharepoint.us/w", parentReference: { path: parentPath }, "@microsoft.graph.downloadUrl": `https://${dlHost}/dl?token=x` });
    if (c.method === "PUT") return json({ id: "NEW1", name: "x", webUrl: "https://agency.sharepoint.us/new" }, 201);
    return json({}, 404);
  });
  const r = await spList(isso, sid, tid, "", f.f);
  assert.deepEqual(r.items.map((i) => i.name), ["Q1", "scan.pdf"], "folders first");
  assert.equal(f.calls[0]!.url.hostname, "login.microsoftonline.us");
  assert.equal(new URLSearchParams(f.calls[0]!.body).get("scope"), "https://graph.microsoft.us/.default");
  assert.match(decodeURIComponent(f.calls.at(-1)!.url.pathname), /^\/v1\.0\/drives\/drive-1\/root:\/RAMP\/Evidence:\/children$/);
  await assert.rejects(() => spList(isso, sid, tid, "../Secret", f.f), /inside/);
  const got = await spDownload(isso, sid, tid, "I1", f.f);
  assert.equal(got.data.toString(), "file bytes");
  assert.equal(f.calls.at(-1)!.auth, null, "no token sent to the pre-authenticated download address");
  parentPath = "/drive/root:/Other"; await assert.rejects(() => spDownload(isso, sid, tid, "I1", f.f), /outside the connection's folder/);
  parentPath = "/drive/root:/RAMP/Evidence/Q1"; dlHost = "evil.example.test"; await assert.rejects(() => spDownload(isso, sid, tid, "I1", f.f), /not the site's host/);
  dlHost = "agency.sharepoint.us";
  const aid = Number(run("INSERT INTO artifacts(system_id, title, category, filename, stored_name, mime, size, sha256, uploaded_by) VALUES (?,?,?,?,?,?,?,?,?)", sid, "Plan", "Evidence", "plan.txt", "x.txt", "text/plain", 4, "abc", isso.id).lastInsertRowid);
  await assert.rejects(() => spUpload(isso, sid, tid, aid, () => Buffer.from("data"), f.f), /isn't set up to store files/);
  await saveTarget(admin, { id: tid, kind: "sharepoint", name: "TEST SP", enabled: true, config: {
    cloud: "usgov", scope: "https://graph.microsoft.us/.default", tenantId: "00000000-0000-0000-0000-000000000001", clientId: "00000000-0000-0000-0000-000000000002",
    secretEnv: "RMF_INTEG_TEST_SP", siteUrl: "https://agency.sharepoint.us/sites/ISSO", folder: "RAMP/Evidence", allowUpload: "1" } });
  assert.equal(await spUpload(isso, sid, tid, aid, () => Buffer.from("data"), f.f), `RAMP/Evidence/TSP/${aid}-plan.txt`);
  const put = f.calls.at(-1)!;
  assert.equal(put.method, "PUT"); assert.equal(put.url.searchParams.get("@microsoft.graph.conflictBehavior"), "fail");
  assert.equal((await linksFor("artifact", aid))[0]!.ext_url, "https://agency.sharepoint.us/new");
  assert.equal(count("SELECT * FROM audit_log WHERE action = 'Stored artifact in SharePoint' AND system_id = ?", sid), 1);
  delete process.env.RMF_INTEG_TEST_SP;
});
