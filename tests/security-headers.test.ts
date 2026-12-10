import { test } from "node:test";
import assert from "node:assert/strict";
import config from "../next.config.ts";

test("every response carries the browser protections", async () => {
  const rules = await config.headers!();
  assert.equal(rules.length, 1);
  assert.equal(rules[0].source, "/:path*");
  const h = Object.fromEntries(rules[0].headers.map((x) => [x.key.toLowerCase(), x.value]));
  assert.equal(h["x-frame-options"], "DENY", "no framing by other sites (clickjacking)");
  assert.match(h["content-security-policy"], /frame-ancestors 'none'/);
  assert.equal(h["x-content-type-options"], "nosniff");
  assert.equal(h["referrer-policy"], "same-origin");
  assert.match(h["permissions-policy"], /camera=\(\)/);
});
