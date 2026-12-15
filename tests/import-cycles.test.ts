import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Runtime import cycles between server modules make load order matter (a module can see another's exports as undefined
// while both are still loading). Type-only imports are erased, so they don't count.
const ROOT = path.join(import.meta.dirname, "../src/lib");
const IMPORT = /^(?:import|export)\s+(?!type\b)[^;]*?from\s+"(?:\.\/|@\/lib\/)([^"]+)"/gm;

function graph() {
  const g = new Map<string, string[]>();
  for (const f of fs.readdirSync(ROOT).filter((x) => /\.tsx?$/.test(x))) {
    const src = fs.readFileSync(path.join(ROOT, f), "utf8");
    const deps = [...src.matchAll(IMPORT)].map((m) => (m[1] ?? "").replace(/\.tsx?$/, "")).filter((d) => fs.existsSync(path.join(ROOT, `${d}.ts`)) || fs.existsSync(path.join(ROOT, `${d}.tsx`)));
    g.set(f.replace(/\.tsx?$/, ""), deps);
  }
  return g;
}

/** Strongly connected components with more than one module (Tarjan). */
function cycles(g: Map<string, string[]>): string[][] {
  let n = 0;
  const index = new Map<string, number>(), low = new Map<string, number>(), stack: string[] = [], onStack = new Set<string>(), out: string[][] = [];
  const visit = (v: string) => {
    index.set(v, n); low.set(v, n); n++; stack.push(v); onStack.add(v);
    for (const w of g.get(v) ?? []) {
      if (!index.has(w)) { visit(w); low.set(v, Math.min(low.get(v) ?? 0, low.get(w) ?? 0)); }
      else if (onStack.has(w)) low.set(v, Math.min(low.get(v) ?? 0, index.get(w) ?? 0));
    }
    if (low.get(v) === index.get(v)) {
      const c: string[] = [];
      for (let w = stack.pop(); w !== undefined; w = w === v ? undefined : stack.pop()) { onStack.delete(w); c.push(w); }
      if (c.length > 1) out.push(c.sort());
    }
  };
  for (const v of g.keys()) if (!index.has(v)) visit(v);
  return out;
}

test("src/lib has no runtime import cycles", () => {
  assert.deepEqual(cycles(graph()), []);
});

test("the cycle finder sees a cycle", () => {
  assert.deepEqual(cycles(new Map([["a", ["b"]], ["b", ["c"]], ["c", ["a"]], ["d", ["a"]]])), [["a", "b", "c"]]);
});
