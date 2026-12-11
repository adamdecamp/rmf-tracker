// Rebuilds a bundled EU act's profile in data/profiles from the Publications Office's XHTML of the act as
// published in the Official Journal:
//   node scripts/convert-eurlex.mjs <family> <file.xhtml> data/profiles
// Get the XHTML from the Publications Office's Cellar by CELEX number (EUR-Lex serves the same document):
//   curl -L -H "Accept: application/xhtml+xml" -H "Accept-Language: eng" https://publications.europa.eu/resource/celex/<CELEX>
// (follow the redirects to …/DOC_1). The CELEX number for each family is listed below.
//
// The profile is the act's enacting terms, numbered as the act numbers them: each chapter (Chapter IV) and section
// (Chapter IV Section 1) is a heading, each article is a heading over its numbered paragraphs (Article 32(1)) or,
// with none, a requirement itself. A paragraph's points ((a), (i), —) stay in its text, one per line, with their own
// markers. Footnote references are left out. The recitals, the definitions article named below, the annexes and
// the closing formula are left out.
// Checks: the document is the expected act, articles run 1, 2, 3 … without a gap, each paragraph's number matches
// the document's own paragraph id, every letter and digit of every article lands in the profile, and the counts.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { csv } from "./directive-text.mjs";

export const FAMILIES = {
  "eu-gdpr": { file: "eu-gdpr.csv", celex: "32016R0679", oj: "L_2016119EN.01000101", skip: ["4"], counts: { rows: 496, requirements: 388 } },
  "eu-nis2": { file: "eu-nis2.csv", celex: "32022L2555", oj: "L_2022333EN.01008001", skip: ["6"], counts: { rows: 243, requirements: 198 } },
  "eu-dora": { file: "eu-dora.csv", celex: "32022R2554", oj: "L_2022333EN.01000101", skip: ["3"], counts: { rows: 332, requirements: 266 } },
};

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, e) => ENT[e]);
// Footnote references, "(<span class="oj-super oj-note-tag">1</span>)" inside a link, are left out.
const clean = (h) => h.replace(/<a [^>]*>\s*\(\s*<span class="oj-super oj-note-tag">[^<]*<\/span>\s*\)\s*<\/a>/g, "");
const text = (h) => decode(clean(h).replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "");
const POINT = /^(\([a-z0-9]+\)|\((?:i|ii|iii|iv|v|vi|vii|viii|ix|x|xi|xii)\)|—|-|–)$/;

/** The text of a stretch of the act: its <p> elements in order, a point's marker joined to the point's text. */
function lines(h) {
  const ps = [...h.matchAll(/<p\b[^>]*class="oj-(?:normal|ti-tbl|tbl-txt)"[^>]*>([\s\S]*?)<\/p>/g)].map((m) => text(m[1])).filter(Boolean);
  const out = [];
  for (let i = 0; i < ps.length; i++) {
    if (POINT.test(ps[i]) && i + 1 < ps.length) { out.push(`${ps[i]} ${ps[++i]}`); continue; }
    out.push(ps[i]);
  }
  return out;
}

export function convert(cfg, html, problems) {
  if (!html.includes(cfg.oj)) problems.push(`This doesn't look like CELEX ${cfg.celex} (${cfg.oj}).`);
  // The enacting terms end where the closing formula ("This Regulation shall be binding …") begins.
  const end = html.search(/<div class="oj-final"|id="fnp_1"/);
  const body = end > 0 ? html.slice(0, end) : html;
  // Markers in document order: chapters, sections and articles.
  const marks = [...body.matchAll(/<div[^>]*\bid="(cpt_[A-Z]+(?:\.sct_[0-9A-Z]+)?|art_\d+)"[^>]*>/g)].map((m) => ({ id: m[1], at: m.index }));
  const rows = [];
  let chapter = null, section = null, expect = 1;
  marks.forEach((m, k) => {
    const next = marks[k + 1]?.at ?? body.length;
    const h = body.slice(m.at, next);
    if (m.id.startsWith("cpt_")) {
      // "CHAPTER IV" / "Controller and processor"; "Section 1" / "General obligations".
      const t = [...h.matchAll(/class="oj-ti-section-[12]"[^>]*>([\s\S]*?)<\/p>/g)].map((x) => text(x[1]));
      const [, roman, sct] = /^cpt_([A-Z]+)(?:\.sct_([0-9A-Z]+))?$/.exec(m.id);
      if (!sct) { chapter = { id: `Chapter ${roman}`, parent: "", title: t[1] ?? "", text: "", type: "Domain" }; rows.push(chapter); section = null; }
      // A section with no title of its own (DORA Chapter II Section I) is titled by its heading ("Section I").
      else { section = { id: `Chapter ${roman} Section ${sct}`, parent: chapter.id, title: t[1] ?? t[0] ?? "", text: "", type: "Domain" }; rows.push(section); }
      if (!/^CHAPTER /i.test(t[0] ?? "") && !sct) problems.push(`${m.id}: no CHAPTER heading.`);
      return;
    }
    const n = m.id.slice(4);
    if (+n !== expect) problems.push(`Article ${n} follows Article ${expect - 1}.`);
    expect = +n + 1;
    const head = /class="oj-ti-art"[^>]*>([\s\S]*?)<\/p>/.exec(h), sub = /class="oj-sti-art"[^>]*>([\s\S]*?)<\/p>/.exec(h);
    if (!head || text(head[1]) !== `Article ${n}`) problems.push(`art_${n}: heading is "${head ? text(head[1]) : ""}".`);
    if (cfg.skip.includes(n)) return;
    const parent = (section ?? chapter)?.id ?? "";
    const art = { id: `Article ${n}`, parent, title: sub ? text(sub[1]) : "", text: "", type: "Requirement" };
    rows.push(art);
    const rest = h.slice((sub ?? head).index + (sub ?? head)[0].length);
    // An amending article quotes another act's paragraphs (DORA Articles 60 to 64); only the article's own count.
    const paras = [...rest.matchAll(/<div id="(\d{3})\.(\d{3})">/g)].filter((p) => +p[1] === +n);
    let src = lines(rest).join(""), got = "";
    if (!paras.length) { art.text = lines(rest).join("\n"); got = art.text; }
    else {
      art.type = "Domain";
      // Text before the first numbered paragraph is the article's own.
      const intro = lines(rest.slice(0, paras[0].index));
      art.text = intro.join("\n"); got += intro.join("");
      paras.forEach((p, j) => {
        const seg = rest.slice(p.index, paras[j + 1]?.index ?? rest.length);
        const ls = lines(seg);
        const num = /^(\d+)\.\s+/.exec(ls[0] ?? "");
        if (!num || +num[1] !== +p[2] || +p[1] !== +n) problems.push(`Article ${n}: paragraph ${p[1]}.${p[2]} reads "${(ls[0] ?? "").slice(0, 30)}".`);
        if (num) ls[0] = ls[0].slice(num[0].length);
        rows.push({ id: `Article ${n}(${+p[2]})`, parent: art.id, title: "", text: ls.join("\n"), type: "Requirement" });
        got += (num ? num[1] : "") + ls.join("");
      });
    }
    if (an(src) !== an(got)) problems.push(`Article ${n}: some text didn't land in the profile.`);
  });
  for (const r of rows) if (r.type === "Domain" && !rows.some((c) => c.parent === r.id)) r.type = "Requirement";
  return rows;
}

const main = () => {
  const [, , family, file, out] = process.argv;
  const cfg = FAMILIES[family];
  if (!cfg || !file || !out) { console.error(`Usage: node scripts/convert-eurlex.mjs <${Object.keys(FAMILIES).join("|")}> <file.xhtml> <output folder>`); process.exit(1); }
  const problems = [];
  const rows = convert(cfg, fs.readFileSync(file, "utf8"), problems);
  const reqs = rows.filter((r) => r.type === "Requirement").length;
  if (cfg.counts.rows && (rows.length !== cfg.counts.rows || reqs !== cfg.counts.requirements)) problems.push(`Expected ${cfg.counts.rows} rows and ${cfg.counts.requirements} requirements, got ${rows.length} and ${reqs}.`);
  if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
  fs.writeFileSync(path.join(out, cfg.file), csv(rows));
  console.log(`${cfg.file}: ${rows.length} rows, ${reqs} requirements`);
};

if (import.meta.url === `file://${process.argv[1]}`) main();
