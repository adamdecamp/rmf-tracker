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
    // sys(r, "/tail") links in spill-core.ts are under /systems/{id}: read them there, not as top-level paths.
    const t = fs.readFileSync(f, "utf8").replace(/\bsys\(\w+, ([`"])\//g, (_, q) => `${q}/systems/\${id}/`);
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

test("every CSV export has a case, a package title and a Reports tab link", () => {
  // Hand-kept lists drift: the reminder digest once left out two kinds of reminder because its list did.
  const ex = fs.readFileSync(path.join(SRC, "lib", "exports.ts"), "utf8");
  const list: string[] = JSON.parse(/export const CSV_EXPORTS = (\[[^\]]+\])/.exec(ex)![1]);
  const cases = [...ex.matchAll(/case "([\w.-]+\.csv)"/g)].map((m) => m[1]);
  const pkg = fs.readFileSync(path.join(SRC, "app", "api", "systems", "[id]", "package", "route.ts"), "utf8");
  const titles = [...pkg.matchAll(/"([\w.-]+\.csv)":/g)].map((m) => m[1]);
  const rep = fs.readFileSync(path.join(SRC, "app", "(app)", "systems", "[id]", "reports", "page.tsx"), "utf8");
  const links = [...rep.matchAll(/export\/([\w.-]+\.csv)/g)].map((m) => m[1]);
  const missing = (a: string[], b: string[]) => a.filter((x) => !b.includes(x));
  assert.deepEqual({ noCase: missing(list, cases), unlisted: missing(cases, list), noTitle: missing(list, titles), noLink: missing(list, links) }, { noCase: [], unlisted: [], noTitle: [], noLink: [] });
});

test("every /api/v1 route is in the README's API table", () => {
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name === "route.ts" ? [path.join(d, e.name)] : []));
  const norm = (s: string) => s.replace(/\{[^}]+\}|\[[^\]]+\]/g, "{}");
  const routes = walk(path.join(SRC, "app", "api", "v1")).flatMap((f) => {
    const p = "/" + path.relative(path.join(SRC, "app"), path.dirname(f)).split(path.sep).join("/");
    return [...fs.readFileSync(f, "utf8").matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => `${m[1]} ${norm(p)}`);
  });
  const readme = fs.readFileSync(path.join(SRC, "..", "README.md"), "utf8");
  const documented = new Set([...readme.matchAll(/\| `(GET|POST|PUT|PATCH|DELETE) (\/api\/v1[^`?\s[]*)/g)].map((m) => `${m[1]} ${norm(m[2])}`));
  assert.ok(routes.length > 20, `only ${routes.length} routes found`);
  assert.deepEqual(routes.filter((r) => !documented.has(r)), []);
});

test("every server action writes an audit entry, directly or in a function it calls (AU-2, AU-12)", () => {
  // Actions that change nothing worth auditing: hiding the previous sign-in notice for this session.
  const exempt = new Set(["dismissLoginNotice"]);
  const t = fs.readFileSync(path.join(SRC, "app", "actions.ts"), "utf8");
  const alias: Record<string, { name: string; file: string }> = {};
  for (const m of t.matchAll(/import \{([^}]*)\} from "@\/lib\/([^"]+)"/g))
    for (const part of m[1].split(",")) { const bits = part.trim().split(/\s+as\s+/); if (!bits[0] || bits[0].startsWith("type ")) continue; alias[(bits[1] ?? bits[0]).trim()] = { name: bits[0].trim(), file: m[2] }; }
  const lib = (f: string) => { const p = path.join(SRC, "lib", `${f}.ts`); return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : ""; };
  const bodyOf = (code: string, name: string) => {
    const i = code.search(new RegExp(`export (async )?function ${name}\\b`)); if (i < 0) return null;
    const j = code.slice(i + 10).search(/\n(export |function )/);
    return code.slice(i, j < 0 ? undefined : i + 10 + j);
  };
  const localCode = t.replace(/\n(async )?function /g, "\nexport $1function ");
  // Follow calls a few levels deep: an action may call a helper that calls the function that audits.
  const audits = (code: string, depth: number, seen: Set<string>): boolean => {
    if (/\baudit\(/.test(code)) return true;
    if (!depth) return false;
    for (const c of new Set([...code.matchAll(/\b([a-zA-Z]+)\(/g)].map((m) => m[1]))) {
      if (seen.has(c)) continue; seen.add(c);
      const b = alias[c] ? bodyOf(lib(alias[c].file), alias[c].name) : bodyOf(localCode, c);
      if (b && audits(b, depth - 1, seen)) return true;
      // A library function may call others in its own file.
      if (alias[c] && b) { const file = lib(alias[c].file); for (const d of new Set([...b.matchAll(/\b([a-zA-Z]+)\(/g)].map((m) => m[1]))) { const db = bodyOf(file, d); if (db && /\baudit\(/.test(db)) return true; } }
    }
    return false;
  };
  const missing = t.split(/\nexport async function /).slice(1)
    .map((p) => ({ name: p.match(/^(\w+)/)![1], body: p.split(/\n(?:export |\/\* -{5})/)[0] }))
    .filter((a) => !exempt.has(a.name) && !audits(a.body, 2, new Set()))
    .map((a) => a.name);
  assert.deepEqual(missing, [], "these actions change data without an audit entry");
});

test("a page inside a system has no h1 of its own: the system's layout heading is the page's one h1 (WCAG 1.3.1)", () => {
  const dir = path.join(SRC, "app", "(app)", "systems", "[id]");
  const extra = files(dir).filter((f) => path.basename(f) !== "layout.tsx" && /<h1\b/.test(fs.readFileSync(f, "utf8"))).map((f) => path.relative(SRC, f));
  assert.deepEqual(extra, [], 'use <h2 className="doc-title"> for the page\'s own title');
});

test("every form control has an accessible name (WCAG 1.3.1, 4.1.2)", () => {
  const bare: string[] = [];
  for (const f of files(SRC).filter((x) => x.endsWith(".tsx") && path.basename(x) !== "ui.tsx")) {
    const t = fs.readFileSync(f, "utf8");
    for (const m of t.matchAll(/<(input|select|textarea|KeyedSelect|Select)\b([^>]*?)\/?>/gs)) {
      const attrs = m[2];
      if (/type=["'](hidden|submit|button|reset|image)["']/.test(attrs) || /aria-label(ledby)?=|\btitle=/.test(attrs)) continue;
      // Inside a <label> or <Field> that is still open at this point.
      const before = t.slice(0, m.index);
      const open = (before.match(/<label\b|<Field\b/g) ?? []).length, close = (before.match(/<\/label>|<\/Field>/g) ?? []).length;
      if (open > close) continue;
      const id = attrs.match(/\bid=["{]([^"}]+)/)?.[1];
      if (id && t.includes(`htmlFor="${id}"`)) continue;
      bare.push(`${path.relative(SRC, f)}:${before.split("\n").length} <${m[1]}`);
    }
  }
  assert.deepEqual(bare, [], "give these a <label>, a <Field> or an aria-label");
});

test("every table header cell has a scope (col in a header row, row at the start of a body row)", () => {
  const bare: string[] = [];
  for (const f of files(SRC).filter((x) => x.endsWith(".tsx"))) {
    const t = fs.readFileSync(f, "utf8");
    for (const m of t.matchAll(/<th(?=[\s>])([^>]*)>/g)) if (!/\bscope=/.test(m[1])) bare.push(`${path.relative(SRC, f)}:${t.slice(0, m.index).split("\n").length}`);
  }
  assert.deepEqual(bare, []);
});

test("every CSV download carries the classification banner", () => {
  const api = path.join(SRC, "app", "api");
  const routes: string[] = [];
  const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name === "route.ts") routes.push(p); } };
  walk(api);
  const unmarked = routes.filter((f) => { const t = fs.readFileSync(f, "utf8"); return t.includes("text/csv") && !/bannerCsv\(|classification_banner/.test(t); }).map((f) => path.relative(SRC, f));
  assert.deepEqual(unmarked, [], "wrap the body in bannerCsv(getSetting(\"classification_banner\") || \"\", …)");
});

test("no regular expression has lost a backslash (a bare s, d or w where \\s, \\d or \\w was meant)", async () => {
  // A lost backslash turns /[.\s]+$/ into /[.s]+$/ (which strips a trailing letter "s") and /[\s,]+/ into /[s,]+/ (which splits
  // host names on "s"); both shipped once. Every regex literal in src and tests is read with TypeScript's own parser.
  const ts = (await import("typescript")).default;
  const all = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));
  const classes = (body: string) => {
    const out: string[] = [];
    for (let i = 0; i < body.length; i++) {
      if (body[i] === "\\") { i++; continue; }
      if (body[i] !== "[") continue;
      let j = i + 1, c = "";
      while (j < body.length && body[j] !== "]") { if (body[j] === "\\") { c += body[j] + body[j + 1]; j += 2; continue; } c += body[j++]; }
      out.push(c); i = j;
    }
    return out;
  };
  const loneLetter = (c: string) => /(^|[^a-zA-Z])[sdwSDW]([^a-zA-Z]|$)/.test(c.replace(/\\./g, " ").replace(/[a-zA-Z]-[a-zA-Z]/g, " "));
  const suspicious = (body: string) => classes(body).some(loneLetter) || /(^|[^\\a-zA-Z])[dsw][+*?{]/.test(body.replace(/\[[^\]]*\]/g, "[]"));
  const found: string[] = [];
  for (const f of [...all(SRC), ...all(path.join(SRC, "..", "tests"))]) {
    const sf = ts.createSourceFile(f, fs.readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (n: import("typescript").Node) => {
      if (n.kind === ts.SyntaxKind.RegularExpressionLiteral) {
        const t = n.getText(sf), body = t.slice(1, t.lastIndexOf("/"));
        if (suspicious(body)) found.push(`${path.relative(SRC, f)}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1} ${t}`);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  assert.deepEqual(found, []);
});

test("no JSX shows a numeric flag with && (it renders a stray 0 when the flag is 0)", () => {
  // users.is_admin is a SQLite integer: {u.is_admin && <X/>} printed "0" on Approvals, Integrations and other pages for
  // everyone who isn't an administrator. Write {!!u.is_admin && ...} or a comparison instead.
  const bad: string[] = [];
  for (const f of files(SRC)) {
    const t = fs.readFileSync(f, "utf8");
    for (const m of t.matchAll(/(?<![!\w.])\b\w+\.is_admin\s*&&/g)) bad.push(`${path.relative(SRC, f)}:${t.slice(0, m.index).split("\n").length}`);
  }
  assert.deepEqual(bad, []);
});

test("membership in a fixed list uses isOneOf, not a widening cast before .includes", () => {
  // (LIST as readonly string[]).includes(v) hides the list's type and leaves v a plain string; isOneOf in
  // src/lib/guards-core.ts needs no cast and narrows v to the list's members.
  const all = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));
  const bad: string[] = [];
  for (const f of all(SRC)) {
    const t = fs.readFileSync(f, "utf8");
    for (const m of t.matchAll(/as readonly string\[\]\)\.includes\(/g)) bad.push(`${path.relative(SRC, f)}:${t.slice(0, m.index).split("\n").length}`);
  }
  assert.deepEqual(bad, []);
});
