import { test } from "node:test";
import assert from "node:assert/strict";
import { withParam, localPath } from "../src/lib/local-url-core.ts";

test("redirect targets stay on this site", () => {
  assert.equal(withParam("/systems/3/poam?err=old#x", "ok", "Saved."), "/systems/3/poam?ok=Saved.#x");
  // Dot segments that normalize to a protocol-relative URL, and absolute URLs, keep only a local path.
  for (const bad of ["/.//evil.example/a", "/x/..//evil.example", "//evil.example", "https://evil.example/a", "/\\evil.example"]) {
    const out = withParam(bad, "ok", "Saved.");
    assert.ok(out.startsWith("/") && !out.startsWith("//") && !out.startsWith("/\\"), `${bad} → ${out}`);
    assert.ok(!localPath(bad).startsWith("//"), bad);
  }
  assert.equal(localPath("/systems/3/emass?file=2"), "/systems/3/emass?file=2");
});
