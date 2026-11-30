import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("every API connector documents the access it needs and every call it makes", () => {
  const src = fs.readFileSync(new URL("../src/lib/integ-connectors.ts", import.meta.url), "utf8");
  const start = src.indexOf("export const IMPLS"), end = src.indexOf("export const impl =");
  const entries = src.slice(start, end).split(/\n  \{ key: /).slice(1);
  const api = entries.filter((e) => /kind: "api"/.test(e));
  assert.ok(api.length >= 2);
  for (const e of api) assert.match(e, /access: \{ permissions: ".+", *\n? *calls: \[/s, `${e.slice(0, 30)} has no access entry`);
});
