// Cryptography across systems: the systems the user can see, each summarized as its Cryptography tab summarizes it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../src/lib/db.ts";
import { system, user, role } from "./fixtures.ts";

test("cryptography across systems: visibility, disposed systems, NSS, and the same summary as each system's tab", async () => {
  const { cryptoAcross, cryptoPicture } = await import("../../src/lib/crypto.ts");
  const clean = system("TEST cx clean"), cui = system("TEST cx cui"), nss = system("TEST cx nss"), empty = system("TEST cx empty"), hidden = system("TEST cx hidden"), gone = system("TEST cx gone");
  run("UPDATE systems SET disposed_at = datetime('now') WHERE id = ?", gone);
  run("INSERT INTO registrations(system_id, nss) VALUES (?, 1)", nss);
  const item = (sid: number, name: string, o: Record<string, string | number | null> = {}) => {
    const cols = { name, use: "Data in transit", algorithms: "AES-256-GCM", module: "TEST module", validation: "FIPS 140-3", cmvp_cert: "4282", cert_status: "Active", status: "In use", ...o };
    run(`INSERT INTO crypto_items(system_id, ${Object.keys(cols).join(", ")}) VALUES (?${Object.keys(cols).map(() => ", ?").join("")})`, sid, ...Object.values(cols));
  };
  item(clean, "TEST tls");
  item(cui, "TEST cui", { protects_cui: 1, validation: "Not validated" });
  item(cui, "TEST ecdhe", { algorithms: "TLS 1.2, ECDHE" });
  item(cui, "TEST old", { status: "Retired", protects_cui: 1, validation: "Not validated" });
  item(nss, "TEST aes128", { algorithms: "AES-128, SHA-256, ML-KEM-1024" });
  item(nss, "TEST hist", { cert_status: "Historical", sunset_date: "2020-01-01" });
  item(gone, "TEST gone", { protects_cui: 1, validation: "Not validated" });

  const viewer = user({ name: "cx-view" }), admin = user({ name: "cx-admin", admin: true });
  for (const s of [clean, cui, nss, empty]) role(viewer, s, "ISSO");
  const mine = cryptoAcross(viewer).filter((x) => x.s.name.startsWith("TEST cx"));
  assert.deepEqual(mine.map((x) => x.s.name), ["TEST cx cui", "TEST cx nss", "TEST cx empty", "TEST cx clean"], "issues, lapsing, no inventory, then clean; hidden and disposed left out");
  for (const { s, sum } of mine) {
    const pic = cryptoPicture(s.id);
    assert.deepEqual({ ...sum, nss: undefined }, { ...pic.summary, nss: undefined }, `${s.name}: summary`);
    assert.equal(sum.nss, pic.nss, `${s.name}: NSS`);
  }
  const by = (id: number) => mine.find((x) => x.s.id === id)!.sum;
  assert.deepEqual([by(cui).total, by(cui).issues, by(cui).cuiNotValidated, by(cui).vulnerable], [2, 1, 1, 1]);
  assert.deepEqual([by(nss).nss, by(nss).lapsing], [true, 1]);

  const every = cryptoAcross(admin).map((x) => x.s.id);
  assert.ok(every.includes(hidden) && !every.includes(gone));
});
