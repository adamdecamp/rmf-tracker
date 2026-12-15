// The package for authorizing RAMP itself: statements, connections and hardening follow the installation's settings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rampStatements, rampConnections, hardeningChecks, dataFlow, type Deployment } from "../src/lib/ramp-package-core.ts";
import { checkStatement } from "../src/lib/statement-quality-core.ts";
import { parseSource, sourceTag, sourceParam } from "../src/lib/statement-copy-core.ts";

const base: Deployment = {
  version: "0.1.0", networkMode: "airgapped", allowedHosts: [], tls: "none", secureCookies: false, port: 3100,
  mfaPolicy: "optional", cacLogin: false, cacRequired: false, certRevocation: true, sso: false, ldap: false, ldapStartTls: false, ldapUrl: "",
  idleMinutes: 15, maxHours: 8, bannerMode: "generic", inactiveDays: null, accountReviewMonths: 3, sodReviews: true, sodPoamClosure: "high",
  syslog: { enabled: false, transport: "tls", host: "", port: 6514 }, syslogIn: { udp: null, tcp: null }, retentionDays: null, auditReviewDays: 30,
  backup: { frequency: "Off", keep: 14, encrypted: false }, smtp: { host: "", port: 587, security: "starttls" }, ai: { enabled: false, url: "" },
  emassUrl: "", apiEnabled: false, apiMaxDays: 90, kevAuto: false, crlAuto: false, modulesOff: [],
};
const full: Deployment = { ...base, networkMode: "connected", allowedHosts: ["raw.githubusercontent.com"], tls: "front", secureCookies: true, mfaPolicy: "admins",
  cacLogin: true, cacRequired: true, crlAuto: true, sso: true, ldap: true, ldapUrl: "ldaps://dc1.example.mil:636", idleMinutes: 10, bannerMode: "dod", inactiveDays: 35,
  syslog: { enabled: true, transport: "tls", host: "siem.example.mil", port: 6514 }, syslogIn: { udp: 5514, tcp: null }, retentionDays: 365,
  backup: { frequency: "Daily", keep: 30, encrypted: true }, smtp: { host: "relay.example.mil", port: 25, security: "none" }, ai: { enabled: true, url: "https://llm.example.mil/v1" },
  emassUrl: "https://emass.example.mil/api" };

test("statements follow the settings and pass the statement quality checks", () => {
  const a = rampStatements(base), b = rampStatements(full);
  const ids = (x: typeof a) => x.map((s) => s.control_id);
  assert.ok(!ids(a).includes("au-4.1") && ids(b).includes("au-4.1"), "forwarding only when it's on");
  assert.ok(!ids(a).includes("ia-2.12") && ids(b).includes("ia-2.12"), "PIV only when CAC/PIV is on");
  assert.equal(new Set(ids(b)).size, b.length, "one statement per control");
  const get = (x: typeof a, id: string) => x.find((s) => s.control_id === id)!.statement;
  assert.match(get(a, "ac-11"), /15 minutes/); assert.match(get(b, "ac-11"), /10 minutes/);
  assert.match(get(a, "ia-2.1"), /not required by policy/); assert.match(get(b, "ia-2.1"), /Administrators .* must also give a code.*card and PIN/);
  assert.match(get(b, "ac-8"), /DoD Notice and Consent Banner/);
  assert.match(get(a, "ac-2.3"), /off at present/); assert.match(get(b, "ac-2.3"), /35 days/);
  assert.match(get(b, "au-11"), /365 days/);
  assert.match(get(a, "sc-8"), /HTTP-only and SameSite/); assert.doesNotMatch(get(a, "sc-8"), /Secure,/);
  for (const s of [...a, ...b]) {
    assert.deepEqual(checkStatement({ statement: s.statement, status: "Implemented", controlText: "", responsibleRole: s.responsible_role ?? "" }), [], `${s.control_id}: ${s.statement}`);
    assert.doesNotMatch(s.statement, /siem\.example|relay\.example|dc1\.example|llm\.example/, "host names stay out of statements");
  }
});

test("connections and data flow list only what is set up", () => {
  assert.equal(rampConnections(base).filter((c) => c.direction === "Outbound").length, 0);
  assert.match(dataFlow(base, "").join(" "), /makes no outbound connections/);
  const c = rampConnections(full);
  const peer = (p: string) => c.find((x) => x.peer === p);
  assert.equal(peer("dc1.example.mil:636")?.protocol, "LDAPS");
  assert.equal(peer("siem.example.mil")?.port, "6514");
  assert.equal(peer("relay.example.mil")?.protocol, "SMTP");
  assert.ok(peer("raw.githubusercontent.com"), "allow-listed hosts in connected mode");
  assert.ok(c.some((x) => x.direction === "Inbound" && x.port === "5514"));
  assert.match(dataFlow(full, "Example Agency").join(" "), /Example Agency.*TLS front end/);
});

test("hardening: open items from settings, host items to confirm", () => {
  const a = hardeningChecks(base), b = hardeningChecks(full);
  assert.ok(a.filter((x) => x.ok === false).length >= 5);
  assert.equal(b.filter((x) => x.ok === false).length, 0);
  assert.ok(b.some((x) => x.ok === null));
});

test("the copy source", () => {
  assert.deepEqual(parseSource("ramp"), { kind: "ramp" });
  assert.equal(sourceTag({ kind: "ramp" }), "ramp");
  assert.equal(sourceParam({ kind: "ramp" }), "ramp");
});
