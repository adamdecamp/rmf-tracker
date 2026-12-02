// Account requests: sent without a session, looked up only with the reference and username, decided by an administrator;
// approval creates a working account with the requester's password and rules of behavior acknowledgment.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, setSetting } from "../../src/lib/db.ts";
import { user } from "./fixtures.ts";

const PW = "correct horse battery staple 42"; // a test value only
const req = (o: Record<string, unknown> = {}) => ({ username: "new.person", displayName: "New Person", email: "new.person@example.gov", organization: "Program Office",
  supervisor: "Pat Doe", systemId: null, role: "VIEW", justification: "I review the authorization packages for the office.", robAck: true, ...o });

test("account requests: sent, checked, approved into a working account; denied with a reason; off when turned off", async () => {
  const { createAccountRequest, accountRequestStatus, pendingAccountRequests, decideAccountRequest, setAccountRequests } = await import("../../src/lib/account-requests.ts");
  const { rob } = await import("../../src/lib/access.ts");
  const { login } = await import("../../src/lib/auth.ts");
  const v = rob().version, admin = user({ admin: true }), plain = user();
  const ref = createAccountRequest(req(), PW, PW, v);
  assert.throws(() => createAccountRequest(req(), PW, PW, v), /isn't available/, "the same username can't be requested twice");
  assert.throws(() => createAccountRequest(req({ username: "other.person" }), PW, "different password 123", v), /don't match/);
  assert.throws(() => createAccountRequest(req({ username: "other.person" }), PW, PW, "old"), /rules of behavior changed/);
  assert.equal(accountRequestStatus(ref, "new.person")!.status, "Pending");
  assert.equal(accountRequestStatus(ref, "someone.else"), null, "the reference alone isn't enough");
  const r = pendingAccountRequests().find((x) => x.ref === ref)!;
  assert.equal(login("new.person", PW).user, undefined, "no account until approved");
  assert.throws(() => decideAccountRequest(plain, r.id, true, ""), /administrator/);
  const uid = decideAccountRequest(admin, r.id, true, "Confirmed with supervisor.")!;
  assert.equal(login("new.person", PW).user?.id, uid);
  const u = get<{ is_admin: number; rob_version: string | null; email: string }>("SELECT is_admin, rob_version, email FROM users WHERE id = ?", uid)!;
  assert.deepEqual([u.is_admin, u.rob_version, u.email], [0, v, "new.person@example.gov"]);
  assert.equal(get<{ password_hash: string }>("SELECT password_hash FROM account_requests WHERE id = ?", r.id)!.password_hash, "", "the stored hash is cleared");
  assert.throws(() => decideAccountRequest(admin, r.id, false, "x"), /already been decided/);
  assert.throws(() => createAccountRequest(req(), PW, PW, v), /isn't available/, "taken now that the account exists");
  // Denied, with the reason shown to the requester.
  const ref2 = createAccountRequest(req({ username: "maybe.person" }), PW, PW, v);
  const r2 = pendingAccountRequests().find((x) => x.ref === ref2)!;
  assert.throws(() => decideAccountRequest(admin, r2.id, false, " "), /reason/);
  decideAccountRequest(admin, r2.id, false, "Not in the program office roster.");
  assert.deepEqual([accountRequestStatus(ref2, "maybe.person")!.status, accountRequestStatus(ref2, "maybe.person")!.note], ["Denied", "Not in the program office roster."]);
  assert.equal(login("maybe.person", PW).user, undefined);
  // Turned off.
  setAccountRequests(admin, false);
  assert.throws(() => createAccountRequest(req({ username: "late.person" }), PW, PW, v), /turned off/);
  setSetting("account_requests", "");
  assert.ok(get("SELECT 1 x FROM audit_log WHERE action = 'Account requested'"));
});
