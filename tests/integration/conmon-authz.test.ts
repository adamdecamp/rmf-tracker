// ConMon posture: conditions of the authorization, interconnection agreements, and the STIG, PPSM and privacy measures
// for the modules that are on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system } from "./fixtures.ts";

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test("conditions, interconnections, STIG, PPSM and privacy in the posture and concerns; module-owned measures only with the module on", async () => {
  const { posture, authorizationPosture, concerns } = await import("../../src/lib/conmon.ts");
  const sid = system("TEST conmon authz");
  // Nothing recorded: every measure is zero and nothing is raised. No PTA isn't counted here.
  const empty = authorizationPosture(sid, new Set(["stigs", "ppsm", "privacy"]));
  assert.deepEqual(empty, { conditionsOverdue: 0, conditionsSoon: 0, icNoAgreement: 0, icRenewal: 0, stigCat1: 0, stigNotReviewed: 0, ppsmUndeclared: 0, ppsmRed: 0, privacyNotApproved: 0, privacyReviewOverdue: 0 });

  const cond = (t: string, due: string | null, status = "Open") => run("INSERT INTO ato_conditions(system_id, text, due_date, status) VALUES (?, ?, ?, ?)", sid, t, due, status);
  cond("TEST past due", day(-5)); cond("TEST due soon", day(7)); cond("TEST later", day(60)); cond("TEST met late", day(-30), "Met"); cond("TEST waived", day(-30), "Waived");
  const ic = (name: string, cols: string, vals: (string | null)[]) => run(`INSERT INTO interconnections(system_id, name, status${cols}) VALUES (?, ?, 'Active'${vals.map(() => ", ?").join("")})`, sid, name, ...vals);
  ic("TEST no agreement", "", []);
  ic("TEST unsigned", ", agreement_type", ["ISA"]);
  ic("TEST expired", ", agreement_type, signed_date, expiration_date", ["ISA", day(-400), day(-1)]);
  ic("TEST expiring", ", agreement_type, signed_date, expiration_date", ["ISA", day(-30), day(20)]);
  ic("TEST current", ", agreement_type, signed_date, expiration_date", ["ISA", day(-30), day(700)]);
  run("INSERT INTO interconnections(system_id, name, status) VALUES (?, 'TEST gone', 'Disconnected')", sid);
  const cl = (id: string, cat1: number, nr: number, superseded = 0) => run("INSERT INTO stig_checklists(system_id, host_name, stig_id, stig_title, format, filename, sha256, open_cat1, not_reviewed, superseded) VALUES (?, 'web01', ?, 'TEST STIG', 'CKLB', 'x.cklb', ?, ?, ?, ?)", sid, id, `sha-${id}`, cat1, nr, superseded);
  cl("S1", 2, 5); cl("S2", 1, 0); cl("S0", 9, 9, 1);
  run("INSERT INTO ppsm_entries(system_id, port_low, port_high, protocol, cal, status) VALUES (?, 23, 23, 'TCP', 'Red', 'Registered'), (?, 443, 443, 'TCP', 'Green', 'Registered'), (?, 21, 21, 'TCP', 'Red', 'Removed')", sid, sid, sid);
  run("INSERT INTO privacy_assessments(system_id, status, collects_pii) VALUES (?, 'Submitted', 'Yes')", sid);

  const all = authorizationPosture(sid, new Set(["stigs", "ppsm", "privacy"]));
  assert.deepEqual(all, { conditionsOverdue: 1, conditionsSoon: 1, icNoAgreement: 3, icRenewal: 1, stigCat1: 3, stigNotReviewed: 5, ppsmUndeclared: 0, ppsmRed: 1, privacyNotApproved: 1, privacyReviewOverdue: 0 },
    "met and waived conditions, disconnected connections, superseded checklists and removed ports don't count");
  // With those modules off, only the core measures are there.
  assert.deepEqual(authorizationPosture(sid, new Set()), { conditionsOverdue: 1, conditionsSoon: 1, icNoAgreement: 3, icRenewal: 1 });

  // An approved PIA past its review date is amber, not red; a PTA finding no PII isn't counted at all.
  run("UPDATE privacy_assessments SET status = 'Approved', next_review = ? WHERE system_id = ?", day(-1), sid);
  assert.deepEqual([authorizationPosture(sid, new Set(["privacy"])).privacyNotApproved, authorizationPosture(sid, new Set(["privacy"])).privacyReviewOverdue], [0, 1]);
  run("UPDATE privacy_assessments SET status = 'Draft', collects_pii = 'No' WHERE system_id = ?", sid);
  assert.deepEqual([authorizationPosture(sid, new Set(["privacy"])).privacyNotApproved, authorizationPosture(sid, new Set(["privacy"])).privacyReviewOverdue], [0, 0]);

  // The posture carries them (all modules on by default) and the concerns name them.
  const p = posture(sid);
  assert.deepEqual([p.conditionsOverdue, p.icNoAgreement, p.stigCat1, p.ppsmRed], [1, 3, 3, 1]);
  const text = concerns(p).map((c) => `${c.level} | ${c.text}`);
  assert.ok(text.includes("red | 1 condition of the authorization past due"));
  assert.ok(text.includes("red | 3 interconnections without a signed, current agreement (CA-3)"));
  assert.ok(text.includes("amber | 1 interconnection agreement expiring or due for review"));
  assert.ok(text.includes("red | 3 STIG CAT I rules open (CM-6)"));
});

test("the month's activity counts conditions met, agreements signed and reviewed, STIG checklists imported and the PIA approved", async () => {
  const { activity } = await import("../../src/lib/conmon.ts");
  const { ACTIVITY_ROWS } = await import("../../src/lib/conmon-core.ts");
  const sid = system("TEST conmon authz activity");
  const month = "2026-10", inM = "2026-10-15", before = "2026-09-30", after = "2026-11-01";
  const on = new Set(["stigs", "privacy"]);
  assert.deepEqual([activity(sid, month, on).conditionsMet, activity(sid, month, on).stigImports, activity(sid, month, on).piaApproved], [0, 0, 0]);
  run("INSERT INTO ato_conditions(system_id, text, status, closed_on) VALUES (?, 'TEST met', 'Met', ?), (?, 'TEST met before', 'Met', ?), (?, 'TEST waived', 'Waived', ?), (?, 'TEST met after', 'Met', ?)", sid, inM, sid, before, sid, inM, sid, after);
  run("INSERT INTO interconnections(system_id, name, status, agreement_type, signed_date, last_review) VALUES (?, 'TEST signed', 'Active', 'ISA', ?, NULL), (?, 'TEST reviewed', 'Active', 'ISA', ?, ?), (?, 'TEST month end', 'Active', 'ISA', '2026-10-31', NULL)", sid, inM, sid, before, inM, sid);
  run("INSERT INTO stig_checklists(system_id, stig_id, stig_title, format, filename, sha256, imported_at) VALUES (?, 'A', 'TEST', 'CKL', 'a.ckl', 'sha-act-a', '2026-10-02 09:00:00'), (?, 'B', 'TEST', 'CKL', 'b.ckl', 'sha-act-b', '2026-11-01 00:00:00')", sid, sid);
  run("INSERT INTO privacy_assessments(system_id, status, collects_pii, approved_at) VALUES (?, 'Approved', 'Yes', '2026-10-20T12:00:00.000Z')", sid);
  const a = activity(sid, month, on);
  assert.deepEqual([a.conditionsMet, a.agreementsSigned, a.agreementsReviewed, a.stigImports, a.piaApproved], [1, 2, 1, 1, 1], "only the month's own, and only conditions met");
  // With the modules off, their rows are absent rather than zero.
  const off = activity(sid, month, new Set());
  assert.equal(off.stigImports, undefined); assert.equal(off.piaApproved, undefined); assert.equal(off.conditionsMet, 1);
  for (const k of ["conditionsMet", "agreementsSigned", "agreementsReviewed", "stigImports", "piaApproved"]) assert.ok(ACTIVITY_ROWS.some((r) => r.key === k), `${k} has a row`);
});
