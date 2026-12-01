// FedRAMP 2026 deadlines as reminders: which are overdue, which are due soon, and which aren't reminded yet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fedrampReminders, type OpsInput } from "../src/lib/fedramp-ops-core.ts";

const base: OpsInput = { system_id: 5, system: "Tickets", vulns: [], notices: [], ocr: { due: "2027-03-01", overdue: false, none: false } };
const today = "2026-12-01";

test("vulnerabilities: overdue, due to be accepted, due within 3 days; later ones not yet", () => {
  const rs = fedrampReminders({ ...base, vulns: [
    { id: 1, title: "TLS", evaluated: true, evaluationDue: null, mitigationDue: "2026-11-28T00:00:00.000Z", overdue: true, mustAccept: false, why: ["Not reduced from N4 within 4 days (VDR-TFR-PVR)."] },
    { id: 2, title: "Old", evaluated: true, evaluationDue: null, mitigationDue: null, overdue: true, mustAccept: true, why: [] },
    { id: 3, title: "New", evaluated: false, evaluationDue: "2026-12-03T10:00:00.000Z", mitigationDue: null, overdue: false, mustAccept: false, why: [] },
    { id: 4, title: "Later", evaluated: true, evaluationDue: null, mitigationDue: "2026-12-20T00:00:00.000Z", overdue: false, mustAccept: false, why: [] },
  ] }, today);
  assert.deepEqual(rs.map((r) => [r.urgency, r.title.split(":")[0], r.due]), [["Overdue", "VULN-1 TLS", "2026-11-28"], ["Overdue", "VULN-2 Old", null], ["Due soon", "VULN-3 New", "2026-12-03"]]);
  assert.match(rs[1].title, /VER-TFR-MAV/);
  assert.match(rs[2].title, /the evaluation is due 2026-12-03/);
  assert.ok(rs.every((r) => r.kind === "FedRAMP" && r.roles.join() === "ISSM,ISSO" && r.path.startsWith("/systems/5/fedramp/vulns/")));
});

test("change notices and the Ongoing Certification Report", () => {
  const rs = fedrampReminders({ ...base, notices: [
    { changeId: 7, changeTitle: "Region", label: "Final plans", rule: "SCN-TRF-NFP", due: "2026-11-30", state: "Overdue" },
    { changeId: 8, changeTitle: "Patch", label: "Notice after finishing", rule: "SCN-ADP-NTF", due: "2026-12-05", state: "Due" },
    { changeId: 9, changeTitle: "Later", label: "Initial plans", rule: "SCN-TRF-NIP", due: "2027-01-20", state: "Due" },
    { changeId: 10, changeTitle: "Emergency", label: "Initial plans", rule: "SCN-TRF-NIP", due: null, state: "Retroactive" },
  ], ocr: { due: "2026-12-10", overdue: false, none: false } }, today);
  assert.deepEqual(rs.map((r) => [r.urgency, r.title.slice(0, 22)]), [["Overdue", "Change #7 Region: Fina"], ["Due soon", "Change #8 Patch: Notic"], ["Due soon", "Change #10 Emergency: "], ["Due soon", "The next Ongoing Certi"]]);
  assert.equal(fedrampReminders({ ...base, ocr: { due: "2026-11-30", overdue: true, none: false } }, today)[0].urgency, "Overdue");
  assert.match(fedrampReminders({ ...base, ocr: { due: null, overdue: false, none: true } }, today)[0].title, /No Ongoing Certification Report has been sent/);
  assert.deepEqual(fedrampReminders(base, today), [], "nothing due soon");
});
