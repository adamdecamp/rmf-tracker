// Headquarters sees which accounts below pull its targets and directives, from the audit log.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { audit } from "../../src/lib/auth.ts";
import { user } from "./fixtures.ts";

test("pullsFromHere lists each pulling account with its latest reads", async () => {
  const { pullsFromHere } = await import("../../src/lib/posture-report.ts");
  const a = user({ admin: true }), b = user();
  audit(a, "API: read posture targets", { details: { via: "token" } });
  audit(a, "API: read passed-on directives", { details: { via: "token" } });
  audit(a, "API: read posture targets", { details: { via: "token" } });
  audit(b, "API: read posture targets", { details: { via: "token" } });
  run("UPDATE audit_log SET at = datetime('now', '-3 days') WHERE user_id = ? AND action LIKE 'API: read%'", b.id);
  const ps = pullsFromHere();
  const pa = ps.find((p) => p.user_id === a.id)!, pb = ps.find((p) => p.user_id === b.id)!;
  assert.equal(pa.reads, 3);
  assert.ok(pa.targets && pa.directives);
  assert.equal(pa.late, false);
  assert.equal(pb.directives, null);
  assert.equal(pb.late, true, "nothing for three days");
  assert.equal(ps[0].user_id, a.id, "latest first");
});
