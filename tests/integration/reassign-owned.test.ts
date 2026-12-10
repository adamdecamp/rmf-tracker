// Reassigning a disabled account's work (PS-4) moves what is still live, the same items the leavers list counts,
// and leaves retired certificates and facilities with the person who owned them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { reassignOwned } from "../../src/lib/assign.ts";
import { disabledPersonnel } from "../../src/lib/personnel.ts";
import { user, system, role } from "./fixtures.ts";

const owner = (table: string, id: number) => get<{ owner_id: number }>(`SELECT owner_id FROM ${table} WHERE id = ?`, id)!.owner_id;

test("reassignOwned moves live certificates and facilities, not retired ones", () => {
  const admin = user({ admin: true }), from = user(), to = user();
  const sid = system("REASSIGN SYS");
  role(from, sid, "ISSO"); role(to, sid, "ISSO");
  const cert = (status: string) => Number(run("INSERT INTO certificates(system_id, name, status, owner_id) VALUES (?, ?, ?, ?)", sid, `TEST cert ${status}`, status, from.id).lastInsertRowid);
  const fac = (status: string) => Number(run("INSERT INTO facilities(system_id, name, status, owner_id) VALUES (?, ?, ?, ?)", sid, `TEST room ${status}`, status, from.id).lastInsertRowid);
  const certLive = cert("In use"), certOld = cert("Retired");
  const facLive = fac("In use"), facPlanned = fac("Planned"), facOld = fac("Retired");
  run("UPDATE users SET active = 0 WHERE id = ?", from.id);

  const listed = disabledPersonnel().find((u) => u.id === from.id)!;
  assert.equal(listed.owned, 3, "the leavers list counts the live certificate and the two live facilities");

  const r = reassignOwned(admin, from.id, to.id);
  assert.equal(r.moved, 3, "only what the leavers list counted is moved");
  assert.equal(owner("certificates", certLive), to.id);
  assert.equal(owner("facilities", facLive), to.id);
  assert.equal(owner("facilities", facPlanned), to.id);
  assert.equal(owner("certificates", certOld), from.id, "a retired certificate keeps its owner as history");
  assert.equal(owner("facilities", facOld), from.id, "a retired facility keeps its owner as history");
  assert.equal(disabledPersonnel().find((u) => u.id === from.id)?.owned ?? 0, 0);
});
