import { test } from "node:test";
import assert from "node:assert/strict";
import { get, setSetting } from "../../src/lib/db.ts";
import { createToken } from "../../src/lib/api.ts";
import { screenFormFiles, SpillError } from "../../src/lib/handling.ts";
import { xlsx } from "../../src/lib/xlsx.ts";
import { user, system, role, count } from "./fixtures.ts";
import * as cryptoRoute from "../../src/app/api/v1/systems/[id]/crypto/route.ts";

const lastSpill = () => get<{ details: string }>("SELECT details FROM audit_log WHERE action = 'Possible spillage blocked' ORDER BY id DESC LIMIT 1")?.details ?? "";

test("any form upload is screened, including the text inside an .xlsx workbook", async () => {
  const u = user(), sid = system("TEST upload screen");
  setSetting("integ_spill_words", "");
  setSetting("integ_markings", "");
  const book = xlsx([{ name: "Crypto", rows: [["Name", "Notes"], ["TLS", "copied from a TOP SECRET system"]] }]);
  // Off until an administrator sets indicators or markings.
  await screenFormFiles(u, "/systems/1/crypto", sid, [new File([book], "crypto.xlsx")]);
  setSetting("integ_spill_words", "TOP SECRET");
  assert.ok(!book.toString("utf8").includes("TOP SECRET"), "the workbook is compressed, so its raw bytes don't show the term");
  await assert.rejects(screenFormFiles(u, `/systems/${sid}/crypto`, sid, [new File([book], "crypto.xlsx")]), SpillError);
  assert.match(lastSpill(), new RegExp(`Upload on /systems/${sid}/crypto`));
  await screenFormFiles(u, "/systems/1/crypto", sid, ["not a file", new File([], "empty.csv"), new File(["Name\nTLS\n"], "ok.csv")]);
  setSetting("integ_spill_words", "");
});

test("the cryptography API screens its upload before importing", async () => {
  setSetting("api_enabled", "1");
  const isso = user(), sid = system("TEST crypto api screen");
  role(isso, sid, "ISSO");
  const tok = createToken(isso, "TEST import", "import", 7);
  setSetting("integ_spill_words", "TOP SECRET");
  const before = count("SELECT 1 FROM crypto_items WHERE system_id = ?", sid);
  const res = await cryptoRoute.POST(new Request(`https://ramp.example.test/api/v1/systems/${sid}/crypto?filename=c.csv`, { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "text/csv" }, body: "Name,Notes\nTLS,TOP SECRET notes\n" }), { params: Promise.resolve({ id: String(sid) }) });
  assert.equal(res.status, 400);
  assert.match((await res.json() as { error: string }).error, /^Refused: /);
  assert.equal(count("SELECT 1 FROM crypto_items WHERE system_id = ?", sid), before, "nothing stored");
  assert.match(lastSpill(), /Cryptography API/);
  setSetting("integ_spill_words", "");
});

test("a ZIP inside a ZIP, or a ZIP under another name, is opened and screened", async () => {
  const { zip } = await import("../../src/lib/zip.ts");
  const u = user(), sid = system("TEST upload screen nested");
  setSetting("integ_spill_words", "TOP SECRET");
  const inner = zip([{ name: "notes.txt", data: "copied from a TOP SECRET system" }]);
  const outer = zip([{ name: "inner.zip", data: inner }, { name: "readme.txt", data: "nothing here" }]);
  assert.ok(!outer.toString("latin1").includes("TOP SECRET"));
  await assert.rejects(screenFormFiles(u, `/systems/${sid}/evidence`, sid, [new File([outer], "bundle.zip")]), SpillError, "the inner archive is opened");
  await assert.rejects(screenFormFiles(u, `/systems/${sid}/evidence`, sid, [new File([inner], "evidence.bin")]), SpillError, "known by its leading bytes, not only its name");
  let deep: Buffer = inner;
  for (let i = 0; i < 5; i++) deep = zip([{ name: `level${i}.zip`, data: deep }]);
  await assert.rejects(screenFormFiles(u, `/systems/${sid}/evidence`, sid, [new File([new Uint8Array(deep)], "deep.zip")]), /nests archives more than 4 deep/);
  await screenFormFiles(u, `/systems/${sid}/evidence`, sid, [new File([zip([{ name: "ok.zip", data: zip([{ name: "a.txt", data: "fine" }]) }])], "clean.zip")]);
  setSetting("integ_spill_words", "");
});
