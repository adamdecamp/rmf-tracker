// Rebuilds the bundled CMS IS2P2 profile in data/profiles from the policy's page on the CMS Information Security and
// Privacy Program site:
//   node scripts/convert-cms-is2p2.mjs <page.html> data/profiles
// <page.html> is https://security.cms.gov/policy-guidance/cms-information-systems-security-and-privacy-policy-is2p2
// saved as served. CMS publishes the IS2P2 as that web page. Its policy statements carry their own IDs (AC-1,
// AC-1.1, CMS-RMF-1.2 …) in the sections "Integrated Information Security and Privacy Policies", "Program Specific
// Requirements" and "Security and Privacy Control Families". The profile is those statements, under one heading per
// policy area (Access Control (AC), Risk Management Framework (CMS-RMF) …, ID'd by the area's own prefix).
// A statement with statements under it is a heading over them; one with none is a requirement. Text without an ID
// stays with a statement: a lead-in that ends in a colon ("The Program must:") with the statement the IDs after it
// sit under, and any other paragraph or list item with the statement before it, one per line. An area's own text
// before its first statement is the heading's text. An ID run into the text before it ("… site. CP-1.3.2 Alternate
// storage sites:") starts its statement there.
// The roles, the program summary and the areas with no statements (CMS Tailored Policies, Enterprise Level Control
// Packages) are left out.
// Checks: each ID is the next at its level or the first below the one before it, every letter and digit of the
// areas lands in the profile once, and the counts below. IDs are kept as the page writes them (PT-1-1-1).
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { csv } from "./directive-text.mjs";

const COUNTS = { areas: 27, rows: 366, requirements: 264 };
const SECTIONS = ["Integrated Information Security and Privacy Policies", "Program Specific Requirements", "Security and Privacy Control Families"];
const [, , file, out] = process.argv;
if (!file || !out) { console.error("Usage: node scripts/convert-cms-is2p2.mjs <page.html> <output folder>"); process.exit(1); }
const html = fs.readFileSync(file, "utf8");
const problems = [];
if (!/<title>CMS Information Systems Security &amp; Privacy Policy \(IS2P2\)/.test(html) || !/Last Reviewed:(?:\s|<[^>]+>)*7\/2\/2026/.test(html)) problems.push("This isn't the IS2P2 page last reviewed 7/2/2026.");

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&(\w+);/g, (m, e) => ENT[e] ?? m);
const text = (h) => decode(h.replace(/<br\s*\/?>/g, " ").replace(/<[^>]+>/g, "")).replace(/[​]/g, "").replace(/[\s ]+/g, " ").trim();
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

// The policy areas: each <h3> in the three sections, with its paragraphs and list items in order.
const areas = [];
for (const [i, name] of SECTIONS.entries()) {
  const h2 = new RegExp(`<h2[^>]*>\\s*${name}\\s*</h2>`).exec(html);
  if (!h2) { problems.push(`Section "${name}" not found.`); continue; }
  const end = i < SECTIONS.length - 1 ? html.indexOf(`>${SECTIONS[i + 1]}<`, h2.index) : html.indexOf("<h2", h2.index + h2[0].length);
  for (const part of html.slice(h2.index + h2[0].length, end).split(/(?=<h3)/).slice(1)) {
    const title = text(/<h3[^>]*>(.*?)<\/h3>/s.exec(part)[1]);
    const blocks = [...part.matchAll(/<p[^>]*>(.*?)<\/p>|<li[^>]*>(.*?)<\/li>/gs)].map((m) => ({ li: m[2] !== undefined, t: text(m[1] ?? m[2]) })).filter((b) => b.t);
    areas.push({ title, blocks });
  }
}

const ID = /^((?:CMS-)?[A-Z]{2,5})-(\d+(?:\.\d+)*)$/;
const num = (id) => ID.exec(id)[2].split(".").map(Number);
// The IDs that may come next after `cur` (none yet: the area's first): its first child, or the next sibling of it or
// of one of the IDs it sits under.
const nextIds = (prefix, cur) => {
  if (!cur) return [`${prefix}-1`];
  const n = num(cur), ids = [`${prefix}-${[...n, 1].join(".")}`];
  for (let k = n.length; k >= 1; k--) ids.push(`${prefix}-${[...n.slice(0, k - 1), n[k - 1] + 1].join(".")}`);
  return ids;
};
// IDs are matched with either separator between their numbers: the PT area writes PT-1-1-1 (and PT-1-1.4), and
// keeps those IDs as written.
const pat = (id) => { const [, p, n] = ID.exec(id); return `${p}-${n.replace(/\./g, "[.-]")}`; };

const rows = [];
let got = [], want = [];
for (const area of areas) {
  const first = area.blocks.map((b) => /^((?:CMS-)?[A-Z]{2,5})-1\b/.exec(b.t)?.[1]).find(Boolean);
  if (!first) { if (!/^(CMS Tailored Policies|Enterprise Level Control Packages)$/.test(area.title)) problems.push(`No statements under ${area.title}.`); continue; }
  const code = /\(([A-Z-]+)\)$/.exec(area.title)?.[1];
  if (code && code !== first) problems.push(`${area.title}: statements start ${first}-1.`);
  const prefix = first;
  // Units: each block split where an expected ID starts.
  const units = [];
  let cur = null;
  for (const b of area.blocks) {
    want.push(an(b.t));
    let t = b.t;
    for (;;) {
      const at = nextIds(prefix, cur).map((id) => ({ id, m: new RegExp(`(?:^|\\s)(${pat(id)})(?=\\s|$)`).exec(t) })).filter((x) => x.m).sort((a, c) => a.m.index - c.m.index)[0];
      if (!at) { if (t) units.push({ li: b.li, t }); break; }
      const before = t.slice(0, at.m.index).trim();
      if (before) units.push({ li: b.li, t: before });
      t = t.slice(at.m.index + at.m[0].length).trim();
      cur = at.id;
      units.push({ id: at.id, written: at.m[1], t: "" });
      // The statement's text is what follows its ID, up to the next ID found.
      const next = nextIds(prefix, cur).map((id) => new RegExp(`\\s${pat(id)}(?=\\s|$)`).exec(t)?.index).filter((x) => x !== undefined);
      const stop = next.length ? Math.min(...next) : t.length;
      units.at(-1).t = t.slice(0, stop).trim();
      t = t.slice(stop).trim();
    }
  }
  // Statements and where the other text goes.
  const stmts = new Map(), intro = [];
  const parentOf = (id) => { const n = num(id); return n.length === 1 ? prefix : `${prefix}-${n.slice(0, -1).join(".")}`; };
  let last = null;
  for (const [i, u] of units.entries()) {
    if (u.id) { stmts.set(u.id, { id: u.id, written: u.written, lines: [u.t], kids: 0 }); last = u.id; continue; }
    const nextId = units[i + 1]?.id;
    const home = !u.li && /:$/.test(u.t) && nextId ? parentOf(nextId) : last;
    if (!home || home === prefix) intro.push(u.t);
    else stmts.get(home).lines.push(u.t);
  }
  for (const s of stmts.values()) { const p = parentOf(s.id); if (p !== prefix) { if (!stmts.has(p)) problems.push(`${s.id}: no ${p}.`); else stmts.get(p).kids++; } }
  rows.push({ id: prefix, parent: "", title: area.title, text: intro.join("\n"), type: "Domain" });
  got.push(an(area.title), ...intro.map(an));
  for (const s of stmts.values()) {
    const p = parentOf(s.id);
    rows.push({ id: s.written, parent: p === prefix ? p : stmts.get(p).written, title: "", text: s.lines.filter(Boolean).join("\n"), type: s.kids ? "Domain" : "Requirement" });
    got.push(an(s.written), ...s.lines.map(an));
  }
  want.push(an(area.title));
}
// Every letter and digit, once: compare as sorted characters, since lead-ins move to the statement they introduce.
const sorted = (a) => [...a.join("")].sort().join("");
if (sorted(got) !== sorted(want)) problems.push(`Text check failed: ${sorted(got).length} characters in the profile, ${sorted(want).length} on the page.`);
// The page numbers two PT statements twice (PT-1-1-5, PT-1-2). IDs must be unique, so the second of each stays in
// the text of the first, as its own line. Any other ID left at the start of a line is an error.
const REPEATED = ["PT-1-1-5", "PT-1-2"];
const left = rows.flatMap((r) => [...r.text.matchAll(/(?:^|\n)((?:CMS-)?[A-Z]{2,5}-\d+(?:[.-]\d+)*) /g)].map((m) => m[1]));
if (left.join() !== REPEATED.join() || left.some((id, i) => !rows.find((r) => r.id === id)?.text.includes(`\n${id} `))) problems.push(`IDs left in text: ${left.join(", ")}.`);
const ids = new Set();
for (const r of rows) { if (ids.has(r.id)) problems.push(`Duplicate ID ${r.id}.`); ids.add(r.id); }
const top = rows.filter((r) => !r.parent).length, reqs = rows.filter((r) => r.type === "Requirement").length;
if (top !== COUNTS.areas || rows.length !== COUNTS.rows || reqs !== COUNTS.requirements) problems.push(`Counts: ${top} areas, ${rows.length} rows, ${reqs} requirements (expected ${COUNTS.areas}, ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "cms-is2p2.csv"), csv(rows));
console.log(`cms-is2p2.csv: ${top} areas, ${rows.length} rows, ${reqs} requirements.`);
