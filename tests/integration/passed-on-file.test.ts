// Directives passed on as a file (air-gapped): sealed and signed at the organization above, checked and applied below as a pull is.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generateKeyPairSync } from "node:crypto";
import { get, run, setSetting, getSetting } from "../../src/lib/db.ts";
import { user } from "./fixtures.ts";

test("a passed-on file carries the organization, closures and signature, and imports below with the same checks as a pull", async () => {
  const { passedOnFile, importPassedOnFile, isPassedOnFile } = await import("../../src/lib/passed-on.ts");
  const { saveDirective, closeDirective, getDirective } = await import("../../src/lib/directives.ts");
  const { passedOnProblem, signatureState, setRequireSigned, trustKey, signingKeyInfo, sealPassedOn } = await import("../../src/lib/posture-report.ts");
  const admin = user({ admin: true }), viewer = user();
  const wasOrg = getSetting("org_name");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ramp-passed-on-")), keyFile = path.join(dir, "signing.key");
  const pem = generateKeyPairSync("ec", { namedCurve: "P-384" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  fs.writeFileSync(keyFile, pem);
  const input = (n: string, title: string) => ({ number: n, kind: "TASKORD", title, issuer: "TEST JFHQ", issued_on: "2026-12-01", ack_due: null, comply_due: "2027-01-31", report_due: null, actions: "Patch it", reference: "", controls: "SI-2", pkg_query: "", pkg_versions: "" });
  try {
    // At the organization above: two passed on, one of them then closed.
    setSetting("org_name", "TEST File HQ");
    const a = saveDirective(admin, null, input("TEST FILE 1", "First")), b = saveDirective(admin, null, input("TEST FILE 2", "Second"));
    run("UPDATE directives SET passed_on_at = datetime('now') WHERE id IN (?, ?)", a, b);
    process.env.RMF_POSTURE_SIGNING_KEY = keyFile;
    const first = passedOnFile([getDirective(a)!, getDirective(b)!], true);
    closeDirective(admin, b, true, "Rescinded by TEST FRAGORD 3");
    const second = passedOnFile([getDirective(a)!], true);
    delete process.env.RMF_POSTURE_SIGNING_KEY;
    assert.equal(passedOnProblem(first), null);
    assert.equal(first.organization, "TEST File HQ");
    assert.equal(signatureState(first, new Map()).state, "Unregistered key", "signed with the key set");
    assert.deepEqual(second.closed.filter((c) => c.number.startsWith("TEST FILE")).map((c) => [c.number, c.note]), [["TEST FILE 2", "Rescinded by TEST FRAGORD 3"]]);
    const bytes = (x: unknown) => Buffer.from(JSON.stringify(x));
    assert.ok(isPassedOnFile("d.json", bytes(first)));
    assert.ok(!isPassedOnFile("d.csv", bytes(first)) && !isPassedOnFile("d.json", bytes({ format: "other" })) && !isPassedOnFile("d.json", Buffer.from("{")));
    // Below: a fresh installation (the same database, so the directives are removed first).
    run("DELETE FROM directives WHERE number LIKE 'TEST FILE %'");
    setSetting("org_name", "TEST File Below");
    assert.throws(() => importPassedOnFile(viewer, { name: "d.json", data: bytes(first) }), /Only administrators and ISSMs/);
    assert.throws(() => importPassedOnFile(admin, { name: "d.json", data: bytes({ ...first, rows: first.rows.slice(1) }) }), /checksum doesn't match/);
    setRequireSigned(admin, true);
    assert.throws(() => importPassedOnFile(admin, { name: "d.json", data: bytes(first) }), /The directives from TEST File HQ are signed by a key that isn't trusted here/);
    const { signature: _g, ...unsigned } = first; void _g;
    assert.throws(() => importPassedOnFile(admin, { name: "d.json", data: bytes(sealPassedOn(unsigned)) }), /are not signed, and this installation requires signed files/);
    assert.equal(get<{ n: number }>("SELECT COUNT(*) n FROM directives WHERE number LIKE 'TEST FILE %'")!.n, 0, "nothing applied while refused");
    trustKey(admin, { organization: "TEST File HQ", public_key: signingKeyInfo(pem).public_key, note: "test" });
    const r1 = importPassedOnFile(admin, { name: "directives-to-pass-on_2026-12-02.json", data: bytes(first) });
    assert.deepEqual([r1.org, r1.added, r1.updated], ["TEST File HQ", 2, 0]);
    const d2 = get<{ id: number; received_from: string; created_by: number }>("SELECT id, received_from, created_by FROM directives WHERE number = 'TEST FILE 2'")!;
    assert.deepEqual([d2.received_from, d2.created_by], ["TEST File HQ", admin.id]);
    // The next file: TEST FILE 2 closed above, flagged here for a person to close.
    const r2 = importPassedOnFile(admin, { name: "d2.json", data: bytes(second) });
    assert.equal(r2.closed, 1);
    assert.deepEqual([getDirective(d2.id)!.status, getDirective(d2.id)!.closed_above_note], ["Open", "Rescinded by TEST FRAGORD 3"]);
  } finally {
    delete process.env.RMF_POSTURE_SIGNING_KEY;
    setRequireSigned(admin, false);
    run("DELETE FROM posture_keys WHERE organization = 'TEST File HQ'");
    run("DELETE FROM directives WHERE number LIKE 'TEST FILE %'");
    setSetting("org_name", wasOrg ?? "");
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
