// Recurring reviews across systems: only the systems the user can see, each review's state and its latest recorded outcome.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test("reviews across systems: visibility, state, latest outcome, paused and disposed left out", async () => {
  const { reviewsAcross } = await import("../../src/lib/reviews.ts");
  const a = system("TEST rv A"), b = system("TEST rv B"), gone = system("TEST rv gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  const viewer = user({ name: "rv-view" }), admin = user({ name: "rv-admin", admin: true });
  role(viewer, a, "ISSO");
  const rv = (sid: number, key: string | null, title: string, last: string | null, active = 1) =>
    Number(run("INSERT INTO recurring_reviews(system_id, template_key, title, control_id, months, owner_role, last_done, active) VALUES (?,?,?,?,12,'ISSM',?,?)", sid, key, title, key, last, active).lastInsertRowid);
  const late = rv(a, "ir-3", "TEST IR test", day(-400));
  const fine = rv(a, "ca-2", "TEST assessment", day(-30));
  rv(a, null, "TEST paused", null, 0);
  rv(b, "ac-2", "TEST accounts", day(-350));
  rv(gone, "ac-2", "TEST gone", null);
  const ev = (id: number, on: string, outcome: string) => run("INSERT INTO review_events(review_id, done_on, outcome) VALUES (?,?,?)", id, on, outcome);
  ev(fine, day(-30), "Not completed"); ev(fine, day(-400), "Completed"); ev(late, day(-400), "Completed");

  const mine = reviewsAcross(viewer).filter((r) => r.title.startsWith("TEST"));
  assert.deepEqual(mine.map((r) => r.title), ["TEST IR test", "TEST assessment"], "only the visible system, paused left out, soonest due first");
  assert.deepEqual([mine[0].state.state, mine[0].lastOutcome, mine[0].lastOn], ["Overdue", "Completed", day(-400)]);
  assert.deepEqual([mine[1].state.state, mine[1].lastOutcome, mine[1].lastOn], ["Current", "Not completed", day(-30)], "the latest event by date, not by insertion");
  const every = reviewsAcross(admin).filter((r) => r.title.startsWith("TEST")).map((r) => r.title);
  assert.ok(every.includes("TEST accounts") && !every.includes("TEST gone"));
});
