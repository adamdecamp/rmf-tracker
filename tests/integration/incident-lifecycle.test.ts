// Incident handling (IR-4, IR-5, IR-6) end to end: record, report, stage changes, closing rules, reopening,
// and the POA&M item from lessons learned.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "../../src/lib/db.ts";
import { createIncident, updateIncident, setStage, recordReport, addNote, poamFromIncident, incident, incidentEvents, type IncidentInput } from "../../src/lib/incidents.ts";
import { user, system, role } from "./fixtures.ts";

const sid = system("Incident Lifecycle System"), other = system("Incident Other System");
const isso = user(), issm = user(), viewer = user();
role(isso, sid, "ISSO"); role(issm, sid, "ISSM"); role(viewer, sid, "VIEW");
const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const input = (o: Partial<IncidentInput> = {}): IncidentInput => ({ title: "Phishing click", category: 1, impact: "Moderate", pii: false, detected_at: ago(3), description: "", affected: "Mail server", affected_controls: "", ...o });

test("recording needs a system role and a valid category and impact", () => {
  assert.throws(() => createIncident(viewer, sid, input()), /You need a system role/);
  assert.throws(() => createIncident(isso, sid, input({ title: " " })), /short title/);
  assert.throws(() => createIncident(isso, sid, input({ category: 99 })), /Choose a category/);
  assert.throws(() => createIncident(isso, sid, input({ impact: "Huge" })), /Choose an impact/);
  const id = createIncident(isso, sid, input());
  assert.equal(incident(sid, id)!.stage, "Detected");
  assert.equal(incident(other, id), null, "an incident is found only under its own system");
  assert.match(incidentEvents(id)[0].text, /^Detected: .*Moderate impact\.$/);
});

test("closing needs the ISSM, root cause, lessons learned and the external report", () => {
  const id = createIncident(isso, sid, input());
  setStage(isso, sid, id, "Contained", "Host isolated");
  assert.equal(incident(sid, id)!.stage, "Contained");
  assert.throws(() => setStage(isso, sid, id, "Closed", ""), /Only the ISSM can close/);
  assert.throws(() => setStage(issm, sid, id, "Closed", ""), /root cause/);
  updateIncident(isso, sid, id, { ...input(), root_cause: "Weak filtering", lessons: "Tune the mail gateway" });
  assert.throws(() => setStage(issm, sid, id, "Closed", ""), /external report/);
  assert.throws(() => recordReport(isso, sid, id, ago(5), "CSSP", "R-1"), /before the detection time/);
  assert.throws(() => recordReport(isso, sid, id, ago(1), " ", "R-1"), /who it was reported to/);
  recordReport(isso, sid, id, ago(1), "CSSP", "R-1");
  setStage(issm, sid, id, "Closed", "Done");
  const closed = incident(sid, id)!;
  assert.equal(closed.stage, "Closed");
  assert.equal(get<{ closed_by: number }>("SELECT closed_by FROM incidents WHERE id = ?", id)!.closed_by, issm.id);
});

test("a closed incident can't be edited or have its report changed until it is reopened", () => {
  const id = createIncident(isso, sid, input());
  updateIncident(isso, sid, id, { ...input(), root_cause: "Weak filtering", lessons: "Tune the mail gateway" });
  recordReport(isso, sid, id, ago(2), "CSSP", "R-2");
  setStage(issm, sid, id, "Closed", "");
  const reported = incident(sid, id)!.reported_at;
  assert.throws(() => updateIncident(isso, sid, id, { ...input(), root_cause: "x", lessons: "y" }), /closed. Reopen it/);
  assert.throws(() => recordReport(isso, sid, id, ago(1), "Someone else", "R-3"), /closed. Reopen it to change the report/);
  assert.equal(incident(sid, id)!.reported_at, reported);
  addNote(isso, sid, id, "Follow-up call held."); // notes are still allowed
  setStage(isso, sid, id, "Recovered", "New evidence");
  const re = incident(sid, id)!;
  assert.equal(re.stage, "Recovered");
  assert.equal(get<{ closed_at: string | null }>("SELECT closed_at FROM incidents WHERE id = ?", id)!.closed_at, null);
  assert.match(incidentEvents(id).at(-1)!.text, /^Reopened: Recovered: New evidence$/);
  recordReport(isso, sid, id, ago(1), "CSSP", "R-3");
  assert.equal(incident(sid, id)!.report_ref, "R-3");
});

test("lessons learned become one POA&M item, linked both ways", () => {
  const id = createIncident(isso, sid, input({ impact: "High" }));
  assert.throws(() => poamFromIncident(isso, sid, id), /root cause or lessons learned first/);
  updateIncident(isso, sid, id, { ...input({ impact: "High" }), root_cause: "Unpatched VPN", lessons: "Patch within 7 days" });
  const pid = poamFromIncident(isso, sid, id);
  const p = get<{ system_id: number; weakness: string; severity: string; status: string; remediation_plan: string; source: string }>("SELECT system_id, weakness, severity, status, remediation_plan, source FROM poam_items WHERE id = ?", pid)!;
  assert.equal(p.system_id, sid);
  assert.match(p.weakness, new RegExp(`^Incident #${id}: Phishing click`));
  assert.equal(p.severity, "High");
  assert.equal(p.status, "Open");
  assert.equal(p.remediation_plan, "Patch within 7 days");
  assert.equal(p.source, "Incident Response");
  assert.equal(incident(sid, id)!.poam_id, pid);
  assert.throws(() => poamFromIncident(isso, sid, id), new RegExp(`#${pid} already tracks`));
});
