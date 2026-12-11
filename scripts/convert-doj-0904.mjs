// Rebuilds the bundled DOJ Order 0904 profile in data/profiles from a corrected scan of the Order:
//   node scripts/convert-doj-0904.mjs 0904_1_0_OCR_corrected.pdf data/profiles
// DOJ Order 0904, Cybersecurity Program (approved by the Deputy Attorney General 11/17/2023; cancels DOJ Order 2640.2F),
// is published on justice.gov (JMD IT policies, "Information Security") only as a scan with an OCR text layer whose
// OCR has errors ("1v." for "iv.", "0MB" for "OMB"). The user supplied a copy of the same scan with the OCR text
// corrected, which this reads with poppler's pdftotext -layout (poppler-utils), with page heads, page numbers and
// footnotes left out.
// The profile has Sections I (Policy), II (Information System Security and Privacy Requirements) and III (Roles and
// Responsibilities), numbered I. → A. → 1. → i. as in the Order (II.A.1.i). A lettered or numbered heading
// ("A. Security and Privacy Control Families", "1. Access Control") becomes the title. An item with items under it is
// a heading over them; one with none is a requirement. Text without a marker, bullets (•) included, continues the item
// before it, except the paragraphs in UP below, which the Order sets at the level of the item above.
// Under II.A.1 the Order starts a second i. to iii. list (internal, remote and public access) after iv., under the
// paragraph in UP; as the user decided, that paragraph and list stay in II.A.1's text rather than taking IDs the Order
// doesn't print.
// The OCR text layer runs a few words together or splits them ("DOJIncident", "(o r"); SPACING below fixes only those
// spaces, and each must be found once. Footnote numbers set after a word ("FISMA.4") are left out with the footnotes.
// Checks: each level's markers run in order, every letter and digit of the three sections (less footnotes and their
// numbers) lands in the profile, and the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { csv } from "./directive-text.mjs";

const COUNTS = { rows: 236, requirements: 205 };
const SPACING = [["defined in the DOJSecurity", "defined in the DOJ Security"], ["DOJSPAA", "DOJ SPAA"], ["Ifthere is", "If there is"],
  ["DOJIncident", "DOJ Incident"], ["DOJSecurity Program", "DOJ Security Program"], ["ifthey", "if they"], ["DOJConfiguration", "DOJ Configuration"],
  ["ifthe facsimile", "if the facsimile"], ["destruction of(a)", "destruction of (a)"], ["( other", "(other"]];
const UP = [/^DOJ allows three types of information system access/, /^The DOJ CIO may designate any cybersecurity-related responsibilities/];
const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-doj-0904.mjs <corrected DOJ Order 0904 PDF> <output folder>"); process.exit(1); }
const raw = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 64 << 20 }).toString("utf8").replace(/[ ­]/g, (c) => (c === "­" ? "-" : " "));
const problems = [];
if (!/DOJ Order\s+CYBERSECURITY PROGRAM/.test(raw) || !/CANCELLATION: DOJ Order 2640\.2F/.test(raw) || !/11\/17\/2023/.test(raw)) problems.push("This isn't DOJ Order 0904 of 11/17/2023.");
const all = raw.replace(/\f/g, "\n").split("\n").map((l) => l.replace(/\s+$/, ""));
const from = all.findIndex((l) => /^I\. Policy$/.test(l.trim()));
const to = all.findIndex((l, i) => i > from && /^APPENDIX A: AUTHORITIES$/.test(l.trim()));
if (from < 0 || to < from) { console.error("Sections I to III weren't found."); process.exit(1); }
// Body lines by page, without heads, page numbers and footnotes; footnote numbers come off the body text of their page.
const body = [];
let page = 0, foot = 4, inFoot = false;
for (const l of all.slice(from, to)) {
  const t = l.trim();
  if (/^\d{1,2}$/.test(t) && l.length - t.length >= 15) { page++; inFoot = false; continue; }
  if (t === "U.S. Department of Justice" || t === "DOJ Order 0904") continue;
  const fm = /^(\d{1,2})(\s|$)/.exec(t);
  if (fm && Number(fm[1]) === foot && l.length - t.length <= 3) {
    // Its number: the one set after a word, a parenthesis or a stop on this page's body text.
    // (Some are set after a space: "Notify the JSOC 13 within one hour".)
    let re = new RegExp(`(?<=[A-Za-z.)”"’;,])${foot}(?=[\\s;,.:)]|$)`);
    let hits = body.filter((b) => b.page === page && re.test(b.text));
    if (!hits.length) { re = new RegExp(`(?<=[A-Za-z.)”"’;,]) ${foot}(?=[\\s;,.:)]|$)`); hits = body.filter((b) => b.page === page && re.test(b.text)); }
    if (hits.length !== 1) problems.push(`Footnote ${foot}: ${hits.length} places for its number on its page.`);
    else hits[0].text = hits[0].text.replace(re, "");
    foot++; inFoot = true; continue;
  }
  if (inFoot) continue;
  body.push({ page, text: t, raw: l });
}
if (foot !== 24) problems.push(`Footnotes end at ${foot - 1}, not 23.`);
for (const [bad, good] of SPACING) {
  const hits = body.filter((b) => b.text.includes(bad));
  if (hits.length !== 1) problems.push(`Spacing fix "${bad}": found ${hits.length} times.`);
  else hits[0].text = hits[0].text.replace(bad, good);
}
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
const titleCase = (s) => { const w = s.split(/\s+/).filter((x) => /^[A-Za-z]{4,}/.test(x)); return w.length > 0 && w.filter((x) => /^[A-Z]/.test(x)).length / w.length >= 0.6; };
const ROMAN = ["I", "II", "III"];
const roman = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv", "xvi", "xvii", "xviii", "xix", "xx"];
const STYLES = [
  { seq: [..."ABCDEFGHIJKLMNOP"], re: /^([A-P])\.\s+/ },
  { seq: Array.from({ length: 30 }, (_, i) => String(i + 1)), re: /^(\d{1,2})\.\s+/ },
  { seq: roman, re: /^([ivx]+)\.\s+/ },
];
const rows = [], byId = new Map();
const add = (id, parent, title, mark) => {
  const r = { id, parent, title, lines: [], type: "Requirement", mark };
  if (parent) byId.get(parent).type = "Domain";
  if (byId.has(id)) problems.push(`Duplicate ${id}.`);
  rows.push(r); byId.set(id, r); return r;
};
const addText = (r, t, para) => {
  const prev = r.lines.at(-1);
  // (In II.A.1's second list, "i. Internal access" and the like are headings on a line of their own.)
  const head = /^[ivx]+\. [A-Z][a-z]+( [a-z]+)*$/;
  if (prev === undefined || (para && (/[.:;?!)”"]$/.test(prev) || head.test(prev))) || /^•/.test(t) || head.test(t)) r.lines.push(t.replace(/^•\s+/, "• "));
  else r.lines[r.lines.length - 1] = /\S-$/.test(prev) && /^[a-z]/.test(t) ? prev + t : `${prev} ${t}`;
};
let sec = 0, secId = "", cur = null, blank = false, want = "", restart = false, prevPage = 0;
const stack = [];
const marked = (k) => { const t = body[k]?.text; if (!t) return null; return STYLES.map((st, i) => ({ i, m: st.re.exec(t) })).filter((x) => x.m && STYLES[x.i].seq.includes(x.m[1])); };
for (let k = 0; k < body.length; k++) {
  const t = body[k].text;
  if (!t) { blank = true; continue; }
  want += t;
  const lastPage = prevPage; prevPage = body[k].page;
  const sm = /^([IV]+)\.\s+(.*)$/.exec(t);
  if (sm && sm[1] === ROMAN[sec]) {
    sec++; secId = sm[1]; stack.length = 0; restart = false;
    cur = add(secId, "", sm[2], secId); blank = false; continue;
  }
  const hits = sec ? marked(k) : [];
  let pick = null;
  if (hits?.length && !restart) {
    const fits = hits.filter(({ i, m }) => {
      const d = stack.findIndex((s) => s.style === i);
      if (d >= 0) return STYLES[i].seq.indexOf(m[1]) === STYLES[i].seq.indexOf(stack[d].v) + 1;
      return m[1] === STYLES[i].seq[0] && i > (stack.at(-1)?.style ?? -1);
    });
    pick = fits[0] ?? null;
  } else if (hits?.length && restart && hits.some(({ i }) => i < 2)) {
    restart = false;
    const fits = hits.filter(({ i, m }) => { const d = stack.findIndex((s) => s.style === i); return d >= 0 && STYLES[i].seq.indexOf(m[1]) === STYLES[i].seq.indexOf(stack[d].v) + 1; });
    pick = fits[0] ?? null;
  }
  if (pick) {
    const d = stack.findIndex((s) => s.style === pick.i);
    stack.length = d >= 0 ? d : stack.length;
    const parent = stack.length ? stack.at(-1).id : secId;
    const id = [secId, ...stack.map((s) => s.v), pick.m[1]].join(".");
    let first = t.slice(pick.m[0].length), title = "";
    if (pick.i <= 1) {
      // A heading: one line, or two when the second is short and a blank line follows, with no closing punctuation.
      let h = first, j = k;
      if (body[j + 1]?.text && !body[j + 2]?.text && !marked(j + 1)?.length && body[j + 1].text.length < 50 && !/[.:;,]$/.test(body[j + 1].text)) { h += ` ${body[++j].text}`; }
      if (h.length <= 120 && !/[.:;,]$/.test(h) && titleCase(h) && !body[j + 1]?.text) { title = h; for (let x = k + 1; x <= j; x++) want += body[x].text; k = j; }
    }
    cur = add(id, parent, title, pick.m[1]);
    stack.push({ style: pick.i, v: pick.m[1], id, row: cur });
    if (!title) addText(cur, first, false);
    blank = false; continue;
  }
  if (!cur) { problems.push(`Text before Section I: ${t.slice(0, 60)}`); continue; }
  let target = cur;
  if (UP.some((re) => re.test(t)) && stack.length > 1) { target = stack.at(-2).row; stack.pop(); cur = target; restart = true; }
  // A paragraph that runs on over a page break keeps going.
  addText(target, t, blank && !(body[k].page !== lastPage && !/[.:]$/.test(target.lines.at(-1) ?? ".")));
  blank = false;
}
if (sec !== 3) problems.push(`Ends at Section ${ROMAN[sec - 1]}, not III.`);
for (const r of rows) r.text = r.lines.join("\n");
const inProfile = an(rows.map((r) => r.mark + r.title + r.text).join("")).length, inPdf = an(want).length;
if (inProfile !== inPdf) problems.push(`The profile has ${inProfile} letters and digits; the sections have ${inPdf}.`);
for (const r of rows) { delete r.lines; delete r.mark; }
const reqs = rows.filter((r) => r.type === "Requirement").length;
if (rows.length !== COUNTS.rows || reqs !== COUNTS.requirements) problems.push(`Counts: ${rows.length} rows, ${reqs} requirements (expected ${COUNTS.rows}, ${COUNTS.requirements}).`);
if (problems.length) { console.error(problems.slice(0, 40).join("\n")); process.exit(1); }
fs.writeFileSync(path.join(out, "doj-order-0904.csv"), csv(rows));
console.log(`doj-order-0904.csv: ${rows.length} rows, ${reqs} requirements.`);
