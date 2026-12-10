// Asset search treats % and _ in the search box as text, like the findings and identities searches.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { assets } from "../../src/lib/integ.ts";
import { system, user } from "./fixtures.ts";

test("asset search: _ and % are literal characters, not wildcards", () => {
  const sid = system("Asset search system");
  for (const name of ["web_01", "web101", "disk 100% full", "disk 1000 hosts"]) {
    run("INSERT INTO integ_assets(system_id, kind, name, hostname, ip, first_seen, last_seen) VALUES (?, 'host', ?, ?, '10.1.1.1', datetime('now'), datetime('now'))", sid, name, name);
  }
  const admin = user({ admin: true });
  const names = (q: string) => assets(admin, { system: sid, q }).map((a) => a.name).sort();
  assert.deepEqual(names("web_0"), ["web_01"], "an underscore matched any one character");
  assert.deepEqual(names("100%"), ["disk 100% full"], "a percent sign matched anything");
  assert.deepEqual(names("web"), ["web101", "web_01"]);
});
