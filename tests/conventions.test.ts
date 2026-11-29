import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const SRC = path.join(import.meta.dirname, "..", "src");
const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : e.name.endsWith(".tsx") ? [path.join(d, e.name)] : []));

test("every select outside the UI kit is a KeyedSelect, so it shows the stored value after a server action", () => {
  // React applies a select's defaultValue only on mount; a plain select can show a value that is no longer stored, and
  // saving its form writes that value back. See KeyedSelect in src/components/ui.tsx.
  const raw = files(SRC).filter((f) => path.basename(f) !== "ui.tsx" && /<select[\s>]/.test(fs.readFileSync(f, "utf8"))).map((f) => path.relative(SRC, f));
  assert.deepEqual(raw, []);
});
