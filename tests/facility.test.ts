import { test } from "node:test";
import assert from "node:assert/strict";
import { checkFacility, facilityProblems, facilityCsvRow, facilityReminders, facilityLocation, facilityMatches, facilityFilterOf, parseFacilityRows, facilityState, FACILITY_CSV_HEAD, type Facility } from "../src/lib/facility-core.ts";

const today = "2026-11-29";
const f = (o: Partial<Facility> = {}): Facility => ({
  name: "Bldg 12 Rm 104", location: "Fort Example", kind: "Open storage area", status: "In use", approved_level: "Secret",
  approval_ref: "OSA-2025-031", approved_by: "Installation security office", approved_on: "2025-03-01", review_due: "2027-09-01", notes: "", ...o,
});

test("a classified system needs a facility approved at its level", () => {
  assert.equal(checkFacility(f(), "Secret", today).tone, "ok");
  assert.equal(checkFacility(f(), "Confidential", today).tone, "ok", "a higher approval covers a lower classification");
  assert.match(checkFacility(f(), "Top Secret", today).problems.join(), /Approved for Secret; the system is Top Secret/);
  assert.equal(checkFacility(f({ kind: "SCIF", approved_level: "Top Secret/SCI" }), "Top Secret", today).tone, "ok");
  assert.match(checkFacility(f({ approved_level: "" }), "Secret", today).problems.join(), /Approval not recorded/);
  assert.match(checkFacility(f({ approved_level: "None" }), "Secret", today).problems.join(), /Not approved for classified processing/);
  assert.equal(checkFacility(f({ approved_level: "" }), "CUI", today).tone, "ok", "no approval needed below Confidential");
});

test("the kind of area and the approval reference", () => {
  assert.match(checkFacility(f({ kind: "Data center" }), "Secret", today).warnings.join(), /a data center approved for Secret/i);
  assert.match(checkFacility(f({ approval_ref: "" }), "Secret", today).warnings.join(), /approval reference/);
});

test("approval reviews come due", () => {
  assert.match(checkFacility(f({ review_due: "2026-11-01" }), "Secret", today).problems.join(), /review was due 2026-11-01/);
  assert.match(checkFacility(f({ review_due: "2027-01-15" }), "Secret", today).warnings.join(), /review due 2027-01-15 \(47 days\)/);
  assert.equal(checkFacility(f({ review_due: "2026-11-01", status: "Retired" }), "Secret", today).tone, "", "retired facilities aren't judged");
});

test("a classified system with no facility in use is a problem in itself", () => {
  assert.match(facilityProblems("Secret", [])[0], /no facility recorded/);
  assert.deepEqual(facilityProblems("CUI", []), []);
  const planned = f({ status: "Planned" });
  assert.match(facilityProblems("Secret", [{ f: planned, k: checkFacility(planned, "Secret", today) }])[0], /no facility recorded/, "planned doesn't count");
  const low = f({ name: "Annex", approved_level: "Confidential" });
  assert.deepEqual(facilityProblems("Secret", [{ f: low, k: checkFacility(low, "Secret", today) }]), ["Annex: Approved for Confidential; the system is Secret (PE-3)."]);
});

test("the CSV row carries the check", () => {
  const low = f({ name: "Annex", approved_level: "Confidential" });
  const row = facilityCsvRow(low, checkFacility(low, "Secret", today));
  assert.equal(row.length, FACILITY_CSV_HEAD.length);
  assert.deepEqual([row[0], row[4], row[9]], ["Annex", "Confidential", "Not approved"]);
  assert.equal(facilityCsvRow(f({ status: "Retired" }), checkFacility(f({ status: "Retired" }), "Secret", today))[9], "Retired");
});

test("approval reviews past due or within 90 days go into the reminder digest", () => {
  const rows = [
    { ...f({ name: "A", review_due: "2026-11-01" }), id: 1 },
    { ...f({ name: "B", review_due: "2027-01-15" }), id: 2 },
    { ...f({ name: "C", review_due: "2028-01-01" }), id: 3 },
    { ...f({ name: "D", review_due: "2026-11-01", status: "Retired" }), id: 4 },
    { ...f({ name: "E", review_due: "2026-11-01", approved_level: "None" }), id: 5 },
  ];
  assert.deepEqual(facilityReminders({ id: 9, name: "DMA" }, rows, today).map((r) => [r.urgency, r.title, r.path, r.kind]), [
    ["Overdue", "A: the Secret approval review was due 2026-11-01.", "/systems/9/inventory/facilities?edit=1#facility-form", "Facility"],
    ["Due soon", "B: the Secret approval review is due 2027-01-15.", "/systems/9/inventory/facilities?edit=2#facility-form", "Facility"],
  ]);
});

test("a facility as an OSCAL location", () => {
  assert.deepEqual(facilityLocation({ ...f(), id: 1 }, "u-1"), {
    uuid: "u-1", title: "Bldg 12 Rm 104", address: { "addr-lines": ["Fort Example"] },
    remarks: "Kind: Open storage area. Approved for Secret (OSA-2025-031, Installation security office), review due 2027-09-01.",
  });
  const bare = facilityLocation({ ...f({ location: "", kind: "", approved_level: "", status: "Planned" }), id: 2 }, "u-2");
  assert.deepEqual(bare.address, { "addr-lines": ["Bldg 12 Rm 104"] }, "the name stands in for an empty location");
  assert.equal(bare.remarks, "No approval for classified processing recorded. Planned, not yet in use.");
});

test("the cross-system filter", () => {
  const m = (o: Partial<Facility>, cls: string, flt: "attention" | "review" | "all") => { const x = f(o); return facilityMatches(x, checkFacility(x, cls, today), flt, today); };
  assert.equal(m({}, "Secret", "attention"), false, "approved, review far off");
  assert.equal(m({ approved_level: "Confidential" }, "Secret", "attention"), true);
  assert.equal(m({ review_due: "2027-01-15" }, "Secret", "review"), true, "within 90 days");
  assert.equal(m({ review_due: "2026-11-01" }, "Secret", "review"), true, "past due counts");
  assert.equal(m({ review_due: "2028-01-01" }, "Secret", "review"), false);
  assert.equal(m({ review_due: "2027-01-15", approved_level: "None" }, "Secret", "review"), false, "no approval to review");
  assert.equal(m({ status: "Planned" }, "Secret", "all"), false, "planned facilities are not listed");
  assert.equal(m({}, "CUI", "all"), true);
  assert.equal(facilityFilterOf("review"), "review");
  assert.equal(facilityFilterOf("nope"), "attention");
});

test("a review date before the approval date is flagged", () => {
  assert.match(checkFacility(f({ approved_on: "2025-03-01", review_due: "2024-12-01" }), "Secret", today).warnings.join(), /review date 2024-12-01 is before the approval date 2025-03-01/);
});

test("a facility's owner gets its review reminder instead of the system's leads", () => {
  const [owned] = facilityReminders({ id: 9, name: "DMA" }, [{ ...f({ name: "Vault", review_due: "2027-01-15", owner_id: 4 }), id: 1 }], today);
  assert.deepEqual([owned.users, owned.roles, owned.title], [[4], [], "Assigned to you: Vault: the Secret approval review is due 2027-01-15."]);
  const row = facilityCsvRow({ ...f(), owner_name: "Sam Ortiz" }, checkFacility(f(), "Secret", today));
  assert.equal(row[FACILITY_CSV_HEAD.indexOf("Owner")], "Sam Ortiz");
});

test("a disabled owner's facility reminders go back to the system's leads", () => {
  const [r] = facilityReminders({ id: 9, name: "DMA" }, [{ ...f({ review_due: "2027-01-15", owner_id: 4, owner_active: 0 }), id: 1 }], today);
  assert.deepEqual([r.users, r.roles], [undefined, ["ISSM", "ISSO", "SO"]]);
});

test("the review-due warning starts with the words the overview looks for", () => {
  const k = checkFacility(f({ review_due: "2027-01-15" }), "Secret", today);
  assert.ok(k.warnings.some((w) => /^Approval review due/.test(w)), "src/app/(app)/systems/[id]/page.tsx matches /^Approval review due/");
});

test("an approval with no document linked is flagged on a classified system", () => {
  assert.match(checkFacility(f({ artifact_id: null }), "Secret", today).warnings.join(), /Link the approval letter/);
  assert.doesNotMatch(checkFacility(f({ artifact_id: 12 }), "Secret", today).warnings.join(), /Link the approval letter/);
  assert.doesNotMatch(checkFacility(f({ artifact_id: null }), "CUI", today).warnings.join(), /Link the approval letter/, "only where approval is needed");
  assert.equal(facilityCsvRow({ ...f({ artifact_id: 12 }), artifact_title: "OSA approval memo" }, checkFacility(f({ artifact_id: 12 }), "Secret", today))[FACILITY_CSV_HEAD.indexOf("Approval Document")], "OSA approval memo");
});

test("facilities from a spreadsheet, including this app's own CSV", () => {
  const row = facilityCsvRow(f(), checkFacility(f(), "Secret", today));
  const back = parseFacilityRows([FACILITY_CSV_HEAD, row], today);
  assert.deepEqual(back.errors, []);
  assert.deepEqual([back.entries[0].name, back.entries[0].kind, back.entries[0].approved_level, back.entries[0].approved_on, back.entries[0].review_due], ["Bldg 12 Rm 104", "Open storage area", "Secret", "2025-03-01", "2027-09-01"]);
  const bad = parseFacilityRows([["Facility", "Kind", "Approved For", "Approved On", "Review Due"], ["A", "Bunker", "Secret", "", ""], ["B", "SCIF", "Ultra", "2027-01-01", ""], ["C", "SCIF", "TS/SCI", "2025-05-01", "2025-01-01"], ["A", "", "", "", ""]], today);
  assert.deepEqual(bad.errors, [
    'Row 2: kind "Bunker" is not one of SCIF, Open storage area, Closed area, Controlled area, Data center, Cloud provider, Other.',
    "Row 3: the approval date 2027-01-01 is in the future.",
    'Row 3: approved for "Ultra" is not one of None, Confidential, Secret, Top Secret, Top Secret/SCI.',
    "Row 4: the review date is before the approval date.",
    "Row 5: A appears more than once.",
  ]);
  assert.equal(parseFacilityRows([["Facility", "Approved For"], ["Vault", "TS/SCI"]], today).entries[0].approved_level, "Top Secret/SCI");
});

test("a facility list passes Owner and Approval Document through", () => {
  const e = parseFacilityRows([["Facility", "Owner", "Approval Document"], ["Vault", "Sam Ortiz", "OSA approval memo"]], today).entries[0];
  assert.deepEqual([e.owner_text, e.document_text], ["Sam Ortiz", "OSA approval memo"]);
});

test("facilityState names where a facility stands, and the CSV uses it", () => {
  assert.equal(facilityState(f({ artifact_id: null }), checkFacility(f({ artifact_id: null }), "Secret", today)), "Check", "no document linked (stored as null) is a warning");
  assert.equal(facilityState(f({ artifact_id: 1 }), checkFacility(f({ artifact_id: 1 }), "Secret", today)), "OK");
  assert.equal(facilityState(f({ approved_level: "Confidential" }), checkFacility(f({ approved_level: "Confidential" }), "Secret", today)), "Not approved");
  assert.equal(facilityState(f({ status: "Planned" }), checkFacility(f({ status: "Planned" }), "Secret", today)), "Planned");
  const x = f({ artifact_id: 1 });
  assert.equal(facilityCsvRow(x, checkFacility(x, "Secret", today))[FACILITY_CSV_HEAD.indexOf("Where It Stands")], "OK");
});

test("an approval for classified work needs its dates", () => {
  assert.ok(checkFacility(f({ approved_on: null }), "Secret", today).warnings.some((x) => x.includes("when the approval was granted")));
  assert.ok(checkFacility(f({ review_due: null }), "Secret", today).warnings.some((x) => x.includes("re-inspection")));
  assert.equal(checkFacility(f({ approved_on: null, review_due: null }), "CUI", today).tone, "ok", "not checked below Confidential");
  assert.ok(!checkFacility(f({ approved_level: "Confidential", review_due: null }), "Secret", today).warnings.some((x) => x.includes("re-inspection")), "the level problem comes first");
});

test("a cloud provider is pointed at the Cloud Computing SRG", () => {
  const s = checkFacility(f({ kind: "Cloud provider" }), "Secret", today);
  assert.ok(s.warnings.some((x) => x.includes("Impact Level 6")));
  assert.ok(!s.warnings.some((x) => x.includes("open storage area")));
  assert.ok(checkFacility(f({ kind: "Cloud provider", approved_level: "Top Secret" }), "Top Secret", today).warnings.some((x) => x.includes("no DoD Cloud Computing SRG impact level")));
  assert.ok(checkFacility(f({ kind: "Data center" }), "Secret", today).warnings.some((x) => x.includes("check the kind")));
});

test("the No owner filter lists facilities in use with no owner or a disabled one", () => {
  const m = (o: Partial<Facility>) => { const x = f(o); return facilityMatches(x, checkFacility(x, "Secret", today), "unowned", today); };
  assert.equal(m({}), true);
  assert.equal(m({ owner_id: 2, owner_active: 1 }), false);
  assert.equal(m({ owner_id: 2, owner_active: 0 }), true);
  assert.equal(m({ status: "Planned" }), false);
  assert.equal(facilityFilterOf("unowned"), "unowned");
});

test("a linked approval document replaced by a newer version is flagged", () => {
  assert.ok(checkFacility(f({ artifact_id: 7, artifact_superseded: "2026-10-01 10:00:00" }), "Secret", today).warnings.some((x) => x.includes("newer version")));
  assert.equal(checkFacility(f({ artifact_id: 7, artifact_superseded: null }), "Secret", today).tone, "ok");
});

test("a facility whose owner's account is disabled is flagged", () => {
  assert.ok(checkFacility(f({ owner_id: 4, owner_active: 0 }), "Secret", today).warnings.some((x) => x.includes("owner's account is disabled")));
  assert.equal(checkFacility(f({ owner_id: 4, owner_active: 1 }), "Secret", today).tone, "ok");
});
