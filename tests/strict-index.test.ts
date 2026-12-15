import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

// noUncheckedIndexedAccess types arr[i] and record[key] as possibly undefined. Turning it on for the whole project is
// about 3,000 errors, so it is checked here for the pure src/lib/*-core.ts files only, one file at a time: every core
// file must pass with the flag except the ones in PENDING. A new core file starts strict. When a pending file is fixed,
// take it off the list (the second test fails until you do). Fix with a real check or a fallback that keeps behavior,
// not with `!`. Core files import only other core files, so this program is small and takes a second or two.
const PENDING = new Set([
  "cvss-core.ts", "frameworks-build-core.ts", "grc-mapped-core.ts", "help-core.ts", "integ-catalog-core.ts",
  "integ-cef-core.ts", "integ-core.ts", "integ-formats-core.ts", "integ-parsers-core.ts", "ldap-ber-core.ts",
  "oidc-core.ts", "pki-core.ts", "qr-core.ts", "report-core.ts", "scrm-core.ts", "ssp-docx-core.ts", "stig-core.ts",
  "versions-core.ts", "xml-core.ts",
]);

const LIB = path.join(import.meta.dirname, "../src/lib");

function errorsByFile(): Map<string, string[]> {
  const cfg = ts.getParsedCommandLineOfConfigFile(path.join(import.meta.dirname, "../tsconfig.json"), {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (d) => { throw new Error(ts.flattenDiagnosticMessageText(d.messageText, "\n")); },
  });
  if (!cfg) throw new Error("tsconfig.json could not be read.");
  const roots = fs.readdirSync(LIB).filter((f) => f.endsWith("-core.ts")).map((f) => path.join(LIB, f));
  const program = ts.createProgram(roots, { ...cfg.options, noUncheckedIndexedAccess: true, noEmit: true, incremental: false });
  const out = new Map<string, string[]>();
  for (const d of ts.getPreEmitDiagnostics(program)) {
    if (!d.file || path.dirname(d.file.fileName) !== LIB || !d.file.fileName.endsWith("-core.ts")) continue;
    const name = path.basename(d.file.fileName), line = d.file.getLineAndCharacterOfPosition(d.start ?? 0).line + 1;
    out.set(name, [...(out.get(name) ?? []), `${name}:${line}  ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`]);
  }
  return out;
}

const found = errorsByFile();

test("core files type-check with noUncheckedIndexedAccess (except the pending list)", () => {
  assert.deepEqual([...found].filter(([f]) => !PENDING.has(f)).flatMap(([, e]) => e), []);
});

test("every file on the pending list still needs work (take fixed files off)", () => {
  assert.deepEqual([...PENDING].filter((f) => !found.has(f)), []);
});
