import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// A database from before v138: a profiles table without the issuer column, holding two editions. Written before the
// app's database module opens it, so its migration runs on these rows.
const src = fs.readFileSync(path.join(import.meta.dirname, "../../src/lib/db.ts"), "utf8");
const ddl = src.match(/CREATE TABLE IF NOT EXISTS profiles \([\s\S]*?\n\);/)![0].replace(/REFERENCES users\(id\) ON DELETE SET NULL/, "");
fs.mkdirSync(process.env.RMF_DATA_DIR!, { recursive: true });
const old = new DatabaseSync(path.join(process.env.RMF_DATA_DIR!, "rmf.db"));
old.exec(ddl);
assert.equal(old.prepare("PRAGMA table_info(profiles)").all().some((c) => (c as { name: string }).name === "issuer"), false);
old.prepare("INSERT INTO profiles(family, title, edition, kind, content) VALUES (?,?,?,?,?)").run("dhs-4300a", "DHS 4300A", "13.2", "Agency policy", "Openly licensed");
old.prepare("INSERT INTO profiles(family, title, edition, kind, content) VALUES (?,?,?,?,?)").run("team-checklist", "Our checklist", "1", "Other", "Customer-provided");
old.close();

const { all, get } = await import("../../src/lib/db.ts");
const { importProfile, issuerFor, profiles } = await import("../../src/lib/profiles.ts");
const { user } = await import("./fixtures.ts");

const csv = (rows: string[]) => ({ name: "reqs.csv", data: Buffer.from(["ID,Title,Text", ...rows].join("\n")) });
const meta = (family: string, issuer: string) => ({ family, title: `TEST ${family}`, publisher: "", issuer, edition: "1", kind: "Other", content: "Customer-provided", source: "", license_note: "", effective_from: "", effective_to: "" });

test("upgrading adds the issuer column and fills it only for families the app knows", () => {
  const rows = all<{ family: string; issuer: string | null; title: string; edition: string }>("SELECT family, issuer, title, edition FROM profiles ORDER BY id").map((r) => ({ ...r }));
  assert.deepEqual(rows, [{ family: "dhs-4300a", issuer: "DHS", title: "DHS 4300A", edition: "13.2" }, { family: "team-checklist", issuer: null, title: "Our checklist", edition: "1" }]);
  assert.ok(Number(get<{ value: string }>("SELECT value FROM settings WHERE key = 'schema_version'")!.value) >= 138);
});

test("an imported edition records the issuer chosen, else the known family's, else none", () => {
  const admin = user({ admin: true });
  const a = importProfile(admin, meta("army-ar-25-2", ""), csv(["1,One,Text one"]));
  const b = importProfile(admin, meta("unit-sop", "Army"), csv(["1,One,Text one"]));
  const c = importProfile(admin, meta("unit-sop-2", ""), csv(["1,One,Text one"]));
  const d = importProfile(admin, meta("iso-27001", "DoD"), csv(["A.5,Org,Text"]));
  const by = new Map(profiles().map((p) => [p.id, p.issuer]));
  assert.deepEqual([by.get(a.id), by.get(b.id), by.get(c.id), by.get(d.id)], ["Army", "Army", null, "DoD"]);
  assert.throws(() => importProfile(admin, meta("unit-sop-3", "Space Command"), csv(["1,One,Text one"])), /Choose the issuer from the list/);
  assert.equal(get("SELECT 1 AS x FROM profiles WHERE family = 'unit-sop-3'"), undefined, "nothing imported on a bad issuer");
  assert.equal(issuerFor("cms-mars-e", ""), "CMS");
  assert.equal(profiles().filter((p) => p.issuer === "Army").length, 2);
});

test("an administrator records when an edition was last reviewed against its source; never a future date", async () => {
  const { setProfileReviewed } = await import("../../src/lib/profiles.ts");
  const admin = user({ admin: true }), viewer = user();
  const p = importProfile(admin, meta("test-reviewed", ""), csv(["1,One,Text one"]));
  assert.equal(profiles().find((x) => x.id === p.id)!.last_reviewed, null, "none until someone records it");
  setProfileReviewed(admin, p.id, "2026-12-01");
  assert.equal(profiles().find((x) => x.id === p.id)!.last_reviewed, "2026-12-01");
  assert.throws(() => setProfileReviewed(admin, p.id, "2999-01-01"), /future/);
  assert.throws(() => setProfileReviewed(admin, p.id, "soon"), /enter a date/);
  assert.throws(() => setProfileReviewed(viewer, p.id, "2026-12-02"), /administrator/);
  assert.equal(profiles().find((x) => x.id === p.id)!.last_reviewed, "2026-12-01", "unchanged by the refused calls");
  setProfileReviewed(admin, p.id, "");
  assert.equal(profiles().find((x) => x.id === p.id)!.last_reviewed, null);
  assert.ok(get("SELECT 1 AS x FROM audit_log WHERE action = 'Recorded framework profile review' AND entity_id = ?", String(p.id)));
});
