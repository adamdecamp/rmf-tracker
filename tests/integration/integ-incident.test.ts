// Escalating security tool alerts to incidents against the database: which alerts qualify, who may escalate,
// and linking to a new or an open incident on the same system.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, run } from "../../src/lib/db.ts";
import { escalateNew, escalateAttach, incidentAlerts, openIncidents, draftFor } from "../../src/lib/integ-incident.ts";
import { count, role, system, user } from "./fixtures.ts";

let k = 0;
function finding(sys: number | null, type = "alert", status = "Open", asset?: string) {
  const aid = asset ? Number(run("INSERT INTO integ_assets(name, ip, first_seen, last_seen) VALUES (?, '10.9.9.9', '2026-11-01', '2026-11-01')", asset).lastInsertRowid) : null;
  return Number(run("INSERT INTO integ_findings(type, fkey, title, first_seen, status, system_id, severity, asset_id) VALUES (?, ?, ?, '2026-11-01 08:00:00', ?, ?, 'high', ?)",
    type, `TEST-alert-${++k}`, `TEST ${type} ${k}`, status, sys, aid).lastInsertRowid);
}
const input = { title: "Suspicious logons", category: 2, impact: "Moderate", pii: false, detected_at: "2026-11-01T08:00:00.000Z", description: "TEST", affected: "", affected_controls: "" };
const incidentOf = (fid: number) => get<{ incident_id: number | null }>("SELECT incident_id FROM integ_findings WHERE id = ?", fid)!.incident_id;

test("escalating to a new incident links only this system's alerts and says what it skipped", () => {
  const sys = system("TEST escalate new"), other = system("TEST escalate other");
  const isso = user({ name: "isso" }), ao = user({ name: "ao" });
  role(isso, sys, "ISSO"); role(ao, sys, "AO");
  const a = finding(sys, "alert", "Open", "TEST-web01"), b = finding(sys, "incident"), vuln = finding(sys, "vulnerability"), fp = finding(sys, "alert", "False positive"), theirs = finding(other);

  assert.throws(() => escalateNew(isso, sys, [vuln, theirs], input), /vulnerabilities and configuration findings go to the POA&M|not on this system/);
  assert.throws(() => escalateNew(ao, sys, [a], input), /You need a system role/, "the AO doesn't record incidents");
  assert.equal(count("SELECT 1 FROM incidents WHERE system_id = ?", sys), 0, "nothing was created by the refused attempts");

  const r = escalateNew(isso, sys, [a, b, vuln, fp, theirs], input);
  assert.equal(r.linked, 2);
  assert.ok(r.skipped.includes("1 not on this system"));
  assert.ok(r.skipped.some((x) => x.startsWith(`#${vuln}:`)) && r.skipped.some((x) => x.startsWith(`#${fp}:`)));
  assert.deepEqual([incidentOf(a), incidentOf(b), incidentOf(vuln), incidentOf(theirs)], [r.id, r.id, null, null]);
  assert.deepEqual(incidentAlerts(r.id).map((x) => x.id).sort(), [a, b].sort());
  assert.match(draftFor(sys, [a]).affected, /TEST-web01 \(10\.9\.9\.9\)/);

  // An alert already on an open incident isn't moved to another one.
  assert.throws(() => escalateNew(isso, sys, [a], input), new RegExp(`#${a}: already on incident #${r.id}`));
});

test("attaching adds alerts and their hosts to an open incident on the same system only", () => {
  const sys = system("TEST escalate attach"), other = system("TEST escalate attach other");
  const isso = user({ name: "isso" });
  role(isso, sys, "ISSO"); role(isso, other, "ISSO");
  const first = finding(sys, "alert", "Open", "TEST-db01");
  const { id } = escalateNew(isso, sys, [first], { ...input, affected: draftFor(sys, [first]).affected });
  const more = finding(sys, "alert", "Open", "TEST-app02");
  assert.deepEqual(openIncidents(sys).map((i) => i.id), [id]);

  const theirIncident = escalateNew(isso, other, [finding(other)], input).id;
  assert.throws(() => escalateAttach(isso, sys, [more], theirIncident), /Incident not found on this system/);

  assert.equal(escalateAttach(isso, sys, [more], id).linked, 1);
  const affected = get<{ affected: string }>("SELECT affected FROM incidents WHERE id = ?", id)!.affected.split("\n");
  assert.deepEqual(affected.filter((l) => /TEST-/.test(l)), ["Host: TEST-db01 (10.9.9.9)", "Host: TEST-app02 (10.9.9.9)"], "the new host is added once; the one already listed isn't repeated");

  // A closed incident takes no more alerts.
  run("UPDATE incidents SET stage = 'Closed' WHERE id = ?", id);
  assert.throws(() => escalateAttach(isso, sys, [finding(sys)], id), /closed; open a new one/);
  // ...and once it is closed, its alerts can go to a new incident.
  assert.equal(escalateNew(isso, sys, [first], input).linked, 1);
});
