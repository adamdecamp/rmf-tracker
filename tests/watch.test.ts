import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { watchProblem, pickFiles, SETTLE_MS, WATCH_MAX_BYTES } from "../src/lib/watch-core.ts";

const root = path.resolve("/srv/imports");
const sub = path.join(root, "nessus");

test("a watched folder must be under RMF_IMPORT_ROOT, exist, and not lead out through a link", () => {
  assert.match(watchProblem(undefined, sub, sub)!, /RMF_IMPORT_ROOT/);
  assert.equal(watchProblem(root, "", null), null, "no folder set is fine");
  assert.equal(watchProblem(root, sub, sub), null);
  assert.equal(watchProblem(root, root, root), null, "the root itself is allowed");
  assert.match(watchProblem(root, "nessus", null)!, /full path/);
  assert.match(watchProblem(root, path.resolve("/etc"), path.resolve("/etc"))!, /must be under/);
  assert.match(watchProblem(root, root + "-evil", root + "-evil")!, /must be under/, "a sibling with the same prefix is outside");
  assert.match(watchProblem(root, path.join(root, "..", "etc"), null)!, /must be under/);
  assert.match(watchProblem(root, sub, null)!, /doesn't exist/);
  assert.match(watchProblem(root, sub, path.resolve("/etc"))!, /through a link/);
});

test("files: settled, of an accepted type, not hidden or partial, within size; oldest first", () => {
  const now = 10_000_000;
  const e = (name: string, o: Partial<{ isFile: boolean; size: number; mtimeMs: number }> = {}) => ({ name, isFile: true, size: 100, mtimeMs: now - 2 * SETTLE_MS, ...o });
  const r = pickFiles([
    e("b.nessus", { mtimeMs: now - 3 * SETTLE_MS }), e("a.nessus"), e(".hidden.nessus"), e("c.nessus.part"), e("d.nessus.tmp"), e("~lock.nessus"),
    e("new.nessus", { mtimeMs: now - 1000 }), e("huge.nessus", { size: WATCH_MAX_BYTES + 1 }), e("readme.txt"), e("sub", { isFile: false }),
  ], ".nessus,.zip", now);
  assert.deepEqual(r.files.map((f) => f.name), ["b.nessus", "a.nessus"]);
  assert.deepEqual(r.skipped, { other: 1, tooBig: 1, settling: 1 });
  assert.equal(pickFiles([e("x.json")], undefined, now).files.length, 1, "no accept list: any file");
});
