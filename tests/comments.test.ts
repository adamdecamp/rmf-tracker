import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMentions, segments, bodyProblem, mentionProblem, canResolve, canDelete, isEntity } from "../src/lib/comment-core.ts";

test("mentions", () => {
  assert.deepEqual(parseMentions("@isso.test please look. cc @SCA.test and @isso.test again."), ["isso.test", "sca.test"]);
  assert.deepEqual(parseMentions("mail ao@example.mil, not a mention"), []);
  assert.deepEqual(parseMentions("(@issm.test), @ao.test."), ["issm.test", "ao.test"]);
  assert.deepEqual(parseMentions("an @ alone or @-dash"), []);
});

test("segments", () => {
  const known = new Set(["isso.test"]);
  assert.deepEqual(segments("Hi @ISSO.test, see @nobody.", known), [{ t: "Hi " }, { t: "@ISSO.test", m: "isso.test" }, { t: ", see @nobody." }]);
  assert.deepEqual(segments("@isso.test", known), [{ t: "@isso.test", m: "isso.test" }]);
  assert.equal(segments("plain", known).map((s) => s.t).join(""), "plain");
});

test("validation", () => {
  assert.match(bodyProblem("  ")!, /Write/);
  assert.match(bodyProblem("x".repeat(8001))!, /limited/);
  assert.equal(bodyProblem("ok"), null);
  const who = new Map([["isso.test", true], ["outsider", false]]);
  assert.match(mentionProblem(["ghost"], who)!, /No active user named @ghost/);
  assert.match(mentionProblem(["outsider"], who)!, /can't see this system/);
  assert.equal(mentionProblem(["isso.test"], who), null);
  assert.ok(isEntity("poam") && !isEntity("system"));
});

test("permissions", () => {
  assert.ok(canResolve({ userId: 1, authorId: 1, worksRecord: false }));
  assert.ok(canResolve({ userId: 2, authorId: 1, worksRecord: true }));
  assert.ok(!canResolve({ userId: 2, authorId: 1, worksRecord: false }));
  assert.ok(canDelete({ userId: 1, authorId: 1, isAdmin: false }));
  assert.ok(canDelete({ userId: 2, authorId: 1, isAdmin: true }));
  assert.ok(!canDelete({ userId: 2, authorId: 1, isAdmin: false }));
});
