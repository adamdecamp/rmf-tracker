// Module resolution for database-backed tests: lets Node's test runner load the server modules in src/lib.
//  - "server-only" (a build-time guard) becomes an empty module;
//  - "next/headers" and "next/navigation" become stubs (there is no request; calling them is a test error);
//  - "@/…" maps to src/…, and extensionless relative imports try .ts, then index.ts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src");
const STUBS = {
  "server-only": "export {};",
  "next/headers": "const no = (n) => () => { throw new Error(`${n}() has no request in tests`); }; export const cookies = no('cookies'); export const headers = no('headers');",
  "next/navigation": "export const redirect = (u) => { throw Object.assign(new Error(`redirect ${u}`), { digest: 'NEXT_REDIRECT' }); }; export const notFound = () => { throw new Error('notFound'); };",
};

const tryFile = (base) => {
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  return null;
};

export async function resolve(specifier, context, next) {
  if (specifier in STUBS) return { url: `data:text/javascript,${encodeURIComponent(STUBS[specifier])}`, shortCircuit: true };
  if (specifier.startsWith("@/")) {
    const f = tryFile(path.join(SRC, specifier.slice(2)));
    if (f) return { url: pathToFileURL(f).href, shortCircuit: true };
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:") && !path.extname(specifier)) {
    const f = tryFile(path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier));
    if (f) return { url: pathToFileURL(f).href, shortCircuit: true };
  }
  return next(specifier, context);
}
