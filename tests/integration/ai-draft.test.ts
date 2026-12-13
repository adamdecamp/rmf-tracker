// Drafting statements against a stand-in model server on this machine: off until turned on, only editors, what is sent
// (and what is not), the key from the environment, the audit entry without the text, and server errors.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { all, run, setSetting } from "../../src/lib/db.ts";
import { draftStatement, aiReady } from "../../src/lib/ai-draft.ts";
import { system, user, role } from "./fixtures.ts";

type Seen = { url: string; auth: string | undefined; body: { model: string; messages: { role: string; content: string }[] } };
const seen: Seen[] = [];
let reply: { status: number; body: unknown } = { status: 200, body: { choices: [{ message: { content: "The ISSO approves each account request. [TO CONFIRM: review frequency]" } }] } };
const srv = http.createServer((req, res) => {
  let b = "";
  req.on("data", (d) => (b += d));
  req.on("end", () => {
    seen.push({ url: req.url ?? "", auth: req.headers.authorization, body: JSON.parse(b) });
    res.writeHead(reply.status, { "Content-Type": "application/json" }).end(JSON.stringify(reply.body));
  });
});
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
const port = (srv.address() as { port: number }).port;
after(() => srv.close());

run("INSERT OR IGNORE INTO controls(id, rev, family_id, label, title, sort_id, params, statement) VALUES ('zd-1', 'rev5', 'zd', 'ZD-1', 'TEST drafting control', 'zd-1', '[]', ?)",
  JSON.stringify({ prose: "Approve accounts before they are created.", items: [] }));
const sys = system("Draft Test System");
run("UPDATE systems SET description = 'Test portal for grant applications.', environment = 'Test data center.' WHERE id = ?", sys);
run("INSERT INTO system_controls(system_id, control_id, origin, impl_status, impl_statement) VALUES (?, 'zd-1', 'baseline', 'Planned', '')", sys);
run("INSERT INTO poam_items(system_id, control_id, weakness, severity, status) VALUES (?, 'zd-1', 'SECRET-WEAKNESS-TEXT', 'High', 'Open')", sys);
const isso = user(), sca = user();
role(isso, sys, "ISSO"); role(sca, sys, "SCA");

test("drafting is off until an administrator turns it on and names the server and model", async () => {
  assert.equal(aiReady(), false);
  await assert.rejects(draftStatement(isso, sys, "zd-1", ""), /not turned on/);
  setSetting("ai_enabled", "1");
  assert.equal(aiReady(), false, "no address or model yet");
  setSetting("ai_url", `http://127.0.0.1:${port}/v1`); setSetting("ai_model", "test-model");
  assert.equal(aiReady(), true);
  assert.equal(seen.length, 0, "nothing was sent while it was off");
});

test("an editor gets a draft built from the control and the system's description only; nothing is saved", async () => {
  process.env.RMF_AI_API_KEY = "test-key-not-real";
  const r = await draftStatement(isso, sys, "zd-1", "Accounts are approved.");
  delete process.env.RMF_AI_API_KEY;
  assert.equal(r.text, "The ISSO approves each account request. [TO CONFIRM: review frequency]");
  assert.equal(r.model, "test-model");
  const s = seen.at(-1)!;
  assert.equal(s.url, "/v1/chat/completions");
  assert.equal(s.auth, "Bearer test-key-not-real");
  assert.equal(s.body.model, "test-model");
  const sent = s.body.messages.map((m) => m.content).join("\n");
  assert.match(sent, /ZD-1 TEST drafting control/);
  assert.match(sent, /Approve accounts before they are created\./);
  assert.match(sent, /Test portal for grant applications\./);
  assert.match(sent, /Current draft to improve[^\n]*\nAccounts are approved\./);
  assert.doesNotMatch(sent, /SECRET-WEAKNESS-TEXT/, "POA&M items are never sent");
  assert.equal(all<{ impl_statement: string }>("SELECT impl_statement FROM system_controls WHERE system_id = ? AND control_id = 'zd-1'", sys)[0].impl_statement, "", "the draft is not saved");
  const a = all<{ details: string; entity_id: string }>("SELECT details, entity_id FROM audit_log WHERE action = 'Asked for a statement draft' AND system_id = ?", sys).at(-1)!;
  assert.equal(a.entity_id, "zd-1");
  assert.deepEqual(JSON.parse(a.details), { model: "test-model", ok: true, chars: r.text.length, improved: true });
  assert.doesNotMatch(a.details, /approves/, "the audit entry has no draft text");
});

test("without an API key no Authorization header is sent", async () => {
  await draftStatement(isso, sys, "zd-1", "");
  assert.equal(seen.at(-1)!.auth, undefined);
});

test("people who can't edit the control get no draft, and nothing is sent", async () => {
  const before = seen.length;
  await assert.rejects(draftStatement(sca, sys, "zd-1", ""), /role that can edit/);
  await assert.rejects(draftStatement(user(), sys, "zd-1", ""), /role that can edit/);
  await assert.rejects(draftStatement(isso, sys, "zd-404", ""), /not selected/);
  assert.equal(seen.length, before);
});

test("a server error is shown and audited", async () => {
  reply = { status: 404, body: { error: { message: "model 'test-model' not found" } } };
  await assert.rejects(draftStatement(isso, sys, "zd-1", ""), /HTTP 404: model 'test-model' not found/);
  reply = { status: 200, body: { choices: [{ message: { content: "" } }] } };
  await assert.rejects(draftStatement(isso, sys, "zd-1", ""), /no draft/);
  const last = all<{ details: string }>("SELECT details FROM audit_log WHERE action = 'Asked for a statement draft' ORDER BY id DESC LIMIT 2").map((x) => JSON.parse(x.details));
  assert.equal(last[0].ok, false); assert.equal(last[1].ok, false);
  assert.match(last[1].error, /HTTP 404/);
});

test("a remote address must be https", async () => {
  setSetting("ai_url", "http://llm.example.test/v1");
  await assert.rejects(draftStatement(isso, sys, "zd-1", ""), /must use https/);
  setSetting("ai_url", `http://127.0.0.1:${port}/v1`);
});
