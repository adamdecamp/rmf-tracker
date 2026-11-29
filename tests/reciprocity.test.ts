import { test } from "node:test";
import assert from "node:assert/strict";
import { reciprocityState, acceptanceEnds, reciprocityReminders, type Reciprocity } from "../src/lib/reciprocity-core.ts";

const r = (o: Partial<Reciprocity>): Reciprocity => ({ id: 1, organization: "NAVWAR", poc: "", status: "Accepted", requested_on: "2026-01-05", decided_on: "2026-02-01", expires_on: null, basis: "", conditions: "", notes: "", ...o });
const today = "2026-11-28";

test("an acceptance ends with its own end date or the authorization's, whichever is first", () => {
  assert.equal(acceptanceEnds(r({ expires_on: "2027-06-30" }), "2028-01-31"), "2027-06-30");
  assert.equal(acceptanceEnds(r({ expires_on: "2029-01-01" }), "2028-01-31"), "2028-01-31");
  assert.equal(acceptanceEnds(r({}), null), null);
  assert.equal(reciprocityState(r({}), "2028-01-31", today), "Accepted");
  assert.equal(reciprocityState(r({ expires_on: "2027-01-10" }), "2028-01-31", today), "Renewal due");
  assert.equal(reciprocityState(r({}), "2026-11-01", today), "Lapsed", "the authorization ended");
  assert.equal(reciprocityState(r({ status: "Declined" }), null, today), "Declined");
});

test("lapsed, renewal-due and long-waiting requests reach the digest", () => {
  const s = { id: 2, name: "ECS", ato_expiration: "2027-01-15" };
  const out = reciprocityReminders(s, [r({}), r({ id: 2, organization: "DISA", expires_on: "2026-10-01" }), r({ id: 3, organization: "USCG", status: "Requested", requested_on: "2026-09-01", decided_on: null }), r({ id: 4, organization: "SOCOM", status: "Requested", requested_on: "2026-11-20", decided_on: null })], today);
  assert.deepEqual(out.map((x) => `${x.urgency} | ${x.title}`), [
    "Due soon | NAVWAR's acceptance of the authorization ends 2027-01-15; send the renewed package.",
    "Overdue | DISA's acceptance of the authorization lapsed 2026-10-01; renew it with the current package.",
    "Waiting | USCG has not decided on reciprocity requested 2026-09-01.",
  ]);
  assert.ok(out.every((x) => x.kind === "Authorization" && x.path === "/systems/2/authorize#reciprocity"));
});
