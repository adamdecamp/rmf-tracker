import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeText } from "../src/lib/text-decode-core.ts";

test("UTF-16 files (Windows PowerShell's Out-File) are decoded by their byte order mark", () => {
  const s = '{"value":[{"Name":"WS01"}]}';
  assert.equal(decodeText(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, "utf16le")])), s);
  const be = Buffer.from(s, "utf16le"); be.swap16();
  assert.equal(decodeText(Buffer.concat([Buffer.from([0xfe, 0xff]), be])), s);
  assert.equal(decodeText(Buffer.from(`﻿${s}`, "utf8")), s);
  assert.equal(decodeText(Buffer.from(s, "utf8")), s);
});
