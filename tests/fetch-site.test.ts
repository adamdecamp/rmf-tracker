import { test } from "node:test";
import assert from "node:assert/strict";
import { fromOtherSite } from "../src/lib/fetch-site-core.ts";

test("only a request the browser marks as from another site counts as one", () => {
  const h = (v?: string) => new Headers(v === undefined ? {} : { "Sec-Fetch-Site": v });
  assert.equal(fromOtherSite(h("cross-site")), true);
  assert.equal(fromOtherSite(h("same-site")), true, "a sibling subdomain is another site too");
  assert.equal(fromOtherSite(h("Cross-Site")), true);
  assert.equal(fromOtherSite(h("same-origin")), false);
  assert.equal(fromOtherSite(h("none")), false, "typed in the address bar or a bookmark");
  assert.equal(fromOtherSite(h()), false, "older browsers and scripts send no header");
});
