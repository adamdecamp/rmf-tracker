// Collaboration tools (collab-core.ts): settings checks, request bodies and reading replies. The replies are
// hand-written in the shapes the vendors document (Jira REST API v2, ServiceNow Table API, Microsoft Graph), not real data.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanConfig, configProblems, targetUrls, siteParts, poamText, jiraIssueBody, jiraAuth, jiraCreated, jiraStatus, jiraErrors, snPoamBody, snChangeBody, snCreated, snStatus,
  teamsMessage, teamsEvents, noticeText, driveItems, pickDrive, drivePath, spFileName, type PoamOut,
} from "../src/lib/collab-core.ts";

const poam: PoamOut = { id: 42, system: "TEST Mission System", acronym: "TMS", weakness: "Accounts not reviewed", description: "Secret detail of the weakness.", remediation: "Review quarterly.",
  control: "AC-2", severity: "High", status: "Ongoing", due: "2027-03-01", url: "https://ramp.example.test/systems/1/poam/42" };

test("settings: secrets only by RMF_INTEG_ variable name, URLs https, fields limited to each kind", () => {
  const jira = cleanConfig("jira", { deployment: "cloud", baseUrl: "https://example.atlassian.test/", email: "bot@example.test", tokenEnv: "RMF_INTEG_JIRA", project: "SEC", extra: "dropped" });
  assert.equal(jira.baseUrl, "https://example.atlassian.test"); assert.equal(jira.extra, undefined);
  assert.deepEqual(configProblems("jira", jira), []);
  assert.ok(configProblems("jira", { ...jira, tokenEnv: "hunter2" }).some((p) => /RMF_INTEG_/.test(p)));
  assert.ok(configProblems("jira", { ...jira, email: "" }).some((p) => /email/.test(p)), "Cloud needs the email");
  assert.deepEqual(configProblems("jira", { ...jira, deployment: "datacenter", email: "", baseUrl: "https://jira.example.test/jira" }), [], "Data Center with a context path, no email");
  assert.ok(configProblems("jira", { ...jira, baseUrl: "http://jira.example.test" }).length);
  assert.ok(configProblems("servicenow", { instance: "https://x.service-now.test", username: "u", passwordEnv: "RMF_INTEG_SN" }).length === 0);
  assert.ok(configProblems("servicenow", { instance: "https://x.service-now.test/path", authMode: "bearer", tokenEnv: "x" }).length === 2);
  assert.ok(configProblems("teams", { cloud: "dod", webhookEnv: "RMF_INTEG_T", events: "ato_decision" }).some((p) => /bots only/.test(p)), "DoD Teams refused, with the reason");
  assert.deepEqual(configProblems("teams", { cloud: "gcchigh", webhookEnv: "RMF_INTEG_T", events: "ato_decision,nonsense" }), []);
  assert.deepEqual(teamsEvents({ events: "ato_decision,nonsense, poam_closure" }), ["ato_decision", "poam_closure"]);
  const sp = { cloud: "usgov", tenantId: "00000000-0000-0000-0000-000000000001", clientId: "00000000-0000-0000-0000-000000000002", secretEnv: "RMF_INTEG_SP", siteUrl: "https://agency.sharepoint.us/sites/ISSO" };
  assert.ok(configProblems("sharepoint", sp).some((p) => /scope/.test(p)), "the Government Graph scope is never guessed");
  assert.deepEqual(configProblems("sharepoint", { ...sp, scope: "https://graph.microsoft.us/.default" }), []);
  assert.deepEqual(configProblems("sharepoint", { ...sp, cloud: "commercial", siteUrl: "https://agency.sharepoint.com/sites/ISSO" }), []);
});

test("hosts: each target names the hosts it calls, including Microsoft's sign-in and Graph for the cloud", () => {
  assert.deepEqual(siteParts("https://Agency.sharepoint.us/sites/ISSO"), { host: "agency.sharepoint.us", path: "/sites/ISSO" });
  assert.equal(siteParts("https://agency.example.test/sites/ISSO"), null);
  assert.deepEqual(targetUrls("sharepoint", { cloud: "dod", siteUrl: "https://agency.sharepoint.us/sites/A" }), ["https://login.microsoftonline.us", "https://dod-graph.microsoft.us", "https://agency.sharepoint.us"]);
  assert.deepEqual(targetUrls("teams", {}, "https://hooks.example.test/x?sig=abc"), ["https://hooks.example.test/x?sig=abc"]);
  assert.deepEqual(targetUrls("teams", {}), []);
});

test("what leaves RAMP: a summary by default, descriptions only when chosen, and the closure rule stated", () => {
  const short = poamText(poam, {});
  assert.match(short, /POA&M item #42 on TEST Mission System \(TMS\)/);
  assert.match(short, /Control: AC-2/); assert.match(short, /Closure is approved in RAMP/);
  assert.ok(!short.includes("Secret detail"), "summary carries no description");
  assert.match(poamText(poam, { detail: "full" }), /Secret detail of the weakness[\s\S]*Review quarterly/);
});

test("Jira: issue body, both sign-in kinds, created key, status categories and error text", () => {
  const b = jiraIssueBody({ project: "SEC", labels: "ramp, poam", dueDate: "1" }, poam);
  assert.deepEqual(b.fields.project, { key: "SEC" }); assert.deepEqual(b.fields.issuetype, { name: "Task" });
  assert.equal(b.fields.summary, "[RAMP POA&M #42] TMS: Accounts not reviewed");
  assert.deepEqual(b.fields.labels, ["ramp", "poam"]); assert.equal(b.fields.duedate, "2027-03-01");
  assert.equal("duedate" in jiraIssueBody({ project: "SEC" }, poam).fields, false, "due date only when chosen");
  assert.equal(jiraAuth({ deployment: "cloud", email: "a@b.test" }, "tok"), `Basic ${Buffer.from("a@b.test:tok").toString("base64")}`);
  assert.equal(jiraAuth({ deployment: "datacenter" }, "tok"), "Bearer tok");
  assert.deepEqual(jiraCreated({ id: "10001", key: "SEC-7", self: "x" }, "https://jira.test"), { id: "10001", key: "SEC-7", url: "https://jira.test/browse/SEC-7" });
  assert.throws(() => jiraCreated({ errors: {} }, "x"), /key/);
  const st = (cat: string, name: string, res?: string) => jiraStatus({ key: "SEC-7", fields: { status: { name, statusCategory: { key: cat } }, resolution: res ? { name: res } : null, resolutiondate: res ? "2027-01-02T03:04:05.000+0000" : null } });
  assert.deepEqual([st("new", "To Do").state, st("indeterminate", "In Progress").state, st("done", "Done", "Done").state, st("done", "Done", "Won't Do").state], ["open", "in_progress", "done", "cancelled"]);
  assert.equal(st("done", "Closed", "Fixed").status, "Closed (Fixed)");
  assert.equal(jiraErrors({ errorMessages: ["Bad"], errors: { duedate: "Field 'duedate' cannot be set." } }), "Bad; duedate: Field 'duedate' cannot be set.");
});

test("ServiceNow: incident and change bodies, created sys_id, state and approval from display_value=all", () => {
  const inc = snPoamBody({ assignmentGroup: "Information Security" }, poam);
  assert.deepEqual([inc.urgency, inc.impact, inc.correlation_id, inc.assignment_group], ["1", "1", "RAMP-POAM-42", "Information Security"]);
  assert.ok(inc.short_description.length <= 160);
  const chg = snPoamBody({ poamTable: "change_request" }, poam);
  assert.equal(chg.type, "normal"); assert.equal("urgency" in chg, false);
  assert.equal(snChangeBody({}, { id: 5, system: "S", acronym: null, title: "Patch", description: "d", emergency: true, impact: "Low", url: null }).type, "emergency");
  const sysId = "0123456789abcdef0123456789abcdef";
  assert.deepEqual(snCreated({ result: { sys_id: sysId, number: "INC0010001" } }, "https://sn.test", "incident"), { id: sysId, key: "INC0010001", url: `https://sn.test/nav_to.do?uri=${encodeURIComponent(`incident.do?sys_id=${sysId}`)}` });
  assert.throws(() => snCreated({ result: {} }, "x", "incident"), /sys_id/);
  const rec = (state: string, disp: string, approval = "") => ({ result: { number: { value: "X", display_value: "X" }, state: { value: state, display_value: disp }, approval: { value: approval, display_value: approval }, closed_at: { value: "", display_value: "" } } });
  assert.deepEqual(snStatus(rec("6", "Resolved"), "incident"), { status: "Resolved", state: "done", approval: null, closedAt: null });
  assert.equal(snStatus(rec("8", "Canceled"), "incident").state, "cancelled");
  assert.deepEqual([snStatus(rec("-3", "Authorize", "requested"), "change_request").state, snStatus(rec("-3", "Authorize", "requested"), "change_request").approval], ["in_progress", "requested"]);
  assert.equal(snStatus(rec("3", "Closed", "approved"), "change_request").state, "done");
});

test("Teams: Adaptive Card message with the banner above and below, the link in text and as an action", () => {
  const n = { event: "ato_decision" as const, title: "Authorization decision: ATO", facts: [["System", "TMS"]] as [string, string][], detail: "Long detail", url: "https://ramp.test/systems/1/authorize" };
  const m = teamsMessage(n, {}, "CUI");
  assert.equal(m.type, "message");
  const card = m.attachments[0]!;
  assert.equal(card.contentType, "application/vnd.microsoft.card.adaptive");
  const body = card.content.body as { type: string; text?: string }[];
  assert.equal(body[0]!.text, "CUI"); assert.equal(body.at(-1)!.text, "CUI");
  assert.ok(body.some((b) => b.text === "[Open in RAMP](https://ramp.test/systems/1/authorize)"));
  assert.ok(!JSON.stringify(m).includes("Long detail"), "detail only when chosen");
  assert.ok(JSON.stringify(teamsMessage(n, { detail: "full" }, "")).includes("Long detail"));
  assert.match(noticeText(n, {}), /Authorization decision[\s\S]*TMS/);
});

test("SharePoint: folder listing, library choice, path encoding and file names", () => {
  const page = driveItems({ value: [
    { id: "A1", name: "Scan.pdf", size: 2048, file: { mimeType: "application/pdf" }, lastModifiedDateTime: "2026-12-01T00:00:00Z", webUrl: "https://agency.sharepoint.us/x", "@microsoft.graph.downloadUrl": "https://agency.sharepoint.us/dl", lastModifiedBy: { user: { displayName: "Test User" } } },
    { id: "F1", name: "Q1", folder: { childCount: 3 } }, { bad: true },
  ], "@odata.nextLink": "https://graph.microsoft.us/v1.0/next" });
  assert.equal(page.items.length, 2); assert.equal(page.items[0]!.by, "Test User"); assert.equal(page.items[1]!.folder, true);
  assert.equal(page.next, "https://graph.microsoft.us/v1.0/next");
  assert.throws(() => driveItems({}), /list of files/);
  assert.deepEqual(pickDrive({ value: [{ id: "d1", name: "Shared Documents" }, { id: "d2", name: "Evidence" }] }, ""), { id: "d1", name: "Shared Documents" });
  assert.deepEqual(pickDrive({ value: [{ id: "d1", name: "Documents" }, { id: "d2", name: "Evidence" }] }, "evidence"), { id: "d2", name: "Evidence" });
  assert.throws(() => pickDrive({ value: [{ id: "d1", name: "Documents" }] }, "Nope"), /Libraries: Documents/);
  assert.equal(drivePath("RAMP/Evidence", "A & B.pdf"), "RAMP/Evidence/A%20%26%20B.pdf");
  assert.equal(spFileName('a:b*c?.pdf'), "a_b_c_.pdf");
});
