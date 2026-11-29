import { test } from "node:test";
import assert from "node:assert/strict";
import { connectorHealth, integReminders, type IntegSystemInput } from "../src/lib/integ-reminder-core.ts";
import { buildDigests, renderDigest } from "../src/lib/reminder-core.ts";

const NOW = Date.parse("2026-11-28T12:00:00Z");
const conn = (o: Partial<IntegSystemInput["connectors"][number]>) => ({ id: 1, name: "ACAS repository 1", enabled: 1, last_attempt_at: "2026-11-28 06:00:00", last_success_at: "2026-11-28 06:00:00", last_error: null, schedule_minutes: null, ...o });
const fnd = (o: Partial<IntegSystemInput["findings"][number]>) => ({ id: 1, type: "vulnerability", title: "x", severity: "medium", status: "Open", kev: 0, due_date: null, created_at: "2026-11-01 00:00:00", first_seen: "2026-11-01", owner_id: null, incident_id: null, ...o });

test("connector health", () => {
  assert.equal(connectorHealth(conn({ enabled: 0 }), NOW).label, "Disabled");
  assert.equal(connectorHealth(conn({ last_attempt_at: null, last_success_at: null }), NOW).label, "Never run");
  assert.equal(connectorHealth(conn({ last_attempt_at: "2026-11-28 07:00:00", last_error: "HTTP 401" }), NOW).label, "Failing");
  assert.equal(connectorHealth(conn({ last_error: "1 page failed" }), NOW).label, "Partial");
  assert.equal(connectorHealth(conn({ schedule_minutes: 60, last_success_at: "2026-11-28 08:00:00", last_attempt_at: "2026-11-28 08:00:00" }), NOW).label, "Stale");
  assert.equal(connectorHealth(conn({ schedule_minutes: 60, last_success_at: "2026-11-28 10:00:00", last_attempt_at: "2026-11-28 10:00:00" }), NOW).label, "Healthy");
});

test("security tool reminders for a system", () => {
  const r = integReminders({
    system_id: 3, system: "Demo", unmanaged: 2,
    connectors: [conn({ last_attempt_at: "2026-11-28 07:00:00", last_error: "Tenable.sc /currentUser: HTTP 403." }), conn({ id: 2, name: "Defender" })],
    findings: [
      fnd({ id: 10, kev: 1, due_date: "2026-11-20", owner_id: 7 }),
      fnd({ id: 11, kev: 1, due_date: "2026-12-03" }),
      fnd({ id: 12, kev: 1, due_date: "2027-01-30" }),
      fnd({ id: 13, severity: "critical", title: "New critical", created_at: "2026-11-27 09:00:00" }),
      fnd({ id: 14, severity: "high", created_at: "2026-11-20 09:00:00" }),
      fnd({ id: 15, type: "alert", severity: "high", created_at: "2026-11-26 09:00:00" }),
      fnd({ id: 16, type: "alert", severity: "high", created_at: "2026-11-26 09:00:00", incident_id: 4 }),
      fnd({ id: 17, type: "alert", severity: "high", created_at: "2026-11-28 09:00:00" }),
      fnd({ id: 18, type: "alert", severity: "low", created_at: "2026-11-01 09:00:00" }),
    ],
  }, "2026-11-28", "2026-11-27T00:00:00.000Z", NOW);
  const t = r.map((x) => `${x.urgency} | ${x.title} | ${x.users ? `users ${x.users}` : x.roles.join(",")}`);
  assert.deepEqual(t, [
    'Overdue | Connector "ACAS repository 1" is failing (last success 2026-11-28): Tenable.sc /currentUser: HTTP 403. | ISSO,ISSM',
    "Overdue | 1 known exploited vulnerability past the BOD 22-01 due date (earliest 2026-11-20). | ISSO,ISSM,SO",
    "Due soon | 1 known exploited vulnerability due by 2026-12-03 (BOD 22-01). | ISSO,ISSM,SO",
    "Overdue | Assigned to you: 1 known exploited vulnerability, some past due (earliest 2026-11-20). | users 7",
    "Waiting | 1 new CAT I finding since 2026-11-27: New critical | ISSO,ISSM",
    "Waiting | 1 high or critical alert open for more than a day, neither escalated to an incident nor closed. | ISSO,ISSM",
    "Waiting | 2 hosts seen by scans or security tools are not in the inventory (CM-8(3)). | ISSO,ISSM",
  ]);
  assert.ok(r.every((x) => x.kind === "Security tools"));
});

test("organization connectors go to administrators, and the digest gets a Security tools section", () => {
  const r = integReminders({ system_id: 0, system: "Organization", unmanaged: 0, findings: [], connectors: [conn({ schedule_minutes: 30, last_success_at: "2026-11-27 01:00:00", last_attempt_at: "2026-11-27 01:00:00" })] }, "2026-11-28", "2026-11-27", NOW);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].roles, ["ADMIN"]);
  assert.match(r[0].title, /has not synced since 2026-11-27/);
  const [d] = buildDigests(r, [{ user_id: 1, email: "admin@example.test", name: "Admin", system_id: 0, role: "ADMIN" }]);
  assert.match(renderDigest(d, { org: "Test", baseUrl: "", today: "2026-11-28" }).text, /\nSecurity tools\n  \[Overdue\] Connector/);
});

test("exceptions expiring soon or already expired are reminded, and owners hear about their own", () => {
  const r = integReminders({ system_id: 3, system: "Demo", unmanaged: 0, connectors: [], findings: [], exceptions: [
    { id: 1, title: "a", exception_until: "2026-11-20", owner_id: 7 },
    { id: 2, title: "b", exception_until: "2026-12-05", owner_id: null },
    { id: 3, title: "c", exception_until: "2027-06-30", owner_id: 7 },
  ] }, "2026-11-28", "2026-11-27", NOW);
  assert.deepEqual(r.map((x) => `${x.urgency} | ${x.title} | ${x.users ? `users ${x.users}` : x.roles.join(",")}`), [
    "Overdue | 1 finding exception expired (earliest 2026-11-20); the findings open again at the next daily run. | ISSO,ISSM,SO",
    "Due soon | 1 finding exception expires by 2026-12-05: remediate, or renew with a fresh justification. | ISSO,ISSM,SO",
    "Overdue | Assigned to you: 1 finding exception expiring or expired (earliest 2026-11-20). | users 7",
  ], "an exception months away is not mentioned");
  assert.ok(r.every((x) => x.path.endsWith("&status=Exception")));
});
