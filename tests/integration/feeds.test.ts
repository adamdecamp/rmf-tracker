// TAXII pulls through a simulated server (the fetcher is injected, as the real one goes through the outbound guard),
// and the syslog receiver's spool imported from where the last sync stopped.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { get, run, DATA_DIR } from "../../src/lib/db.ts";
import { saveFeed, pullFeed, checkFeed } from "../../src/lib/ti.ts";
import { connector as loadConnector } from "../../src/lib/integ.ts";
import { syncSpool } from "../../src/lib/integ-connectors.ts";
import { user, system, connector, count } from "./fixtures.ts";

const COLL = "91a7b528-80eb-42ed-a74d-c6fbd5a26116";
const T = (n: number) => `2026-11-30T00:00:0${n}.000Z`;
const objs = [1, 2, 3].map((n) => ({ added: T(n), o: { type: "vulnerability", spec_version: "2.1", id: `vulnerability--aaaaaaaa-0000-4000-8000-00000000010${n}`, created: T(n), modified: T(n), name: `TEST CVE-2026-000${n}`, external_references: [{ source_name: "cve", external_id: `CVE-2026-000${n}` }] } }));

function fakeTaxii(seen: string[]) {
  return async (url: string, init: RequestInit) => {
    seen.push(url);
    const h = new Headers(init.headers);
    if (h.get("authorization") !== "Bearer TEST-TOKEN") return new Response("{}", { status: 401 });
    const u = new URL(url), json = (b: unknown, extra: Record<string, string> = {}) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/taxii+json;version=2.1", ...extra } });
    if (u.pathname.endsWith("/collections/")) return json({ collections: [{ id: COLL, title: "TEST", can_read: true }] });
    const after = u.searchParams.get("added_after"), start = Number(u.searchParams.get("next") ?? 0);
    const list = objs.filter((x) => !after || x.added > after), page = list.slice(start, start + 2), more = start + 2 < list.length;
    return json({ more, ...(more ? { next: String(start + 2) } : {}), objects: page.map((x) => x.o) }, page.length ? { "X-TAXII-Date-Added-Last": page[page.length - 1].added } : {});
  };
}

test("TAXII: pages through a collection, keeps its place, asks only for newer objects next time, and refuses bad credentials", async () => {
  const admin = user({ admin: true });
  process.env.RMF_INTEG_TEST_TAXII = "TEST-TOKEN";
  const id = saveFeed(admin, { name: "TEST feed", api_root: "https://taxii.example.test/api1", collection_id: COLL, auth: "bearer", username: "", secret_env: "RMF_INTEG_TEST_TAXII", schedule_hours: "" });
  const seen: string[] = [];
  assert.match(await checkFeed(admin, id, fakeTaxii(seen)), /collection "TEST" can be read/);
  assert.match(await pullFeed(admin, id, fakeTaxii(seen)), /Pulled: 3 object\(s\) added, .* over 2 page\(s\)/);
  assert.equal(get<{ added_after: string }>("SELECT added_after FROM ti_feeds WHERE id = ?", id)!.added_after, T(3));
  seen.length = 0;
  assert.match(await pullFeed(admin, id, fakeTaxii(seen)), /Pulled: 0 object\(s\) added/);
  assert.match(seen[0], /added_after=2026-11-30T00%3A00%3A03\.000Z/);
  assert.equal(count("SELECT * FROM ti_objects WHERE source_file = 'TAXII: TEST feed'"), 3);
  process.env.RMF_INTEG_TEST_TAXII = "WRONG";
  await assert.rejects(pullFeed(admin, id, fakeTaxii(seen)), /HTTP 401/);
  assert.match(get<{ last_error: string }>("SELECT last_error FROM ti_feeds WHERE id = ?", id)!.last_error, /401/);
  const viewer = user();
  assert.throws(() => saveFeed(viewer, { name: "x", api_root: "https://x.test/a/", collection_id: COLL, auth: "none", username: "", secret_env: "", schedule_hours: "" }), /Only an administrator/);
  delete process.env.RMF_INTEG_TEST_TAXII;
});

test("syslog spool: imported from where the last sync stopped; a repeat finds nothing new", () => {
  const admin = user({ admin: true });
  const dir = path.join(DATA_DIR, "syslog"), file = path.join(dir, `${new Date().toISOString().slice(0, 10)}.log`);
  fs.mkdirSync(dir, { recursive: true });
  const line = (sig: string) => `<134>Nov 30 10:00:00 fw01 CEF:0|Example Vendor|Example Firewall|9.1|${sig}|TEST spool ${sig}|7|src=198.51.100.7 dst=10.30.0.1 dpt=443`;
  fs.writeFileSync(file, `${line("S1")}\n${line("S2")}\n`);
  const c = connector({ impl: "syslog_spool", product: "palo_alto", system_id: system("TEST spool") });
  assert.match(syncSpool(admin, loadConnector(c)!), /2 new and 0 updated observation\(s\)/);
  assert.equal(syncSpool(admin, loadConnector(c)!), "Nothing new in the spool.");
  fs.appendFileSync(file, `${line("S3")}\npartial line without an end`);
  assert.match(syncSpool(admin, loadConnector(c)!), /1 new and 0 updated observation\(s\)/, "only the new whole line");
  const cur = JSON.parse(get<{ cursor: string }>("SELECT cursor FROM integ_connectors WHERE id = ?", c)!.cursor);
  assert.equal(cur.offset, fs.statSync(file).size - "partial line without an end".length, "the cursor stops before the unfinished line");
  run("UPDATE integ_connectors SET cursor = NULL WHERE id = ?", c);
});
