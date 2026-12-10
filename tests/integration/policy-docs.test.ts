// Organization policy documents: an approved document's record stays (retire it, don't delete it), and a new file
// reports the one it replaced so it isn't left on disk.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { user, count } from "./fixtures.ts";

// The test database has no catalog loaded; the documents only need their family to exist.
run("INSERT OR IGNORE INTO control_families(id, title, sort) VALUES ('ac', 'Access Control', 1)");

const doc = (o: Partial<Record<string, unknown>> = {}) => ({ family: "ac", kind: "Policy", title: "Access control policy", status: "Draft", owner: "CISO", version: "1.0", approved_by: "",
  approved_date: null, last_review: null, review_months: 12, location: "", notes: "", ...o }) as Parameters<typeof import("../../src/lib/policies.ts").saveDoc>[2];
const file = (n: number) => ({ filename: `policy-${n}.pdf`, stored_name: `policy-test-${n}.pdf`, sha256: "0".repeat(64), size: 10 });

test("a draft never approved can be deleted; one set back to Draft after approval cannot", async () => {
  const { saveDoc, deleteDoc, recordReview } = await import("../../src/lib/policies.ts");
  const admin = user({ admin: true }), isso = user();
  assert.throws(() => saveDoc(isso, null, doc(), null), /Only an administrator/);

  const draft = saveDoc(admin, null, doc(), null).id;
  deleteDoc(admin, draft);
  assert.equal(count("SELECT 1 FROM policy_docs WHERE id = ?", draft), 0);

  const approved = saveDoc(admin, null, doc({ status: "Approved", approved_date: "2026-01-15", approved_by: "AO" }), null).id;
  assert.throws(() => deleteDoc(admin, approved), /Only drafts/);
  assert.throws(() => saveDoc(admin, approved, doc({ status: "Draft", approved_date: null }), null), /can't go back to Draft/);
  saveDoc(admin, approved, doc({ status: "Retired", approved_date: "2026-01-15" }), null);
  assert.throws(() => saveDoc(admin, approved, doc({ status: "Draft" }), null), /can't go back to Draft/, "nor from Retired");

  // Drafts that already carry approval history (from before this rule) still can't be deleted.
  const legacy = saveDoc(admin, null, doc({ approved_date: "2026-01-15" }), null).id;
  assert.throws(() => deleteDoc(admin, legacy), /approved before/);
  const reviewed = saveDoc(admin, null, doc({ status: "Approved", approved_date: "2026-01-15" }), null).id;
  recordReview(admin, reviewed, { reviewed_on: "2026-06-01", outcome: "No changes", version: "", note: "" });
  run("UPDATE policy_docs SET status = 'Draft', approved_date = NULL WHERE id = ?", reviewed);
  assert.throws(() => deleteDoc(admin, reviewed), /approved before/, "a recorded review is history too");
  assert.equal(count("SELECT 1 FROM policy_docs WHERE id IN (?, ?, ?)", approved, legacy, reviewed), 3);
});

test("a new file reports the one it replaced", async () => {
  const { saveDoc } = await import("../../src/lib/policies.ts");
  const admin = user({ admin: true });
  const first = saveDoc(admin, null, doc(), file(1));
  assert.equal(first.replaced, null);
  assert.equal(saveDoc(admin, first.id, doc({ title: "Renamed" }), null).replaced, null, "no new file, nothing replaced");
  assert.equal(saveDoc(admin, first.id, doc(), file(2)).replaced, "policy-test-1.pdf");
});
