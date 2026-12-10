import { test } from "node:test";
import assert from "node:assert/strict";
import { readCapped, uploadedFiles } from "../src/lib/api-body.ts";

const chunked = (total: number, chunk = 64 * 1024) => {
  let sent = 0, pulls = 0;
  const body = new ReadableStream<Uint8Array>({ pull(c) { pulls++; if (sent >= total) return c.close(); const n = Math.min(chunk, total - sent); sent += n; c.enqueue(new Uint8Array(n)); } });
  return { req: new Request("http://x/api?filename=a.json", { method: "POST", body, duplex: "half" } as RequestInit), pulls: () => pulls };
};

test("a chunked body is cut off once it passes the cap, without reading the rest", async () => {
  const big = chunked(50 * 1024 * 1024);
  await assert.rejects(readCapped(big.req, 1024 * 1024), /larger than 1 MB/);
  assert.ok(big.pulls() < 40, `read ${big.pulls()} chunks`);
  assert.equal((await readCapped(chunked(1000).req, 1024 * 1024)).length, 1000);
});

test("a Content-Length over the cap is refused before reading", async () => {
  const req = new Request("http://x/api", { method: "POST", body: "x".repeat(10), headers: { "content-length": "999999999" } });
  await assert.rejects(readCapped(req, 1000), /larger than/);
});

test("multipart and raw uploads give the files, with base names", async () => {
  const fd = new FormData();
  fd.append("file", new File(["one"], "../../etc/a.nessus"));
  fd.append("file", new File(["two"], "b.nessus"));
  const files = await uploadedFiles(new Request("http://x/api", { method: "POST", body: fd }), 1024 * 1024);
  assert.deepEqual(files.map((f) => [f.name, f.data.toString()]), [["a.nessus", "one"], ["b.nessus", "two"]]);
  const raw = await uploadedFiles(new Request("http://x/api?filename=dir/c.csv", { method: "POST", body: "a,b" }), 1024);
  assert.deepEqual(raw.map((f) => [f.name, f.data.toString()]), [["c.csv", "a,b"]]);
  await assert.rejects(uploadedFiles(new Request("http://x/api", { method: "POST", body: "a" }), 1024), /filename/);
  assert.equal((await uploadedFiles(new Request("http://x/api", { method: "POST", body: "a" }), 1024, "crypto.csv"))[0].name, "crypto.csv");
});
