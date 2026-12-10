// Evidence requests against the database: who may ask, answer, review and cancel, and the order of the steps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { createRequest, respondCheck, respondRequest, reviewRequest, cancelRequest, requestById, evidenceWaitingOn, evidencePicture } from "../../src/lib/evidence.ts";
import { count, role, system, user } from "./fixtures.ts";

const base = { detail: "", assessment_id: null, control_id: null, due_date: null };

function setup(name: string) {
  const sys = system(`TEST ${name}`);
  const sca = user({ name: "sca" }), sca2 = user({ name: "sca" }), isso = user({ name: "isso" }), outsider = user({ name: "outsider" }), ao = user({ name: "ao" });
  role(sca, sys, "SCA"); role(sca2, sys, "SCA"); role(isso, sys, "ISSO"); role(ao, sys, "AO");
  // The outsider has a role somewhere else only.
  role(outsider, system(`TEST ${name} other`), "ISSO");
  return { sys, sca, sca2, isso, outsider, ao };
}

test("only an SCA or the ISSM asks, and only someone with a system role can be asked", () => {
  const { sys, sca, isso, outsider, ao } = setup("ask");
  assert.throws(() => createRequest(isso, sys, { ...base, title: "Logs", assignee_id: isso.id }), /Only an SCA or the ISSM/);
  assert.throws(() => createRequest(sca, sys, { ...base, title: "Logs", assignee_id: outsider.id }), /someone with a role on this system/);
  assert.throws(() => createRequest(sca, sys, { ...base, title: "Logs", assignee_id: ao.id }), /someone with a role on this system/, "the AO doesn't answer data calls");
  assert.throws(() => createRequest(sca, sys, { ...base, title: "  ", assignee_id: isso.id }), /Say what evidence/);
  assert.throws(() => createRequest(sca, sys, { ...base, title: "Logs", assignee_id: isso.id, due_date: "2000-01-01" }), /in the past/);
  run("UPDATE users SET active = 0 WHERE id = ?", isso.id);
  assert.throws(() => createRequest(sca, sys, { ...base, title: "Logs", assignee_id: isso.id }), /someone with a role on this system/, "not a disabled account");
});

test("the respond check refuses people without a system role before any file is stored", () => {
  const { sys, sca, isso, outsider, ao } = setup("respond check");
  const id = createRequest(sca, sys, { ...base, title: "Audit logs", assignee_id: isso.id });
  const r = requestById(sys, id)!;
  assert.throws(() => respondCheck(outsider, sys, r, { response: "", files: 1 }), /You need a system role/, "someone with no role on this system");
  assert.throws(() => respondCheck(ao, sys, r, { response: "", files: 1 }), /You need a system role/);
  assert.throws(() => respondCheck(sca, sys, r, { response: "", files: 1 }), /You need a system role/, "the assessor can't answer their own data call");
  assert.throws(() => respondCheck(isso, sys, r, { response: " ", files: 0 }), /Write a response or attach/);
  assert.doesNotThrow(() => respondCheck(isso, sys, r, { response: "", files: 1 }));
  assert.equal(count("SELECT 1 FROM audit_log WHERE action = 'Submitted evidence' AND entity_id = ?", String(id)), 0);
});

test("a request goes open, submitted, returned, submitted, accepted; reviews stay independent", () => {
  const { sys, sca, sca2, isso, outsider } = setup("lifecycle");
  const id = createRequest(sca, sys, { ...base, title: "Audit logs", assignee_id: isso.id, due_date: "2099-01-01" });
  assert.deepEqual(evidenceWaitingOn(isso).toAnswer.map((r) => r.id), [id]);
  assert.throws(() => reviewRequest(sca, sys, id, true, ""), /Only a submitted response/);

  assert.throws(() => respondRequest(outsider, sys, id, "here", 0), /You need a system role/);
  respondRequest(isso, sys, id, "  Exported logs attached  ", 0);
  let r = requestById(sys, id)!;
  assert.deepEqual([r.status, r.response, r.responded_by], ["Submitted", "Exported logs attached", isso.id]);
  assert.throws(() => respondRequest(isso, sys, id, "again", 0), /not waiting for a response/);
  assert.deepEqual(evidenceWaitingOn(sca).toReview.map((x) => x.id), [id]);
  assert.deepEqual(evidenceWaitingOn(isso).toReview, [], "the team doesn't review");

  assert.throws(() => reviewRequest(isso, sys, id, true, ""), /Only an SCA/);
  assert.throws(() => reviewRequest(sca, sys, id, false, " "), /Say what is missing/);
  reviewRequest(sca, sys, id, false, "Need 90 days, not 30");
  r = requestById(sys, id)!;
  assert.deepEqual([r.status, r.review_note, r.reviewed_by], ["Returned", "Need 90 days, not 30", sca.id]);

  respondRequest(isso, sys, id, "90 days now", 0);
  reviewRequest(sca2, sys, id, true, "");
  assert.equal(requestById(sys, id)!.status, "Accepted");
  assert.throws(() => cancelRequest(sca, sys, id), /already closed/);
  assert.deepEqual(evidencePicture(sys), { open: 0, overdue: 0, submitted: 0, accepted: 1 });
  assert.equal(count("SELECT 1 FROM audit_log WHERE entity = 'evidence_request' AND entity_id = ?", String(id)), 5, "requested, submitted, returned, submitted, accepted");
});

test("an SCA who answered can't review their own response, and requests on another system aren't found", () => {
  const { sys, sca, sca2, isso } = setup("independence");
  role(sca, sys, "ISSO"); // also on the team
  const id = createRequest(sca2, sys, { ...base, title: "Config baseline", assignee_id: sca.id });
  respondRequest(sca, sys, id, "baseline", 0);
  assert.throws(() => reviewRequest(sca, sys, id, true, ""), /another assessor must review/);
  assert.deepEqual(evidenceWaitingOn(sca).toReview.filter((r) => r.id === id), [], "not listed for them to review");

  const other = system("TEST independence elsewhere"); role(sca2, other, "SCA"); role(isso, other, "ISSO");
  assert.throws(() => reviewRequest(sca2, other, id, true, ""), /not found/);
  assert.throws(() => cancelRequest(sca2, other, id), /not found/);
  assert.throws(() => cancelRequest(isso, sys, id), /Only an SCA or the ISSM/);
  cancelRequest(sca2, sys, id);
  assert.equal(requestById(sys, id)!.status, "Cancelled");
});

test("an overdue request counts as overdue until it is answered", () => {
  const { sys, sca, isso } = setup("overdue");
  const id = createRequest(sca, sys, { ...base, title: "Scan", assignee_id: isso.id });
  run("UPDATE evidence_requests SET due_date = '2001-01-01' WHERE id = ?", id);
  assert.deepEqual(evidencePicture(sys), { open: 1, overdue: 1, submitted: 0, accepted: 0 });
  respondRequest(isso, sys, id, "done", 0);
  assert.deepEqual(evidencePicture(sys), { open: 0, overdue: 0, submitted: 1, accepted: 0 });
});
