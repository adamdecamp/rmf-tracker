// Rebuilds the bundled FBI CJIS Security Policy profile in data/profiles from the FBI's Requirements Companion Document:
//   node scripts/convert-cjis.mjs RequirementCompanionDoc_v6-1.pdf data/profiles
// The source is the "Requirements Companion Document to the FBI CJIS Security Policy Version 6.1" (06/25/2026), prepared
// by the FBI CJIS Information Security Officer. It lists every shall statement of the CJIS Security Policy (CJISSECPOL)
// 6.1 in one table: Ver 6.0 Location, Ver 6.1 Location, Title, Shall Statement / Requirement, Audit / Sanction Date,
// Priority, and the cloud matrix (Agency Responsibility by Cloud Model: IaaS, PaaS, SaaS).
// le.fbi.gov refuses downloads from the cloud environment this was built in, so the user supplied the PDF.
//
// The profile has one heading per policy section band of the table ("CJIS Security Policy: Access Control (AC)"), keyed
// by its family digraph, or for the numbered bands by their numbers as printed (1-4, 5-1, 5-20), and one requirement per
// Ver 6.1 Location (3.2.2(1), AC-2, AC-17(1)), with the IDs as printed. A requirement's title is its Title cell; its text
// is its shall statements, one per row of the table, in order. The rows' other cells follow as labeled lines (Audit /
// Sanction Date, Priority, IaaS, PaaS, SaaS) after each run of rows that share their values: once at the end when all
// of a location's rows do. A Ver 6.0 Location that differs from the 6.1 one is given as a line too.
//
// pdftotext -layout can't keep this table's rows apart (cells are centered vertically in rows of different heights), so
// this reads the words' positions (pdftotext -bbox) and the table's ruling lines, which pdftocairo -svg draws as thin
// filled rectangles: a rule across the Shall Statement column ends a row, and a rule across the location columns ends a
// location.
// Checks: the first page names version 6.1 of 06/25/2026; every page's column rules are where the table's columns are;
// every word of the table lands in a cell; each location's ID is the same in every band it spans (a location that runs
// onto the next page is printed again there); no location comes twice; the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { csv } from "./directive-text.mjs";

const COUNTS = { rows: 348, requirements: 327 };
// The document prints two rows over each other once: on page 4, under 3.2.2(3), the row "3. External System Services
// of Criminal Justice Functions: Responsibility for the" is ruled one line high, and its next two lines ("management and
// control of security requirements for information systems which process," and "CJI;") are printed on top of the rows
// below it, a point above the baselines of "a. Set and enforce standards for the selection, supervision, and
// termination of access to" and "b. …". The overprinted lines are told apart by their baselines and go back to their
// row; "CJI;" is on the overprinted line's baseline, so it goes with item 3, and item a. ends "access to", as printed.
const OVERPRINT = [{ page: 4, row: "3. External System Services", ys: [487, 497.8], words: 12 }];
// Pages where a location band has no ID of its own (see below).
const CARRIED = [15, 25, 43];
const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-cjis.mjs <Requirements Companion Document 6.1 PDF> <output folder>"); process.exit(1); }
const problems = [];
const first = execFileSync("pdftotext", ["-l", "1", "-layout", pdf, "-"]).toString("utf8").replace(/\s+/g, " ");
if (!/Requirements Companion Document to the FBI CJIS Security Policy Version 6\.1 06\/25\/2026/.test(first)) problems.push("This isn't the Requirements Companion Document for CJISSECPOL 6.1 of 06/25/2026.");

// The table's column edges (PDF points from the left), as ruled on every page.
const EDGES = [18.4, 88.0, 157.5, 273.6, 552.6, 599.3, 646.0, 685.7, 730.6, 772.2];
const COLS = ["v60", "v61", "title", "text", "audit", "priority", "iaas", "paas", "saas"];
const ent = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");

const html = execFileSync("pdftotext", ["-bbox", pdf, "-"], { maxBuffer: 1 << 28 }).toString("utf8");
const pages = html.split("<page ").slice(1).map((pg) => [...pg.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
  .map((m) => ({ x: +m[1], y: +m[2], x2: +m[3], y2: +m[4], t: ent(m[5]) })));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cjis-"));

/** The page's ruling lines: black filled rectangles under 1.5 points thick, as { h, a, b, at } (h: horizontal; a to b
 * along the line, at across it). */
function rules(n) {
  const f = path.join(tmp, `p${n}.svg`);
  execFileSync("pdftocairo", ["-svg", "-f", String(n), "-l", String(n), pdf, f]);
  const svg = fs.readFileSync(f, "utf8");
  const out = [];
  for (const m of svg.slice(svg.indexOf("</defs>")).matchAll(/<path fill-rule="evenodd" fill="rgb\(0%, 0%, 0%\)" fill-opacity="1" d="M ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+) Z/g)) {
    const xs = [m[1], m[3], m[5], m[7]].map(Number), ys = [m[2], m[4], m[6], m[8]].map(Number);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    if (Math.min(w, h) > 1.5) continue;
    out.push(w > h ? { h: true, a: Math.min(...xs), b: Math.max(...xs), at: (Math.min(...ys) + Math.max(...ys)) / 2 } : { h: false, a: Math.min(...ys), b: Math.max(...ys), at: (Math.min(...xs) + Math.max(...xs)) / 2 });
  }
  return out;
}

/** A cell's words as text: lines by baseline, top to bottom, joined with line breaks (made spaces where it's used). */
function cellText(ws) {
  const lines = [];
  for (const w of [...ws].sort((a, b) => a.y2 - b.y2 || a.x - b.x)) {
    const l = lines.find((l) => Math.abs(l.y2 - w.y2) < 2.5);
    if (l) l.words.push(w); else lines.push({ y2: w.y2, words: [w] });
  }
  // A line that ends in a hyphen breaks a hyphenated word ("re-" | "certification"), unless the next line starts with
  // "and" or "or" ("security- and privacy-related"); the line break is kept as "\n" otherwise.
  return lines.map((l) => l.words.sort((a, b) => a.x - b.x).map((w) => w.t).join(" ")).join("\n").replace(/(?<=\w-)\n(?!(?:and|or)\b)/g, "");
}

const bands = []; // { page, kind: "section" | "row", loc: { page, i }, cells }
for (let n = 4; n <= pages.length; n++) {
  const ws = pages[n - 1], rs = rules(n);
  const iaas = ws.find((w) => w.t === "IaaS");
  if (!iaas) { if (ws.some((w) => /\S/.test(w.t))) problems.push(`Page ${n}: no table header.`); continue; }
  // Column edges: the vertical rules under the header.
  const xs = [...new Set(rs.filter((r) => !r.h && r.b - r.a > 50).map((r) => Math.round(r.at * 10) / 10))].sort((a, b) => a - b);
  for (const e of EDGES) if (!xs.some((x) => Math.abs(x - e) < 1.2)) problems.push(`Page ${n}: no column rule at ${e}.`);
  const hs = rs.filter((r) => r.h);
  const top = Math.min(...hs.filter((r) => r.at > iaas.y2 && r.a < 30 && r.b > 760).map((r) => r.at));
  const across = (x1, x2) => hs.filter((r) => r.at >= top - 0.5 && r.a <= x1 && r.b >= x2).map((r) => r.at).sort((a, b) => a - b);
  const rowRules = across(EDGES[3] + 3, EDGES[4] - 3), locRules = across(EDGES[1] + 3, EDGES[2] - 3);
  const foot = ws.find((w, i) => w.t === "Page" && ws[i + 2]?.t === "of");
  const inBody = ws.filter((w) => (w.y + w.y2) / 2 > top && (!foot || w.y < foot.y - 1));
  // A location cut by a page break has its ID printed where the cell would be centered if it were whole: in the
  // header band at the top of the next page, or past the table's last rule at the foot of the page before. Those
  // IDs go to the page's first or last location band.
  const HEADER = /^(?:Ver|6\.[01]|Location|and|New|Requirement)$/;
  const strays = ws.filter((w) => (w.x + w.x2) / 2 < EDGES[2] && !HEADER.test(w.t) && (w.y + w.y2) / 2 > iaas.y - 20
    && ((w.y + w.y2) / 2 <= top || (w.y + w.y2) / 2 >= Math.max(...hs.map((r) => r.at)) - 1));
  const used = new Set();
  const locIndex = (y) => locRules.findIndex((r, i) => y > r && y < (locRules[i + 1] ?? Infinity));
  for (let i = 0; i + 1 < rowRules.length; i++) {
    const y1 = rowRules[i], y2 = rowRules[i + 1];
    const mine = inBody.filter((w) => { const c = (w.y + w.y2) / 2; return c > y1 && c < y2; });
    if (!mine.length) continue;
    // A section band is one cell across the table: no column rule crosses it.
    const crossed = rs.some((r) => !r.h && Math.abs(r.at - EDGES[3]) < 1.2 && r.a < y1 + 1 && r.b > y2 - 1);
    mine.forEach((w) => used.add(w));
    if (!crossed) { bands.push({ page: n, kind: "section", text: cellText(mine).replace(/\n/g, " ") }); continue; }
    const cells = {};
    for (const [k, name] of COLS.entries()) {
      const ins = mine.filter((w) => { const c = (w.x + w.x2) / 2; return c > EDGES[k] && c < EDGES[k + 1]; });
      for (const w of ins) if (w.x < EDGES[k] - 1 || w.x2 > EDGES[k + 1] + 1) problems.push(`Page ${n}: "${w.t}" crosses a column rule.`);
      cells[name] = ins;
    }
    // The location cells span rows: read them from the location band.
    const li = locIndex((y1 + y2) / 2);
    bands.push({ page: n, kind: "row", loc: `${n}:${li}`, y1, words: cells });
  }
  // A statement can run past the table's last rule (page 70: "… is provided in Appendix" | "D.2."): those words go on
  // in the page's last row.
  const end = rowRules.at(-1), lastRow = bands.findLast((b) => b.page === n && b.kind === "row");
  for (const w of inBody) if (!used.has(w) && (w.y + w.y2) / 2 > end && (w.x + w.x2) / 2 > EDGES[3] && (w.x + w.x2) / 2 < EDGES[4] && lastRow) { lastRow.words.text.push(w); used.add(w); }
  // Overprinted lines: words moved to the row whose text they go on (see OVERPRINT).
  for (const o of OVERPRINT.filter((o) => o.page === n)) {
    const to = bands.find((b) => b.page === n && b.words && cellText(b.words.text).startsWith(o.row));
    const moved = bands.filter((b) => b.page === n && b.words && b !== to).flatMap((b) => {
      const ws = b.words.text.filter((w) => o.ys.includes(w.y));
      b.words.text = b.words.text.filter((w) => !ws.includes(w));
      return ws;
    });
    if (!to || moved.length !== o.words) problems.push(`Page ${n}: the overprinted lines weren't found (${moved.length} words).`);
    else to.words.text.push(...moved);
  }
  for (const b of bands) if (b.page === n && b.words) b.cells = Object.fromEntries(COLS.filter((c) => !["v60", "v61"].includes(c)).map((c) => [c, cellText(b.words[c])]));
  // Location IDs: the words of the location columns, per location band.
  for (let li = 0; li + 1 < locRules.length; li++) {
    const y1 = locRules[li], y2 = locRules[li + 1];
    const mine = inBody.filter((w) => { const c = (w.y + w.y2) / 2, x = (w.x + w.x2) / 2; return c > y1 && c < y2 && x < EDGES[2]; });
    for (const w of strays) if ((w.y + w.y2) / 2 <= top ? li === 0 : li === locRules.length - 2) mine.push(w);
    mine.forEach((w) => used.add(w));
    for (const b of bands) if (b.loc === `${n}:${li}`) {
      b.v60 = cellText(mine.filter((w) => (w.x + w.x2) / 2 < EDGES[1])).replace(/\n/g, " ");
      b.v61 = cellText(mine.filter((w) => (w.x + w.x2) / 2 > EDGES[1])).replace(/\n/g, " ");
    }
  }
  for (const w of [...inBody, ...strays]) if (!used.has(w)) problems.push(`Page ${n}: "${w.t}" isn't in a cell.`);
}
fs.rmSync(tmp, { recursive: true });

// Sections and locations.
const rows = [], reqs = new Map();
let section = null, last = null;
const carried = new Set();
for (const b of bands) {
  if (b.kind === "section") {
    const m = /^CJIS Security Policy(?: Sections? (\d+ ?- ?\d+)| Section)?:? (.*)$/.exec(b.text);
    if (!m) { problems.push(`Page ${b.page}: section band "${b.text}".`); continue; }
    const fam = /\(([A-Z]{2})\)$/.exec(m[2]);
    const id = m[1] ? m[1].replace(/ /g, "") : fam?.[1];
    if (!id) { problems.push(`Page ${b.page}: no key for "${b.text}".`); continue; }
    section = id;
    rows.push({ id, parent: "", title: b.text.replace(/^CJIS Security Policy:? (?:Section: )?/, ""), text: "", type: "Domain" });
    last = null;
    continue;
  }
  if (!section) { problems.push(`Page ${b.page}: a row before the first section.`); continue; }
  // A rule across the location columns that isn't the end of a location (page 15 draws one under the row that runs on
  // from page 14) leaves a band with no ID: its rows go on with the location before.
  if (!b.v61) {
    if (!last) { problems.push(`Page ${b.page}: a row with no Ver 6.1 Location: ${b.cells.text.slice(0, 60)}`); continue; }
    carried.add(b.page); b.v61 = last.id; b.v60 = last.v60;
  }
  let r = reqs.get(b.v61);
  if (r && r !== last) problems.push(`${b.v61} comes twice (page ${b.page}).`);
  if (!r) {
    r = { id: b.v61, parent: section, v60: b.v60, title: "", lines: [], type: "Requirement" };
    reqs.set(b.v61, r); rows.push(r);
  } else if (r.v60 !== b.v60) problems.push(`${b.v61}: Ver 6.0 Location ${r.v60} and ${b.v60}.`);
  const title = b.cells.title.replace(/\n/g, " ").replace(/\s*\(continued\)$/, "");
  // A ditto mark as a location's first title repeats the title above (3.2.2(1) under 3.2.2, CJIS Systems Officer).
  if (title === '"' && !r.title && !r.lines.length) r.title = last?.title ?? "";
  if (title && title !== '"' && !r.title) r.title = title;
  else if (title && title !== '"' && title !== r.title) problems.push(`${b.v61}: a second title "${title}".`);
  const vals = { audit: b.cells.audit, priority: b.cells.priority, iaas: b.cells.iaas, paas: b.cells.paas, saas: b.cells.saas };
  // A row cut by a page break goes on at the top of the next page with no Title, Audit or Priority cell.
  if (!title && !vals.audit && !vals.priority && r.lines.length && b.page !== r.lines.at(-1).page) { r.lines.at(-1).text += "\n" + b.cells.text; continue; }
  r.lines.push({ page: b.page, text: b.cells.text, vals });
  last = r;
}
if ([...carried].join() !== CARRIED.join()) problems.push(`Rows with no location on pages ${[...carried].join(", ")} (expected ${CARRIED.join(", ")}).`);
const LABELS = { audit: "Audit / Sanction Date", priority: "Priority", iaas: "IaaS", paas: "PaaS", saas: "SaaS" };
const valLines = (v) => Object.entries(LABELS).filter(([k]) => v[k]).map(([k, l]) => `${l}: ${v[k].replace(/\n/g, " ")}`);
// The other cells follow each run of rows that share their values (all of a location's rows, usually).
for (const r of rows.filter((r) => r.type === "Requirement")) {
  const parts = [];
  if (r.v60 !== r.id) parts.push(`Ver 6.0 Location: ${r.v60}`);
  r.lines.forEach((l, i) => {
    parts.push(l.text.replace(/\n/g, " "));
    if (JSON.stringify(l.vals) !== JSON.stringify(r.lines[i + 1]?.vals)) parts.push(...valLines(l.vals));
  });
  r.text = parts.join("\n");
}
const n = rows.filter((r) => r.type === "Requirement").length;
if (rows.length !== COUNTS.rows || n !== COUNTS.requirements) problems.push(`Counts: ${rows.length} rows, ${n} requirements (expected ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "fbi-cjis-6-1.csv"), csv(rows));
console.log(`fbi-cjis-6-1.csv: ${rows.length} rows, ${n} requirements.`);
