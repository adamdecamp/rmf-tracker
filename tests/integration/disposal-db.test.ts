// The decommission checklist (M-7) read from the records: interconnections, inheritors, sanitization, POA&M items and
// integration connectors still enabled.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { disposalPicture } from "../../src/lib/disposal.ts";
import { system, connector } from "./fixtures.ts";

test("disposalPicture reads what still needs doing", () => {
  const sid = system("TEST disposal");
  const ids = () => Object.fromEntries(disposalPicture(sid).map((x) => [x.id, x.done]));
  assert.deepEqual(ids(), { connections: true, inheritors: true, media: false, poam: true, directives: true });

  const c = connector({ impl: "tenable_sc", product: "tenable_sc", name: "TEST disposal ACAS", system_id: sid });
  connector({ impl: "tenable_sc", product: "tenable_sc", name: "TEST disposal other system", system_id: system("TEST disposal other") });
  run("INSERT INTO poam_items(system_id, weakness, source, severity, status) VALUES (?, 'TEST open', 'TEST', 'Low', 'Open')", sid);
  const item = disposalPicture(sid).find((x) => x.id === "connectors")!;
  assert.equal(item.done, false);
  assert.match(item.detail, /^Still enabled: TEST disposal ACAS\./);
  assert.equal(ids().poam, false);

  run("UPDATE integ_connectors SET enabled = 0 WHERE id = ?", c);
  assert.equal(disposalPicture(sid).some((x) => x.id === "connectors"), false, "a disabled connector is done with");
});
