// Crawls the app as each account in E2E_DIR/sessions.json, following every link on each page from the dashboard (two
// pages of each kind, so a thousand controls are two visits). Only GET page loads: no /api/ routes, no sign-out, nothing
// that changes data. Fails on a server error, a linked page that doesn't exist, a session that stops working, or the
// accessibility problems a11y() looks for. E2E_DIR/expect.json, if the setup wrote one, names pages an account must load
// and text each must (has) or must not (lacks) contain.
import fs from "node:fs";
import path from "node:path";

const base = process.env.CHECK_URL, E = process.env.E2E_DIR;
const sessions = JSON.parse(fs.readFileSync(path.join(E, "sessions.json"), "utf8"));
const pat = (p) => p.split("?")[0].replace(/\/\d+/g, "/N").replace(/\/[a-z]{2}-\d+(\.\d+)?(\([^/]*\))?/gi, "/C").replace(/\/\d{2}\.\d{2}\.\d{2}/g, "/R")
  + (p.includes("?") ? "?" + [...new URLSearchParams(p.split("?")[1]).keys()].sort().join("&") : "");
const norm = (h) => {
  try {
    const u = new URL(h.replace(/&amp;/g, "&"), base);
    if (u.origin !== new URL(base).origin || /^\/(api|_next)\b/.test(u.pathname) || /logout|sign-?out/i.test(u.pathname + u.search)) return null;
    return u.pathname + u.search;
  } catch { return null; }
};

/**
 * What a screen reader would trip over in a page as served: not exactly one h1, a repeated id, an image without alt
 * text, or a button or link with no name. No parser: the app's markup is regular enough for these. (Form labels are
 * checked in the source by tests/conventions.test.ts.)
 */
function a11y(html) {
  const out = [], body = html.replace(/<script\b[\s\S]*?<\/script>/gi, "").replace(/<template\b[\s\S]*?<\/template>/gi, "");
  const h1 = (body.match(/<h1\b/gi) ?? []).length;
  if (h1 !== 1) out.push(`${h1} h1 headings, not one`);
  const ids = new Map();
  for (const m of body.matchAll(/\sid="([^"]+)"/g)) ids.set(m[1], (ids.get(m[1]) ?? 0) + 1);
  for (const [id, n] of ids) if (n > 1) out.push(`id "${id}" used ${n} times`);
  for (const m of body.matchAll(/<img\b[^>]*>/gi)) if (!/\balt=/.test(m[0])) out.push(`an image without alt text: ${m[0].slice(0, 80)}`);
  const text = (inner) => inner.replace(/<img\b[^>]*\balt="([^"]+)"[^>]*>/gi, " $1 ").replace(/<[^>]+>/g, "").replace(/&[a-z#0-9]+;/gi, "x").trim();
  for (const m of body.matchAll(/<(button|a)\b([^>]*)>([\s\S]*?)<\/(?:button|a)>/gi)) {
    const link = m[1].toLowerCase() === "a";
    if (link && !/\bhref=/.test(m[2])) continue;
    if (!text(m[3]) && !/\baria-label(ledby)?="[^"]+"|\btitle="[^"]+"/.test(m[2])) out.push(`a ${link ? "link" : "button"} with no name: ${m[0].slice(0, 100)}`);
  }
  return out;
}

const problems = [], times = [], retried = [];
// A page over CHECK_SLOW_MS is timed again (CHECK_RETRIES more times, 2 by default) and judged on its fastest load: a page
// that is slow stays slow every time, while a moment's slowness on the machine (a virus scan of a fresh build, another
// process) doesn't fail the check. Each retried page is listed either way.
const RETRIES = Math.max(0, Number(process.env.CHECK_RETRIES ?? 2));
const timeAgain = async (p, token) => {
  const t0 = performance.now();
  const r = await fetch(base + p, { headers: { cookie: `rmf_session=${token}` }, redirect: "manual" });
  await r.text();
  return performance.now() - t0;
};
// A fresh server loads its code on the first request; one warm-up keeps that out of the first page's time.
await fetch(`${base}/`, { headers: { cookie: `rmf_session=${Object.values(sessions)[0]}` } }).then((r) => r.text()).catch(() => {});
let total = 0;
const expectFile = path.join(E, "expect.json");
const expects = fs.existsSync(expectFile) ? JSON.parse(fs.readFileSync(expectFile, "utf8")) : [];
const text = (html) => html.replace(/<[^>]*>/g, "").replace(/&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
// CHECK_WHO limits the accounts (comma-separated); CHECK_WORKERS the pages loaded at once (one gives clean timings);
// CHECK_SLOW_MS fails a page slower than that, CHECK_SHOW how many problems to list.
const only = process.env.CHECK_WHO?.split(",").map((x) => x.trim()).filter(Boolean);
const WORKERS = Math.max(1, Number(process.env.CHECK_WORKERS || 4)), SLOW = Number(process.env.CHECK_SLOW_MS || 0);
for (const [who, token] of Object.entries(sessions).filter(([w]) => !only?.length || only.includes(w))) {
  const seen = new Set(["/"]), from = new Map(), per = new Map([[pat("/"), 1]]), queue = ["/"];
  const mine = expects.filter((x) => x.who === who), checked = new Set();
  for (const x of mine) if (!seen.has(x.path)) { seen.add(x.path); from.set(x.path, "expect.json"); queue.push(x.path); }
  let n = 0;
  const visit = async (p) => {
    const t0 = performance.now();
    const r = await fetch(base + p, { headers: { cookie: `rmf_session=${token}` }, redirect: "manual" });
    n++;
    const loc = r.headers.get("location") ?? "";
    if (r.status >= 300 && r.status < 400) {
      if (/\/login/.test(loc)) problems.push(`${who}: ${p} sent to sign-in`);
      else { const q = norm(loc); if (q && !seen.has(q)) { seen.add(q); queue.push(q); } }
      return;
    }
    if (r.status >= 500) { problems.push(`${who}: ${p} answered ${r.status}`); return; }
    if (r.status === 404) { problems.push(`${who}: ${p} is linked from ${from.get(p) ?? "?"} but doesn't exist (404)`); return; }
    if (!(r.headers.get("content-type") ?? "").includes("html")) return;
    const html = await r.text();
    let ms = performance.now() - t0;
    if (SLOW && ms > SLOW && RETRIES) {
      const tries = [ms];
      while (tries.length <= RETRIES && Math.min(...tries) > SLOW) tries.push(await timeAgain(p, token));
      ms = Math.min(...tries);
      retried.push(`${who}: ${p} ${tries.map((t) => Math.round(t)).join(", ")} ms`);
    }
    times.push([ms, `${who}: ${p}`, html.length]);
    if (SLOW && ms > SLOW) problems.push(`${who}: ${p} took ${Math.round(ms)} ms at best (limit ${SLOW})`);
    for (const x of a11y(html)) problems.push(`${who}: ${p}: ${x}`);
    for (const x of mine.filter((e) => e.path === p)) {
      const t = text(html);
      checked.add(p);
      for (const s of x.has ?? []) if (!t.includes(s)) problems.push(`${who}: ${p} doesn't show "${s}"`);
      for (const s of x.lacks ?? []) if (t.includes(s)) problems.push(`${who}: ${p} shows "${s}", which it shouldn't`);
    }
    for (const m of html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
      const q = norm(m[1]);
      if (!q || seen.has(q)) continue;
      seen.add(q); from.set(q, p);
      const k = pat(q), c = per.get(k) ?? 0;
      if (c >= 2) continue;
      per.set(k, c + 1);
      queue.push(q);
    }
  };
  const worker = async () => { while (queue.length) { const p = queue.shift(); try { await visit(p); } catch (e) { problems.push(`${who}: ${p} failed: ${e.message}`); } } };
  while (queue.length) await Promise.all(Array.from({ length: WORKERS }, worker));
  for (const x of mine) if (!checked.has(x.path)) problems.push(`${who}: ${x.path} (from expect.json) didn't load as a page`);
  console.log(`  ${who}: ${n} pages`);
  total += n;
}
console.log(`  ${total} pages in all`);
console.log(`  largest: ${[...times].sort((a, b) => b[2] - a[2]).slice(0, 5).map(([, p, n]) => `${p} ${Math.round(n / 1024)} KB`).join("; ")}`);
times.sort((a, b) => b[0] - a[0]);
if (retried.length) console.log(`  timed again (over ${SLOW} ms the first time): ${retried.join("; ")}`);
console.log(`  slowest: ${times.slice(0, Number(process.env.CHECK_SLOWEST || 5)).map(([ms, p]) => `${p} ${Math.round(ms)} ms`).join("; ")}`);
if (problems.length) { console.error(problems.slice(0, Number(process.env.CHECK_SHOW || 50)).join("\n")); console.error(`  ${problems.length} problem(s)`); process.exit(1); }
