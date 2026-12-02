// Crawls the app as each account in E2E_DIR/sessions.json, following every link on each page from the dashboard (two
// pages of each kind, so a thousand controls are two visits). Only GET page loads: no /api/ routes, no sign-out, nothing
// that changes data. Fails on a server error, a linked page that doesn't exist, or a session that stops working.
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

const problems = [];
let total = 0;
for (const [who, token] of Object.entries(sessions)) {
  const seen = new Set(["/"]), from = new Map(), per = new Map([[pat("/"), 1]]), queue = ["/"];
  let n = 0;
  const visit = async (p) => {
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
  // Four at a time.
  const worker = async () => { while (queue.length) { const p = queue.shift(); try { await visit(p); } catch (e) { problems.push(`${who}: ${p} failed: ${e.message}`); } } };
  while (queue.length) await Promise.all([worker(), worker(), worker(), worker()]);
  console.log(`  ${who}: ${n} pages`);
  total += n;
}
console.log(`  ${total} pages in all`);
if (problems.length) { console.error(problems.slice(0, 50).join("\n")); process.exit(1); }
