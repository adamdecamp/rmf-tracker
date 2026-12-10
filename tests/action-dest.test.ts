import { test } from "node:test";
import assert from "node:assert/strict";
import { isLocalPath, sameSite } from "../src/lib/action-dest-core.ts";

test("a returned path is followed; a message that starts with a slash is shown", () => {
  assert.equal(isLocalPath("/systems/4/poam/12"), true);
  assert.equal(isLocalPath("/systems/4/reviews?ok=Annual+review+saved."), true);
  assert.equal(isLocalPath("/data added."), false, "a component named /data");
  assert.equal(isLocalPath("/var/log server deleted. To keep the record, set it to Disconnected instead."), false);
  assert.equal(isLocalPath("Saved."), false);
});

test("a followed path stays on this site", () => {
  assert.equal(sameSite("/systems/4/poam/12?ok=Saved.#top"), "/systems/4/poam/12?ok=Saved.#top");
  assert.equal(sameSite("//evil.example/x"), "/x");
  assert.equal(sameSite("/\\evil.example/x"), "/x");
});
