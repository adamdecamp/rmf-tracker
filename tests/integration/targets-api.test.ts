// Targets served to the organizations below through the API: named and dated by who set them here, so a repeat pull is unchanged.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setSetting } from "../../src/lib/db.ts";
import { user } from "./fixtures.ts";

test("API targets name who set them and keep their date; the same targets pulled again are unchanged", async () => {
  const { setPostureTargets, buildTargetsFile, storeUpstreamTargets, clearUpstreamTargets, sealTargets } = await import("../../src/lib/posture-report.ts");
  const admin = user({ admin: true, name: "setter" }), viewer = user();
  setSetting("posture_viewers", JSON.stringify([viewer.id]));
  setSetting("org_name", "TEST Targets HQ");
  setPostureTargets(admin, { authorized: 91 }, new Set(["authorized"]));
  const a = buildTargetsFile(viewer, new Date("2027-01-01T00:00:00Z"), true), b = buildTargetsFile(viewer, new Date("2027-01-05T00:00:00Z"), true);
  assert.equal(a.issued_by, admin.display_name, "the person who set them, not the pulling account");
  assert.equal(a.issued_at, b.issued_at, "dated when set, not when pulled");
  assert.equal(a.sha256, b.sha256);
  assert.equal(buildTargetsFile(viewer, new Date("2027-01-01T00:00:00Z")).issued_by, viewer.display_name, "a download still names who downloaded it");
  // Below: an older installation's pull dated the file later; the same targets from the same organization are unchanged.
  clearUpstreamTargets(admin);
  const later = sealTargets({ ...a, issued_at: "2030-01-01T00:00:00.000Z" });
  assert.equal(storeUpstreamTargets(admin, JSON.stringify(later), "test").status, "imported");
  assert.equal(storeUpstreamTargets(admin, JSON.stringify(a), "test").status, "unchanged", "not refused as older");
  assert.throws(() => storeUpstreamTargets(admin, JSON.stringify(sealTargets({ ...a, targets: { authorized: 50 } })), "test"), /older than the ones in use/, "changed targets with an older date still are");
  clearUpstreamTargets(admin);
  setPostureTargets(admin, {}, new Set());
});
