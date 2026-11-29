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

test("a page that edits one record at a time keys its form by the record", () => {
  // Moving from ?edit=1 to ?edit=2 otherwise reuses the form: React stops updating an input's shown value from
  // defaultValue once it has set the value itself, so the fields keep the first record while the hidden id names the
  // second, and saving writes the first record's values over the second.
  const bad = files(SRC).filter((f) => {
    const t = fs.readFileSync(f, "utf8");
    return /\bsp\.edit\b/.test(t) && !/<(?:[A-Z]\w*Form|form)\b[^>]*\bkey=\{[^}]*\.(?:\w+_)?id\b/.test(t);
  }).map((f) => path.relative(SRC, f));
  assert.deepEqual(bad, []);
});

test("every internal link's query parameters are read by the page it opens", () => {
  // The authorization package once asked for the SAR with ?assessment= while the SAR page read only ?a=, so a package
  // built for a chosen assessment held the latest one. Links are found in template text: a literal path, or a path that
  // starts from a variable the same file defines as a literal path (const back = `/systems/...`). A page that hands its
  // search params to a helper or component is taken to read them all.
  const all = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));
  const src = all(SRC), app = path.join(SRC, "app");
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pages = src.filter((f) => /[\\/](page\.tsx|route\.ts)$/.test(f)).map((f) => {
    const rel = path.relative(app, path.dirname(f)).split(path.sep).filter((s) => !/^\(.*\)$/.test(s));
    return { file: f, rel, re: new RegExp("^/" + rel.map((s) => (s.startsWith("[") ? "[^/]+" : esc(s))).join("/") + "$") };
  });
  // Like Next.js, a static segment wins over a dynamic one (/frameworks/ssp over /frameworks/[aid]). Pages that match the
  // same path have the same depth, so the first segment where they differ decides. Directory order differs by file
  // system, so taking the first match would make the target page depend on the OS.
  const dyn = (s: string) => Number(s.startsWith("["));
  const moreStatic = (x: (typeof pages)[number], y: (typeof pages)[number]) => { const i = x.rel.findIndex((s, k) => dyn(s) !== dyn(y.rel[k])); return i >= 0 && dyn(x.rel[i]) < dyn(y.rel[i]); };
  const reads = (f: string) => {
    const t = fs.readFileSync(f, "utf8"), out = new Set<string>();
    for (const m of t.matchAll(/\bsp\??\.([a-zA-Z_]\w*)/g)) out.add(m[1]);
    for (const m of t.matchAll(/\.get\(["']([^"']+)["']\)/g)) out.add(m[1]);
    for (const m of t.matchAll(/\{([^}]*)\}\s*=\s*(?:await\s+)?(?:sp|searchParams)\b/g)) for (const k of m[1].split(",")) out.add(k.split(":")[0].trim());
    if (/\(\s*sp\s*[,)]|sp=\{sp\}|\{\.\.\.sp\}/.test(t.replace(/<Flash sp=\{sp\}/g, ""))) out.add("*");
    return out;
  };
  const bad: string[] = [];
  let checked = 0;
  for (const f of src) {
    const t = fs.readFileSync(f, "utf8");
    const vars: Record<string, string> = {};
    for (const m of t.matchAll(/const (\w+) = `(\/[^`]*)`/g)) vars[m[1]] = m[2];
    for (const m of t.matchAll(/const (\w+) = "(\/[^"]*)"/g)) vars[m[1]] = m[2];
    for (const m of t.matchAll(/(\$\{(\w+)\}|\/)([\w\-/.]*(?:\$\{[\w.]+\}[\w\-/.]*)*)(?:\$\{[^}`]*`)?\?([a-zA-Z_]\w*)=/g)) {
      const base = m[1] === "/" ? "/" : vars[m[2]];
      if (base == null) continue;
      const p = (base + m[3]).replace(/\$\{[^}]+\}/g, "X").replace(/\/+$/, "") || "/";
      const target = pages.filter((pg) => pg.re.test(p)).reduce<(typeof pages)[number] | undefined>((best, pg) => (!best || moreStatic(pg, best) ? pg : best), undefined);
      if (!target) continue;
      checked++;
      const r = reads(target.file);
      if (!r.has("*") && !r.has(m[4]) && !["ok", "err"].includes(m[4])) bad.push(`${path.relative(SRC, f)}: ${p} doesn't read "${m[4]}"`);
    }
  }
  assert.ok(checked > 100, `only ${checked} links found; the pattern no longer matches the code`);
  assert.deepEqual([...new Set(bad)], []);
});

test("no source file holds a stray control character", () => {
  // A regex word boundary written through one escaping layer too many lands as a literal backspace (code 8): the regex
  // still compiles but silently stops matching. Only tab, newline and carriage return belong in source.
  const all = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(d, e.name)) : /\.(tsx?|css|json|md)$/.test(e.name) ? [path.join(d, e.name)] : []));
  const bad = [...all(SRC), ...all(path.join(SRC, "..", "tests")).filter((f) => !f.includes(`${path.sep}fixtures${path.sep}`))].filter((f) =>
    [...fs.readFileSync(f, "utf8")].some((ch) => { const c = ch.charCodeAt(0); return c < 32 && c !== 9 && c !== 10 && c !== 13; })).map((f) => path.relative(SRC, f));
  assert.deepEqual(bad, []);
});
