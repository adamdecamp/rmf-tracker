// CMMC readiness: cryptography protecting CUI counts as FIPS-validated only while its CMVP certificate stands.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system } from "./fixtures.ts";

test("a revoked CMVP certificate fails the FIPS-validated cryptography check", async () => {
  const { cmmcReadinessFor } = await import("../../src/lib/cmmc-ready.ts");
  const sid = system("TEST cmmc readiness crypto");
  run("INSERT INTO system_frameworks(system_id, target, basis) VALUES (?, 'cmmc-l2-self', 'TEST')", sid);
  const add = (name: string, validation: string, status: string) =>
    run("INSERT INTO crypto_items(system_id, name, protects_cui, validation, cmvp_cert, cert_status, status) VALUES (?, ?, 1, ?, '1234', ?, 'In use')", sid, name, validation, status);
  add("TEST Portal TLS", "FIPS 140-3", "Active");
  const check = () => cmmcReadinessFor(sid)!.checks.find((c) => c.id === "crypto")!;
  assert.equal(check().status, "pass");
  add("TEST Database encryption", "FIPS 140-3", "Revoked");
  assert.equal(check().status, "fail");
  assert.match(check().detail, /^1 cryptographic use\(s\) protect CUI without FIPS-validated cryptography/);
});
