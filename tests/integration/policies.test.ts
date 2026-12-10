// The organization policy library against the database: who manages it, the checks on saving and reviewing, and
// that a document that was ever approved or reviewed stays on record.
import { test } from "node:test";
import assert from "node:assert/strict";
import { saveDoc, recordReview, deleteDoc, policyDoc, policyReviews, type DocInput } from "../../src/lib/policies.ts";
import { ensureCatalog } from "../../src/lib/catalog.ts";
import { user } from "./fixtures.ts";

ensureCatalog();

const doc = (o: Partial<DocInput> = {}): DocInput => ({ family: "ac", kind: "Policy", title: "TEST Access control policy", status: "Draft", owner: "CISO", version: "1.0", approved_by: "", approved_date: null, last_review: null, review_months: 12, location: "", notes: "", ...o });

test("only an administrator manages policies; saving checks the family, title, status and dates", () => {
  const admin = user({ admin: true }), isso = user({ name: "isso" });
  assert.throws(() => saveDoc(isso, null, doc(), null), /Only an administrator/);
  assert.throws(() => saveDoc(admin, null, doc({ family: "zz" }), null), /control family/);
  assert.throws(() => saveDoc(admin, null, doc({ title: " " }), null), /title/);
  assert.throws(() => saveDoc(admin, null, doc({ status: "Approved" }), null), /approval date/);
  assert.throws(() => saveDoc(admin, null, doc({ status: "Approved", approved_date: "2999-01-01" }), null), /in the future/);
  assert.throws(() => saveDoc(admin, null, doc({ review_months: 0 }), null), /1 to 60 months/);
  assert.throws(() => saveDoc(admin, 999_999, doc(), null), /Document not found/);
  const id = saveDoc(admin, null, doc(), { filename: "ac.pdf", stored_name: "policy-test.pdf", sha256: "00", size: 1 });
  assert.equal(policyDoc(id)!.stored_name, "policy-test.pdf");
});

test("reviews: only approved documents, not before approval or in the future, and a new version for updates", () => {
  const admin = user({ admin: true });
  const draft = saveDoc(admin, null, doc(), null);
  assert.throws(() => recordReview(admin, draft, { reviewed_on: "2026-01-10", outcome: "No changes", version: "", note: "" }), /approve it first/);
  const id = saveDoc(admin, null, doc({ status: "Approved", approved_date: "2026-01-01" }), null);
  assert.throws(() => recordReview(admin, id, { reviewed_on: "2025-12-01", outcome: "No changes", version: "", note: "" }), /before the approval date/);
  assert.throws(() => recordReview(admin, id, { reviewed_on: "2999-01-01", outcome: "No changes", version: "", note: "" }), /in the future/);
  assert.throws(() => recordReview(admin, id, { reviewed_on: "2026-02-01", outcome: "Maybe", version: "", note: "" }), /review outcome/);
  assert.throws(() => recordReview(admin, id, { reviewed_on: "2026-02-01", outcome: "Updated", version: " ", note: "" }), /new version number/);
  recordReview(admin, id, { reviewed_on: "2026-02-01", outcome: "Updated", version: "1.1", note: "Annual" });
  const d = policyDoc(id)!;
  assert.deepEqual([d.last_review, d.version], ["2026-02-01", "1.1"]);
  recordReview(admin, id, { reviewed_on: "2026-01-15", outcome: "No changes", version: "", note: "" });
  assert.equal(policyDoc(id)!.last_review, "2026-02-01", "an older review doesn't move the last review back");
  assert.equal(policyReviews(id).length, 2);
});

test("drafts can be deleted; a document that was approved or reviewed stays on record even if set back to Draft", () => {
  const admin = user({ admin: true });
  const draft = saveDoc(admin, null, doc(), { filename: "x.pdf", stored_name: "policy-x.pdf", sha256: "00", size: 1 });
  assert.equal(deleteDoc(admin, draft), "policy-x.pdf", "the stored file is returned for removal");
  assert.equal(policyDoc(draft), null);

  const approved = saveDoc(admin, null, doc({ status: "Approved", approved_date: "2026-01-01" }), null);
  assert.throws(() => deleteDoc(admin, approved), /Only drafts can be deleted/);
  saveDoc(admin, approved, doc({ status: "Draft", approved_date: "2026-01-01" }), null);
  assert.throws(() => deleteDoc(admin, approved), /stays on record; retire it instead/);

  // Reviewed, then set back to Draft with the approval date cleared: the review history still keeps it.
  const reviewed = saveDoc(admin, null, doc({ status: "Approved", approved_date: "2026-01-01" }), null);
  recordReview(admin, reviewed, { reviewed_on: "2026-02-01", outcome: "No changes", version: "", note: "" });
  saveDoc(admin, reviewed, doc({ status: "Draft", approved_date: null }), null);
  assert.throws(() => deleteDoc(admin, reviewed), /stays on record/);
  assert.equal(policyReviews(reviewed).length, 1);
});
