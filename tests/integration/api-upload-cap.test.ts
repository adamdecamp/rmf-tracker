// The import endpoints read uploads with a cap, so a chunked body (no Content-Length) can't fill the server's memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setSetting } from "../../src/lib/db.ts";
import { createToken } from "../../src/lib/api.ts";
import { user, system, role } from "./fixtures.ts";
import * as scansRoute from "../../src/app/api/v1/systems/[id]/scans/route.ts";

test("scan import API: a chunked body past the cap is refused without reading it all", async () => {
  setSetting("api_enabled", "1");
  const isso = user(), sid = system("TEST upload cap");
  role(isso, sid, "ISSO");
  const token = createToken(isso, "TEST import", "import", 30);
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({ pull(c) { if (sent >= 400 * 1024 * 1024) return c.close(); sent += 1024 * 1024; c.enqueue(new Uint8Array(1024 * 1024)); } });
  const req = new Request(`https://ramp.example.test/api/v1/systems/${sid}/scans?filename=big.nessus`, { method: "POST", body, duplex: "half", headers: { authorization: `Bearer ${token}` } } as RequestInit);
  const r = await scansRoute.POST(req, { params: Promise.resolve({ id: String(sid) }) });
  assert.equal(r.status, 400);
  assert.match(((await r.json()) as { error: string }).error, /larger than 250 MB/);
  assert.ok(sent <= 252 * 1024 * 1024, `read ${sent / 1024 / 1024} MB`);
});
