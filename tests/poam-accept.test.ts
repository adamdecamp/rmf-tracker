// POA&M risk acceptance expiry: state on a day, what a new expiry needs, and the AO's digest reminders.
import { test } from "node:test";
import assert from "node:assert/strict";
import { poamAcceptance, acceptanceNeedsAction, acceptanceExpiryProblem, acceptanceReminders, acceptanceLabel } from "../src/lib/poam-accept-core.ts";

const today = "2026-12-06";

test("state of an acceptance on a day", () => {
  assert.equal(poamAcceptance({ status: "Open", acceptance_expires: "2027-01-01" }, today), null, "only risk-accepted items");
  assert.equal(poamAcceptance({ status: "Risk Accepted" }, today), "No expiry");
  assert.equal(poamAcceptance({ status: "Risk Accepted", acceptance_expires: "2027-06-01" }, today), "Accepted");
  assert.equal(poamAcceptance({ status: "Risk Accepted", acceptance_expires: "2027-01-05" }, today), "Expiring", "30 days out");
  assert.equal(poamAcceptance({ status: "Risk Accepted", acceptance_expires: "2027-01-06" }, today), "Accepted", "31 days out");
  assert.equal(poamAcceptance({ status: "Risk Accepted", acceptance_expires: today }, today), "Expiring", "expires today");
  assert.equal(poamAcceptance({ status: "Risk Accepted", acceptance_expires: "2026-12-05" }, today), "Expired");
  assert.deepEqual(["Accepted", "Expiring", "Expired", "No expiry", null].map((s) => acceptanceNeedsAction(s as never)), [false, true, true, true, false]);
  assert.equal(acceptanceLabel("Expired"), "Acceptance expired");
});

test("a new or renewed expiry: required, in the future, at most a year out", () => {
  assert.match(acceptanceExpiryProblem(null, today)!, /Set when the risk acceptance expires/);
  assert.match(acceptanceExpiryProblem(today, today)!, /future/);
  assert.equal(acceptanceExpiryProblem("2027-12-06", today), null, "365 days");
  assert.match(acceptanceExpiryProblem("2027-12-07", today)!, /at most 365 days/);
});

test("reminders for acceptances expired or expiring, to the AO, AODR and ISSM", () => {
  const r = (id: number, o: object) => ({ id, system_id: 3, system: "Demo", weakness: `Weakness ${id}`, severity: "High", status: "Risk Accepted", acceptance_expires: null, ...o });
  const out = acceptanceReminders([r(1, { acceptance_expires: "2026-12-01" }), r(2, { acceptance_expires: "2026-12-20" }), r(3, { acceptance_expires: "2027-06-01" }), r(4, {}), r(5, { status: "Open", acceptance_expires: "2026-12-01" })], today);
  assert.deepEqual(out.map((x) => [x.urgency, x.due, x.path]), [["Overdue", "2026-12-01", "/systems/3/poam/1"], ["Due soon", "2026-12-20", "/systems/3/poam/2"]]);
  assert.deepEqual(out[0].roles, ["AO", "AODR", "ISSM"]);
  assert.match(out[0].title, /expired 2026-12-01 \(5 days ago\)/);
  assert.match(out[1].title, /expires in 14 days/);
});
