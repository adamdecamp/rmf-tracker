// Rebuilds the bundled profiles of five short Department of Commerce (Office of the CIO) IT policies in data/profiles
// from their PDFs:
//   node scripts/convert-doc-policies.mjs <policy.pdf> data/profiles
// The converter tells the policies apart by their numbers and titles (DOCS below):
//   doc-ipv6-policy            Internet Protocol Version 6 (IPv6) Policy, OCIO-OET-21-0004 (September 2021)
//   doc-it-policy-development  Information Technology (IT) Policy Development, OCIO-SPBM-OPG-21-0004 (signed 2021-11-30)
//   doc-software-license-mgmt  Software License Management Policy, OCIO-SPBM-OPG-18-0001 (signed 2018-03-01)
//   doc-cui-policy             Controlled Unclassified Information (CUI) Policy, OPBM-NP-18-0001 (August 2019)
//   doc-it-eol-policy          IT Product Maintenance Support and End of Product Life Cycle Management Policy (July 2020)
// Reads each PDF's words with scripts/pdf-words.mjs (poppler's pdftotext -bbox), leaving out the running headers and
// footers, page numbers, the cover lines, the signature block and (CUI Policy) the footnote and its mark.
//
// Each policy keeps its own numbering as printed: 1.0, 2.1, 4.2.1 (OCIO-SPBM-OPG policies), 1 … 13 (IPv6), 2.a and
// 3.a(1) (CUI). An item with items under it is a heading; the others are requirements. A heading printed on the
// section's line ("2.0 Background.", "8. Training.") is its title, with the rest of the paragraph as text. The IT
// Product EOL policy prints no numbers, so its IDs are its printed headings ("Purpose", "System Owner"). Lettered
// items (a.), bullets (kept as "• ", the IPv6 Policy's second-level "o" as "◦ ") and dashes (CUI Policy, kept as "• ")
// are lines of their own in the text of the item they belong to. The IPv6 Policy's section 13 is a two-column table of
// roles; it is one requirement whose text gives each role on a line, then its responsibilities as "• " lines.
// Left out: tables of contents, the IPv6 Policy's Appendix A (acronyms), signature blocks (the CUI Policy keeps its section 13, Signature, as printed), the CUI Policy's footnote 1.
// Checks: the document's number and title; items in order (each number one more than the one before, or the first of
// its list); the IT Policy Development policy's sections match its table of contents; the IPv6 role table's role
// names and responsibilities are paired one to one; requirement counts.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { pdfWords } from "./pdf-words.mjs";
import { csv } from "./directive-text.mjs";

const [, , pdf, out] = process.argv;
if (!pdf || !out) { console.error("Usage: node scripts/convert-doc-policies.mjs <policy.pdf> <output folder>"); process.exit(1); }
const pages = pdfWords(pdf);
const lineText = (l) => l.words.map((w) => w.t).join(" ");
const all = pages.flatMap((p) => p.lines.map(lineText)).join("\n");
const fail = (m) => { console.error(m); process.exit(1); };

// Lines of the pages as { page, x, y, h (tallest word), t, words }.
const lines = pages.flatMap((p) => p.lines.map((l) => ({ page: p.page, x: l.words[0].x, y: l.y2, h: Math.max(...l.words.map((w) => w.y2 - w.y)), t: lineText(l).replace(/\s+/g, " ").trim(), words: l.words })));

// Joins a paragraph's lines; a line that ends in a hyphen joins the next with no space (agency- / approved).
function join(ls) {
  let s = ls[0];
  for (const l of ls.slice(1)) s += /\S-$/.test(s) ? l : ` ${l}`;
  return s;
}

// Items from body lines. start(line) gives { id, rest } where an item starts; other lines go on the item before.
// A line that listLine matches, or one after a gap of more than gap points (or, over a page break, after a line that
// ends a sentence), starts a new line of the item's text.
function items(body, { start, listLine = () => false, gap, bullet = (t) => t }) {
  const its = [];
  let cur = null, prev = null;
  for (const l of body) {
    const s = start(l);
    if (s) { cur = { id: s.id, paras: [[s.rest]].filter((p) => p[0] !== ""), first: l }; if (!cur.paras.length) cur.paras.push([]); its.push(cur); prev = l; continue; }
    if (!cur) fail(`Text before the first item: ${l.t}`);
    const last = cur.paras.at(-1);
    const brk = listLine(l.t) || !last.length || (prev && (prev.page === l.page ? l.y - prev.y > gap : /[.:;]$/.test(prev.t)));
    if (brk && last.length) cur.paras.push([bullet(l.t)]); else last.push(bullet(l.t));
    prev = l;
  }
  for (const it of its) it.text = it.paras.filter((p) => p.length).map(join).join("\n");
  return its;
}

// Checks that sibling numbers run in order: 1.0, 2.0 …; 2.1, 2.2 …; a., b. ….
function checkOrder(rows, problems) {
  const last = new Map();
  for (const r of rows) {
    const m = /^(.*?)([0-9]+|[a-z])(\)?)$/.exec(r.id.replace(/\.0$/, ""));
    if (!m) continue;
    const ord = /\d/.test(m[2]) ? Number(m[2]) : m[2].charCodeAt(0) - 96;
    const key = r.parent + "|" + /\d/.test(m[2]);
    const want = (last.get(key) ?? 0) + 1;
    if (ord !== want) problems.push(`${r.id}: expected number ${want} in its list`);
    last.set(key, ord);
  }
}

const DOCS = [
  {
    family: "doc-software-license-mgmt", file: "doc-software-license-mgmt-2018.csv", requirements: 40,
    detect: /OCIO-SPBM-OPG-18-0001/, title: /Software License Management Policy/,
    body: (L) => L.slice(L.findIndex((l) => /^1\.0 Purpose and Scope\./.test(l.t)), L.findIndex((l) => l.t === "Issued By:"))
      .filter((l) => !/^\d$/.test(l.t)),
    parse(body) {
      const its = items(body, {
        start: (l) => { const m = /^(\d+\.\d+(?:\.\d+)*)\s+(.*)$/.exec(l.t); return m && l.x < 170 ? { id: m[1], rest: m[2] } : null; },
        listLine: (t) => /^([a-g]\.|)\s/.test(t), gap: 20, bullet: (t) => t.replace(/^\s*/, "• "),
      });
      return its.map((it) => {
        const parts = it.id.split(".");
        const parent = parts.length === 2 && parts[1] === "0" ? "" : parts[1] !== "0" && parts.length === 2 ? `${parts[0]}.0` : parts.slice(0, -1).join(".");
        let title = "", text = it.text;
        let m;
        if (/\.0$/.test(it.id) && (m = /^([A-Z][A-Za-z ]+?)\.(?:\s+(.*))?$/s.exec(text))) { title = m[1]; text = m[2] ?? ""; }
        else if ((m = /^([^\n.:]{3,60}):(?:\n(.*))?$/s.exec(text))) { title = m[1]; text = m[2] ?? ""; }
        return { id: it.id, parent, title, text };
      });
    },
  },
  {
    family: "doc-it-policy-development", file: "doc-it-policy-development-2021.csv", requirements: 106,
    detect: /OCIO-SPBM-OPG-21-0004/, title: /Information Technology \(IT\) Policy Development/,
    body: (L) => {
      const from = L.findIndex((l) => l.page > 2 && /^1\.0 Purpose$/.test(l.t));
      return L.slice(from).filter((l) => !/^(OCIO IT Policy Development|OCIO-SPBM-OPG-21-0004|\d+)$/.test(l.t) && l.t !== "Issued By:" && l.page !== 10);
    },
    toc: (L) => L.filter((l) => l.page <= 2).map((l) => /^(\d+\.\d+(?:\.\d+)*|Appendix [AB]-)\s*(.+?)\s*\.{3,}/.exec(l.t)).filter(Boolean).map((m) => [m[1].replace(/-$/, ""), m[2]]),
    parse(body, toc) {
      const appendix = { A: null, B: null };
      let ap = "";
      const its = items(body, {
        start: (l) => {
          let m = /^Appendix ([AB]):\s+(.*)$/.exec(l.t);
          if (m) { ap = m[1]; return { id: m[1], rest: m[2] }; }
          if (ap) { m = /^(\d+)\.\s+(.*)$/.exec(l.t); return m && l.x < 110 ? { id: `${ap}.${m[1]}`, rest: m[2] } : null; }
          m = /^(\d+\.\d+(?:\.\d+)*)\s+(.*)$/.exec(l.t);
          return m && l.x < 240 ? { id: m[1], rest: m[2] } : null;
        },
        gap: 20,
      });
      const tocTitle = new Map(toc);
      return its.map((it) => {
        const parts = it.id.split(".");
        let parent;
        if (/^[AB]$/.test(it.id)) parent = "";
        else if (/^[AB]\./.test(it.id)) parent = parts[0];
        else parent = parts.length === 2 && parts[1] === "0" ? "" : parts.length === 2 ? `${parts[0]}.0` : parts.slice(0, -1).join(".");
        let title = "", text = it.text, m;
        if (/\.0$|^[AB]$/.test(it.id)) {
          const tt = tocTitle.get(it.id.length === 1 ? `Appendix ${it.id}` : it.id);
          if (!tt) fail(`${it.id} is not in the table of contents`);
          const printed = tt.replace(/\s+/g, " ");
          if (!text.startsWith(printed)) fail(`${it.id}: heading "${text.slice(0, 60)}" isn't the contents' "${printed}"`);
          title = printed; text = text.slice(printed.length).replace(/^[.:]?\s*/, "");
        } else if (/^[AB]\./.test(it.id) && (m = /^([A-Z][^:]{2,60}):\s*(.*)$/s.exec(text))) { title = m[1]; text = m[2]; }
        return { id: it.id, parent, title, text };
      });
    },
  },
  {
    family: "doc-cui-policy", file: "doc-cui-policy-2019.csv", requirements: 40,
    detect: /OPBM-NP-18-0001/, title: /Controlled Unclassified Information \(CUI\) Policy/,
    // Footnote 1 (on page 6) and its mark, and the page numbers, are set in smaller type.
    body: (L) => L.slice(L.findIndex((l) => /^1\. Purpose\./.test(l.t))).filter((l) => l.h > 14),
    parse(body) {
      let sec = "", letter = "";
      const its = items(body, {
        start: (l) => {
          let m = /^(\d+)\.\s+(.*)$/.exec(l.t);
          if (m && l.x < 40) { sec = m[1]; letter = ""; return { id: m[1], rest: m[2] }; }
          m = /^([a-g])\.\s+(.*)$/.exec(l.t);
          if (m && l.x > 45 && l.x < 60) { letter = m[1]; return { id: `${sec}.${m[1]}`, rest: m[2] }; }
          m = /^\((\d)\)\s+(.*)$/.exec(l.t);
          if (m && letter) return { id: `${sec}.${letter}(${m[1]})`, rest: m[2] };
          return null;
        },
        listLine: (t) => /^-/.test(t), gap: 24, bullet: (t) => t.replace(/^-\s*/, "• "),
      });
      return its.map((it) => {
        const parent = /\(/.test(it.id) ? it.id.replace(/\(\d\)$/, "") : /\./.test(it.id) ? it.id.split(".")[0] : "";
        let title = "", text = it.text, m;
        if (!/\./.test(it.id) && (m = /^([A-Z][A-Za-z ]+?)\.(?:\s+(.*))?$/s.exec(text))) { title = m[1]; text = m[2] ?? ""; }
        else if (/^\d+\.[a-z]$/.test(it.id) && (m = /^([^.\n]{3,80}?) - (.*)$/s.exec(text))) { title = m[1]; text = m[2]; }
        // 13. Signature: the signer's line, with the underscores printed around it left out.
        if (it.id === "13") text = it.paras.flat().filter((l) => l !== "Signature.").map((l) => l.replace(/_+/g, " ").replace(/ +/g, " ").trim()).join("\n");
        return { id: it.id, parent, title, text };
      });
    },
  },
  {
    family: "doc-it-eol-policy", file: "doc-it-eol-policy-2020.csv", requirements: 9,
    detect: /Information Technology Product Maintenance Support and/, title: /End of Product Life Cycle Management Policy/,
    body: (L) => L.slice(L.findIndex((l) => l.t === "Purpose"), L.findIndex((l) => /^Effective Date: July 10, 2020$/.test(l.t)))
      .filter((l) => !/^(IT Policy Program|Page \d of 3)$/.test(l.t)),
    parse(body) {
      const TOP = ["Purpose", "Authorities:", "Definitions", "Scope", "Policy", "Responsibilities", "Guidance", "Background"];
      const ROLES = ["System Owner", "Office of the CIO (OCIO)"];
      const seen = [];
      const its = items(body, {
        start: (l) => (TOP.includes(l.t) || ROLES.includes(l.t) ? (seen.push(l.t), { id: l.t.replace(/:$/, ""), rest: "" }) : null),
        listLine: (t) => /^|^•/.test(t), gap: 20, bullet: (t) => t.replace(/^[•]\s*/, "• "),
      });
      if (seen.join("|") !== [...TOP.slice(0, 6), ...ROLES, ...TOP.slice(6)].join("|")) fail(`Headings out of order: ${seen.join(", ")}`);
      return its.map((it) => ({ id: it.id, parent: ROLES.includes(it.id) ? "Responsibilities" : "", title: it.id, text: it.text }));
    },
  },
  {
    family: "doc-ipv6-policy", file: "doc-ipv6-policy-2021.csv", requirements: 13,
    detect: /OCIO-OET-21-0004/, title: /Internet Protocol Version 6 \(IPv6\) Policy/,
    toc: (L) => L.filter((l) => l.page === 2).map((l) => /^(\d+)\. (.+?) \.{3,}/.exec(l.t)).filter(Boolean).map((m) => [m[1], m[2]]),
    body: (L) => L.slice(L.findIndex((l) => l.t === "1. PURPOSE"), L.findIndex((l) => l.t === "Effective Date:")).filter((l) => !/^\d+ ?\| ?P ?a ?g ?e$/.test(l.t)),
    parse(body) {
      const t13 = body.findIndex((l) => l.t === "13. ROLES AND RESPONSIBILITIES");
      const its = items(body.slice(0, t13), {
        start: (l) => { const m = /^(\d+)\. ([A-Z][A-Za-z0-9 ]+)$/.exec(l.t); return m && l.x < 95 && m[2].replace(/IPv6|USGv6/g, "") === m[2].replace(/IPv6|USGv6/g, "").toUpperCase() ? { id: m[1], rest: m[2] } : null; },
        listLine: (t) => /^(•|o)\s/.test(t), gap: 20, bullet: (t) => t.replace(/^•\s*/, "• ").replace(/^o\s+/, "◦ "),
      });
      const rows = its.map((it) => {
        const [head, ...rest] = it.text.split("\n");
        return { id: it.id, parent: "", title: sentence(head), text: rest.join("\n") };
      });
      rows.push({ id: "13", parent: "", title: "Roles and Responsibilities", text: roleTable(body.slice(t13 + 1)) });
      return rows;
    },
  },
];

// "ADHERING TO FEDERAL IPv6 ACQUISITION POLICY REQUIREMENTS" → "Adhering to Federal IPv6 Acquisition Policy Requirements".
function sentence(h) {
  const SMALL = new Set(["AND", "OF", "TO", "THE", "FOR"]);
  return h.split(" ").map((w, i) => (/^(IPv6|USGv6)$/.test(w) ? w : i && SMALL.has(w) ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase())).join(" ");
}

// The IPv6 Policy's table of roles: role names in the left column, set beside the middle of their responsibilities in
// the right column. Each role's responsibilities end with the one that ends in a full stop; the others end in ";" or
// "; and" (an "and" may sit on a line of its own).
function roleTable(L) {
  const names = [], resp = [];
  let lastNameY = null;
  for (const l of L) {
    if (l.t === "Roles Responsibilities") { lastNameY = null; continue; }
    const split = l.words.findIndex((w) => w.x > 250);
    const left = (split < 0 ? l.words : l.words.slice(0, split)).map((w) => w.t).join(" ");
    const right = split < 0 ? "" : l.words.slice(split).map((w) => w.t).join(" ");
    if (left) {
      if (lastNameY !== null && l.page === lastNameY.page && l.y - lastNameY.y < 16) names.at(-1).push(left); else names.push([left]);
      lastNameY = l;
    }
    if (right) resp.push(right);
  }
  const roles = [];
  let cur = [], item = null;
  for (const r of resp) {
    if (!item || (/(;|\.|; and|^and)$/.test(item.at(-1)) && r !== "and")) { item = [r]; cur.push(item); } else item.push(r);
    if (/\.$/.test(r)) { roles.push(cur.map(join)); cur = []; item = null; }
  }
  if (cur.length) fail("The role table ends inside a role's responsibilities.");
  if (names.length !== roles.length) fail(`Role table: ${names.length} role names but ${roles.length} groups of responsibilities`);
  return names.map((n, i) => [n.join(" "), ...roles[i].map((r) => `• ${r}`)].join("\n")).join("\n");
}

const doc = DOCS.find((d) => d.detect.test(all) && d.title.test(all));
if (!doc) fail("This isn't one of the Department of Commerce policies this converter reads.");
const problems = [];
const body = doc.body(lines);
const toc = doc.toc?.(lines);
const rows = doc.parse(body, toc);
const ids = new Set(rows.map((r) => r.id));
if (ids.size !== rows.length) problems.push("duplicate IDs");
for (const r of rows) if (r.parent && !ids.has(r.parent)) problems.push(`${r.id}: no parent ${r.parent}`);
if (doc.family !== "doc-it-eol-policy" && doc.family !== "doc-ipv6-policy") checkOrder(rows, problems);
if (toc) {
  const want = toc.map((t) => t[0]).filter((id) => /^\d+(\.0)?$|^Appendix/.test(id)).map((id) => id.replace(/^Appendix /, ""));
  const got = rows.filter((r) => !r.parent).map((r) => r.id);
  if (want.join() !== got.join()) problems.push(`sections ${got.join()} aren't the contents' ${want.join()}`);
}
for (const r of rows) {
  r.type = rows.some((c) => c.parent === r.id) ? "Domain" : "Requirement";
  // A heading printed as a line of its own ("7.1 Identification, Planning, and Initiation", "8.1 Role of the DOC Chief
  // Information Officer or designee.") is its title.
  if (r.type === "Domain" && !r.title && r.text.length < 80 && !/\n/.test(r.text) && !/[;,:]$/.test(r.text) && /^[A-Z]/.test(r.text)) { r.title = r.text.replace(/\.$/, ""); r.text = ""; }
  if (r.type === "Domain" && !r.title && !r.text) problems.push(`${r.id}: an empty heading`);
  if (r.type === "Requirement" && !r.text && !r.title) problems.push(`${r.id}: empty`);
  if (/\| ?P ?a ?g ?e|Page \d of|OCIO IT Policy Development|IT Policy Program/.test(r.text)) problems.push(`${r.id}: footer text left in`);
}
const n = rows.filter((r) => r.type === "Requirement").length;
if (doc.requirements && n !== doc.requirements) problems.push(`${n} requirements where ${doc.requirements} were expected`);
if (problems.length) fail(problems.join("\n"));
fs.writeFileSync(path.join(out, doc.file), csv(rows));
console.log(`${doc.family}: ${rows.length} rows, ${n} requirements → ${doc.file}`);
