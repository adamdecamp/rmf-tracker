// Privacy across systems: the systems the user can see, each with the open obligations its privacy page shows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

test("privacy across systems: visibility, disposed systems, and the same state and open obligations as each system's page", async () => {
  const { privacyAcross, privacyPicture } = await import("../../src/lib/privacy.ts");
  const none = system("TEST prv none"), nopii = system("TEST prv nopii"), draft = system("TEST prv draft"), approved = system("TEST prv approved"), r4 = system("TEST prv rev4"), hidden = system("TEST prv hidden"), gone = system("TEST prv gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  run("UPDATE systems SET include_privacy = 1 WHERE id = ?", approved);
  run("UPDATE systems SET control_rev = 'rev4' WHERE id = ?", r4);
  const rec = (sid: number, cols: Record<string, string | null>) => run(`INSERT INTO privacy_assessments(system_id, ${Object.keys(cols).join(", ")}) VALUES (?${Object.keys(cols).map(() => ", ?").join("")})`, sid, ...Object.values(cols));
  const full = { collects_pii: "Yes", subjects: JSON.stringify(["Military members"]), categories: JSON.stringify(["Name"]), record_count: "Fewer than 1,000", authority: "10 U.S.C. 113", purpose: "TEST", pii_impact: "Low", retention: "GRS 2.6", retrieved_by_id: "Yes", sources: JSON.stringify(["Directly from the individual"]) };
  rec(nopii, { collects_pii: "No" });
  rec(draft, { ...full, sharing: JSON.stringify(["Contractors"]) });
  rec(approved, { ...full, status: "Approved", approved_at: "2026-01-01", next_review: "2029-01-01", sorn_id: "DoD 0005", pas: "Yes" });
  rec(r4, { ...full, status: "Approved", next_review: "2020-01-01" });
  rec(gone, { collects_pii: "Yes" });

  const viewer = user({ name: "prv-view" }), admin = user({ name: "prv-admin", admin: true });
  for (const s of [none, nopii, draft, approved, r4]) role(viewer, s, "ISSO");
  const mine = privacyAcross(viewer).filter((x) => x.s.name.startsWith("TEST prv"));
  assert.deepEqual(mine.map((x) => x.s.name), ["TEST prv rev4", "TEST prv draft", "TEST prv none", "TEST prv approved", "TEST prv nopii"], "overdue, not approved, no PTA, current, no PII; hidden and disposed left out");
  for (const { s, sum } of mine) {
    const pic = privacyPicture(s.id);
    assert.equal(sum.open, pic.summary.open, `${s.name}: open obligations`);
    assert.deepEqual(sum.openLabels, pic.obs.filter((o) => o.state === "Open").map((o) => o.label), `${s.name}: open labels`);
    assert.equal(sum.started, pic.summary.started);
    if (pic.det.required) assert.equal(sum.state, pic.summary.review, `${s.name}: review state`);
  }
  const by = (id: number) => mine.find((x) => x.s.id === id)!.sum;
  assert.deepEqual([by(approved).open, by(approved).sor, by(approved).sorn], [0, true, "DoD 0005"]);
  assert.ok(by(draft).openLabels.includes("Privacy Act clauses in contracts") && by(draft).openLabels.includes("System of records notice (SORN)"));
  assert.ok(!by(r4).openLabels.includes("Privacy controls selected"), "Rev. 4 asks no privacy baseline");

  const every = privacyAcross(admin).map((x) => x.s.id);
  assert.ok(every.includes(hidden) && !every.includes(gone));
});
