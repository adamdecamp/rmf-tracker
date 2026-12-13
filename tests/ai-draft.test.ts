// Drafting statements with a model server: the address rule, what is sent, how the answer is read, and the rate limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAiUrl, checkModel, draftMessages, draftFromAnswer, completionBody, rateCheck, DRAFT_LIMIT, DRAFT_WINDOW_MS, DRAFT_MAX, type DraftInput } from "../src/lib/ai-draft-core.ts";

test("the model server address must be https, or http on this machine, with no credentials or query", () => {
  assert.deepEqual(checkAiUrl(" https://llm.example.test/v1/ "), { url: "https://llm.example.test/v1" });
  assert.deepEqual(checkAiUrl("https://llm.example.test/v1/chat/completions"), { url: "https://llm.example.test/v1" });
  assert.deepEqual(checkAiUrl("http://127.0.0.1:11434/v1"), { url: "http://127.0.0.1:11434/v1" });
  assert.deepEqual(checkAiUrl("http://localhost:8000/v1"), { url: "http://localhost:8000/v1" });
  assert.deepEqual(checkAiUrl(""), { url: "" });
  for (const bad of ["http://llm.example.test/v1", "ftp://llm.example.test", "not a url", "https://user:pw@llm.example.test/v1", "https://llm.example.test/v1?key=1"])
    assert.ok("problem" in checkAiUrl(bad), bad);
  assert.ok(checkModel("llama-3.1-8b-instruct") && checkModel("org/model:q4") && !checkModel("bad model") && !checkModel(""));
});

const input: DraftInput = {
  control: { label: "AC-2", title: "Account Management", statement: "a. Define and document the types of accounts allowed;" },
  system: { name: "Example Portal", type: "Major Application", description: "Grant applications.", boundary: "", environment: "Agency data center." },
  impl: { status: "Planned", responsibleRole: "ISSO", controlType: "Common", inheritedFrom: "Example Platform" },
  current: "",
};

test("a draft request carries the control and the system's description, and only what it was given", () => {
  const [sys, user] = draftMessages(input);
  assert.equal(sys.role, "system");
  assert.match(sys.content, /\[TO CONFIRM: /);
  assert.match(user.content, /Control: AC-2 Account Management/);
  assert.match(user.content, /types of accounts allowed/);
  assert.match(user.content, /System: Example Portal \(Major Application\)/);
  assert.match(user.content, /Environment: Agency data center\./);
  assert.match(user.content, /inherited from Example Platform/);
  assert.doesNotMatch(user.content, /Boundary:/, "empty fields are left out");
  assert.doesNotMatch(user.content, /Current draft/);
  assert.doesNotMatch(user.content, /\n{3,}/);
  const improved = draftMessages({ ...input, current: "Accounts are approved by the ISSO." })[1].content;
  assert.match(improved, /Current draft to improve \(keep its facts\):\nAccounts are approved by the ISSO\./);
  // Long fields are clipped, so one huge description can't make a huge request.
  assert.ok(draftMessages({ ...input, system: { ...input.system, description: "x".repeat(50_000) } })[1].content.length < 10_000);
  assert.deepEqual(Object.keys(completionBody("m", [])), ["model", "messages", "temperature", "max_tokens", "stream"]);
  assert.equal(completionBody("m", []).stream, false);
});

test("the answer is cleaned for the statement box, and an answer without a draft is a problem", () => {
  const ans = (content: unknown) => ({ choices: [{ message: { content } }] });
  assert.deepEqual(draftFromAnswer(ans("  The ISSO approves accounts.\r\n")), { text: "The ISSO approves accounts." });
  assert.deepEqual(draftFromAnswer(ans("<think>plan</think>\nThe ISSO approves accounts.")), { text: "The ISSO approves accounts." });
  assert.deepEqual(draftFromAnswer(ans("```text\nThe ISSO approves accounts.\n```")), { text: "The ISSO approves accounts." });
  assert.deepEqual(draftFromAnswer(ans("Implementation statement: The ISSO approves accounts.")), { text: "The ISSO approves accounts." });
  assert.equal((draftFromAnswer(ans("y".repeat(DRAFT_MAX + 50))) as { text: string }).text.length, DRAFT_MAX);
  for (const bad of [null, {}, ans(""), ans(42), ans("<think>only thinking</think>"), { choices: [] }]) assert.ok("problem" in draftFromAnswer(bad));
  assert.match((draftFromAnswer({ error: { message: "model not found" } }) as { problem: string }).problem, /model not found/);
});

test("each person gets a limited number of drafts in the window", () => {
  let times: number[] = [];
  const t0 = 1_000_000;
  for (let i = 0; i < DRAFT_LIMIT; i++) { const r = rateCheck(times, t0 + i); assert.ok(r.ok); times = r.keep; }
  assert.equal(rateCheck(times, t0 + DRAFT_LIMIT).ok, false);
  assert.ok(rateCheck(times, t0 + DRAFT_WINDOW_MS + 1).ok, "old requests drop out of the window");
});
