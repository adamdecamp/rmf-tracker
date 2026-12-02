// Delinea Secret Server Search Secrets responses, sanitized and hand-written in the shape of Delinea's published
// PagingOfSecretSummary / SecretSummary schema (not real data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromDelineaSecrets, delineaSecretsPage } from "../src/lib/integ-delinea-core.ts";

const sec = (id: number, o: Record<string, unknown> = {}) => ({ id, name: `TEST secret ${id}`, folderPath: "\\TEST\\Servers", secretTemplateName: "Windows Account", active: true, autoChangeEnabled: true, isOutOfSync: false,
  lastHeartBeatStatus: "Success", lastPasswordChangeAttempt: "2026-11-01T00:00:00Z", daysUntilExpiration: 30, createDate: "2025-01-01T00:00:00Z", ...o });

test("Secret Server secrets: out of sync, failed heartbeat and expired open; manual change flagged only when asked; inactive left out", () => {
  const p = delineaSecretsPage({ records: [sec(1), sec(2, { isOutOfSync: true, outOfSyncReason: "TEST password change failed" }), sec(3, { lastHeartBeatStatus: "AccountLockedOut" }), sec(4, { daysUntilExpiration: -5 }),
    sec(5, { autoChangeEnabled: false }), sec(6, { active: false }), sec(7, { lastHeartBeatStatus: "Pending" }), { name: "x" }], hasNext: false, nextSkip: 8, total: 9, success: true });
  const b = fromDelineaSecrets(p.records, "ss", { reportedTotal: p.total });
  assert.deepEqual(b.obs.map((o) => [o.sourceId, o.open]), [["delinea:1|secret-health", false], ["delinea:2|secret-health", true], ["delinea:3|secret-health", true], ["delinea:4|secret-health", true], ["delinea:5|secret-health", false], ["delinea:7|secret-health", false]]);
  assert.equal(b.obs[1].statusOrig, "out of sync: TEST password change failed"); assert.equal(b.obs[2].statusOrig, "last heartbeat AccountLockedOut"); assert.equal(b.obs[3].statusOrig, "password expired 5 day(s) ago");
  assert.equal(b.obs[1].severity, "medium"); assert.equal(b.obs[0].severity, "info");
  assert.equal(fromDelineaSecrets(p.records, "ss", { flagManual: true }).obs.find((o) => o.sourceId === "delinea:5|secret-health")!.open, true);
  for (const re of [/1 secret\(s\) without an id/, /1 inactive secret/, /1 secret\(s\) Secret Server marks out of sync/, /1 secret\(s\) with an expired password/, /noted, not flagged/, /reported 9 secrets but 8 were read/]) assert.ok(b.warnings.some((w) => re.test(w)), String(re));
  assert.throws(() => delineaSecretsPage({ value: [] }), /Expecting a Secret Server Search Secrets response/);
});
