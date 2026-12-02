// Account requests from the sign-in page: the checks on a request and the reference code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { requestProblem, referenceCode, MAX_PENDING, type AccountRequestInput } from "../src/lib/account-request-core.ts";

const x: AccountRequestInput = { username: "kim.lee", displayName: "Kim Lee", email: "kim.lee@example.gov", organization: "Program Office", supervisor: "Pat Doe, pat@example.gov",
  systemId: null, role: "", justification: "I'm the new ISSO for the mission application.", robAck: true };
const ok = { passwordProblem: null, passwordsMatch: true, usernameTaken: false, pending: 0, roles: ["ISSO", "VIEW"] };

test("a request needs identity, a supervisor, a reason, a good password and the rules of behavior", () => {
  assert.equal(requestProblem(x, ok), null);
  assert.match(requestProblem({ ...x, username: "k" }, ok)!, /3 to 64/);
  assert.match(requestProblem(x, { ...ok, usernameTaken: true })!, /isn't available/);
  assert.match(requestProblem({ ...x, email: "kim" }, ok)!, /work email/);
  assert.match(requestProblem({ ...x, supervisor: " " }, ok)!, /supervisor/);
  assert.match(requestProblem({ ...x, justification: "need it" }, ok)!, /at least 20/);
  assert.match(requestProblem({ ...x, role: "ROOT" }, ok)!, /role from the list/);
  assert.match(requestProblem(x, { ...ok, passwordProblem: "Password must be at least 15 characters." })!, /15 characters/);
  assert.match(requestProblem(x, { ...ok, passwordsMatch: false })!, /don't match/);
  assert.match(requestProblem({ ...x, robAck: false }, ok)!, /rules of behavior/);
  assert.match(requestProblem(x, { ...ok, pending: MAX_PENDING })!, /Too many/);
});

test("reference codes: ten unambiguous characters in two groups", () => {
  const r = referenceCode(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
  assert.match(r, /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
  assert.doesNotMatch(referenceCode(new Uint8Array(10).map((_, i) => i * 25)), /[IO01L]/);
});
