// Rebuilds the bundled VA Directive 6500 profile in data/profiles from the directive's page on the VA Enterprise
// Policy Hub:
//   node scripts/convert-va-6500.mjs <page.html> data/profiles
// <page.html> is https://department.va.gov/policies/policy/6500-va-enterprise-directive-va-cybersecurity-program-2/
// saved as served. The directive is published as an HTML page, not a PDF: each section is an <h2> (A. Purpose,
// B. Policy, C. Responsibilities …) over nested ordered lists, numbered 1. → a. → i. → A. by the lists' styles.
// The profile keeps Sections B (Policy) and C (Responsibilities), numbered as the page numbers them: B.5.a.i.
// An item with sub-items is a heading over them; an item with none is a requirement. The fourth level (A., B. …) is a
// list within its item, so it stays in that item's text, one per line. A heading that opens with a run-in title
// ("Govern Function. The Govern Function enables …") is split into title and text.
// Checks: every letter and digit of Sections B and C lands in the profile, IDs are unique, and the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { csv } from "./directive-text.mjs";

const COUNTS = { rows: 388, requirements: 340 };
const SECTIONS = { B: "Policy", C: "Responsibilities" };
const [, , file, out] = process.argv;
if (!file || !out) { console.error("Usage: node scripts/convert-va-6500.mjs <page.html> <output folder>"); process.exit(1); }
const html = fs.readFileSync(file, "utf8");
const problems = [];
if (!/VA Enterprise Directive 6500/.test(html) || !/Effective Date:(?:<\/strong>)?(?:\s|&nbsp;)*September 22, 2026/.test(html)) problems.push("This isn't VA Enterprise Directive 6500 of September 22, 2026.");

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&(\w+);/g, (m, e) => ENT[e] ?? m);
const text = (h) => decode(h.replace(/<[^>]+>/g, "")).replace(/[\s ]+/g, " ").trim();
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
const ROMAN = [[10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
const roman = (n) => ROMAN.reduce((s, [v, c]) => { while (n >= v) { s += c; n -= v; } return s; }, "");
// CSS lower-alpha runs a … z, aa, ab …
const alpha = (n) => (n > 26 ? alpha(Math.floor((n - 1) / 26)) : "") + String.fromCharCode(97 + ((n - 1) % 26));
const LABEL = { decimal: String, "lower-alpha": alpha, "lower-roman": roman, "upper-alpha": (n) => alpha(n).toUpperCase() };

// The section's lists as a tree: { label, html (the item's own text), kids }.
function lists(h) {
  const root = { kids: [] }, stack = [];
  let item = root, last = 0;
  const own = (to) => { if (stack.length && item !== root) item.html += h.slice(last, to); };
  for (const m of h.matchAll(/<ol([^>]*)>|<\/ol>|<li[^>]*>|<\/li>/g)) {
    own(m.index); last = m.index + m[0].length;
    if (m[0].startsWith("<ol")) {
      const style = /list-style-type:\s*([\w-]+)/.exec(m[1])?.[1] ?? "decimal";
      if (!LABEL[style]) problems.push(`Unknown list style ${style}.`);
      stack.push({ parent: item, style, n: Number(/start="(\d+)"/.exec(m[1])?.[1] ?? 1) - 1 });
    } else if (m[0] === "</ol>") { item = stack.pop().parent; }
    else if (m[0].startsWith("<li")) {
      const l = stack.at(-1); l.n++;
      const it = { label: LABEL[l.style](l.n), html: "", kids: [], parent: l.parent };
      l.parent.kids.push(it); item = it;
    } else { item = item.parent ?? root; }
  }
  const rest = h.slice(last).replace(/<[^>]+>/g, "").trim();
  if (text(rest)) problems.push(`Text outside the lists: ${text(rest).slice(0, 80)}`);
  return root;
}

const rows = [], seen = new Set();
let got = "", want = "";
const runIn = /^([A-Z][^.:]{2,90}?)\.\s+(?=[A-Z])/;
function emit(it, parentId, depth, sec) {
  const id = `${parentId}.${it.label}`;
  if (seen.has(id)) problems.push(`Duplicate ID ${id}.`);
  seen.add(id);
  let t = text(it.html);
  if (!t) problems.push(`${id} has no text.`);
  const deep = depth >= 3 ? it.kids : [];
  if (depth >= 3) for (const k of it.kids) { if (k.kids.length) problems.push(`${id}.${k.label} has sub-items.`); t += `\n${k.label}. ${text(k.html)}`; }
  if (it.kids.length && !deep.length) {
    let title = "", body = t;
    const m = runIn.exec(t);
    if (m && !/\bmust\b/.test(m[1])) { title = m[1]; body = t.slice(m[0].length); }
    else if (t.length <= 150) { title = t; body = ""; }
    rows.push({ id, parent: parentId, title, text: body, type: "Domain" });
    got += title + body;
    for (const k of it.kids) emit(k, id, depth + 1, sec);
  } else {
    rows.push({ id, parent: parentId, title: "", text: t, type: "Requirement" });
    got += t.replace(/^[A-Z]\. /gm, "");
  }
}

for (const [letter, name] of Object.entries(SECTIONS)) {
  const h2 = new RegExp(`<h2[^>]*>\\s*${letter}\\.(?:\\s|&nbsp;)*${name}\\s*</h2>`).exec(html);
  if (!h2) { problems.push(`Section ${letter}. ${name} not found.`); continue; }
  const end = html.indexOf("<h2", h2.index + h2[0].length);
  const h = html.slice(h2.index + h2[0].length, end);
  want += name + text(h);
  rows.push({ id: letter, parent: "", title: name, text: "", type: "Domain" });
  got += name;
  for (const it of lists(h).kids) emit(it, letter, 1, letter);
}
if (an(got) !== an(want)) {
  const a = an(got), b = an(want);
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  problems.push(`Text check failed at ${i}: profile "${a.slice(i, i + 60)}" vs page "${b.slice(i, i + 60)}".`);
}
const reqs = rows.filter((r) => r.type === "Requirement").length;
if (rows.length !== COUNTS.rows || reqs !== COUNTS.requirements) problems.push(`Counts: ${rows.length} rows, ${reqs} requirements (expected ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "va-6500.csv"), csv(rows));
console.log(`va-6500.csv: ${rows.length} rows, ${reqs} requirements.`);
