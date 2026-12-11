// Rebuilds the bundled 12 FAM 600 profile in data/profiles from the Department of State's Foreign Affairs Manual
// pages for the chapter:
//   node scripts/convert-dos-12fam600.mjs <folder> data/profiles
// <folder> holds the subchapter pages as published at https://fam.state.gov/FAM/12FAM/12FAM0610.html …
// 12FAM0680.html (save each as 12FAM06n0.html). 12 FAM 690 has no page. The pages are Word-generated HTML in
// windows-1252, with one paragraph style per FAM level, which is what this reads:
//   FAMHeading20SubchapterNumber / FAMHeading20   the subchapter: "12 FAM 630", "CLASSIFIED AUTOMATED INFORMATION SYSTEMS"
//   FAMHeading18 / FAMHeading16 / FAMHeading14     sections: "12 FAM 631 GENERAL", "12 FAM 631.1 …", "12 FAM 631.2-1 …"
//   FAMCTLine…                                     the transmittal line "(CT:DS-427; 07-16-2024)", left out of the text
//   FAMBodyText…, FAMBullet, FAMTableList          the text, one paragraph per line with its own marker (a., (1))
// The profile is the FAM's own numbering: each subchapter is a heading, and each section is a heading over its
// subsections or, with none, a requirement, under its FAM citation (12 FAM 631.2-1). A section's own text, before
// its first subsection, stays with it. The pages' classification banners are left out.
// Checks: every section's citation sits under the one before it, citations are unique, every letter and digit of
// every paragraph used lands in the profile, and the counts below.
// After rebuilding, update the SHA-256 in data/profiles/manifest.json; a test checks it.
import fs from "node:fs";
import path from "node:path";
import { csv } from "./directive-text.mjs";

const COUNTS = { rows: 219, requirements: 169 };
const PAGES = ["0610", "0620", "0630", "0640", "0650", "0660", "0670", "0680"];
const [, , dir, out] = process.argv;
if (!dir || !out) { console.error("Usage: node scripts/convert-dos-12fam600.mjs <folder of 12FAM06n0.html pages> <output folder>"); process.exit(1); }
const problems = [], rows = [], byId = new Map();
const dec = new TextDecoder("windows-1252");
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, e) => ENT[e]);
const text = (h) => decode(h.replace(/<[^>]+>/g, "")).replace(/[\s ]+/g, " ").trim();
const an = (x) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
// "12 FAM 631.2-1 Domestic"; Word sometimes splits the number across tags ("12 FAM 613. 6").
// A lettered subsection carries its letter: "12 FAM 614.1-1(A) Directorate of Cyber and Technology Security".
const HEAD = /^12 FAM (\d{3})(?:\.\s*(\d+))?(?:\s*-\s*(\d+))?(\([A-Z]\))?\s*(.*)$/i;
const cts = [], skipped = [];
let src = "", got = "";

for (const n of PAGES) {
  const file = path.join(dir, `12FAM${n}.html`);
  if (!fs.existsSync(file)) { problems.push(`Missing ${file}.`); continue; }
  const html = dec.decode(fs.readFileSync(file));
  // 12 FAM 660 is "Unavailable" on the public site, and 12 FAM 680 is "unassigned": neither is in the profile.
  if (!/class="?FAMHeading20SubchapterNumber/.test(html)) { skipped.push(`12 FAM ${n.slice(1)}`); continue; }
  const ps = [...html.matchAll(/<p\b[^>]*class="?([A-Za-z0-9]+)"?[^>]*>([\s\S]*?)<\/p>/g)].map((m) => ({ cls: m[1], t: text(m[2]) }));
  let sub = null, cur = null;
  for (let i = 0; i < ps.length; i++) {
    const { cls, t } = ps[i];
    if (!t || cls === "HeaderFooterClassificationIndicator" || /^UNCLASSIFIED( \(U\))?$/.test(t)) continue;
    // The chapter's own title ("12 FAM 600 information security technology") heads the first page.
    if (cls === "FAMHeading22") continue;
    if (cls.startsWith("FAMCTLine")) { const m = /\((?:CT|TL):DS-(\d+);\s*([\d-]+)\)/.exec(t); if (m) cts.push({ n: +m[1], date: m[2] }); continue; }
    if (cls === "FAMHeading20SubchapterNumber") {
      const title = ps[i + 1]?.cls === "FAMHeading20" ? ps[++i].t : "";
      if (t !== `12 FAM ${n.slice(1)}`) problems.push(`${file}: subchapter heading "${t}".`);
      sub = cur = { id: t, parent: "", title, text: [], type: "Domain" };
      rows.push(sub); byId.set(sub.id, sub);
      src += an(t + title); got += an(t + title);
      continue;
    }
    if (cls === "FAMHeading20" && !sub) {
      // A subchapter with no number line ("12 FAM 660" is a title only): nothing under it.
      if (!ps.some((p) => p.cls.startsWith("FAMBody"))) continue;
      problems.push(`${file}: a subchapter title with no number.`); continue;
    }
    if (/^FAMHeading1[468]$/.test(cls) || /^FAMHeading22$/.test(cls)) {
      const m = HEAD.exec(t);
      if (!m) { problems.push(`${file}: heading "${t}" has no FAM number.`); continue; }
      const base = `12 FAM ${m[1]}${m[2] ? `.${m[2]}` : ""}${m[3] ? `-${m[3]}` : ""}`;
      const id = base + (m[4] ?? "");
      const parentId = m[4] ? base : m[3] ? `12 FAM ${m[1]}.${m[2]}` : m[2] ? `12 FAM ${m[1]}` : sub?.id;
      if (!byId.has(parentId)) problems.push(`${id}: no ${parentId} before it.`);
      if (byId.has(id)) problems.push(`${id} appears twice.`);
      cur = { id, parent: parentId, title: m[5].trim(), text: [], type: "Requirement" };
      rows.push(cur); byId.set(id, cur);
      src += an(t); got += an(`12FAM${m[1]}${m[2] ?? ""}${m[3] ?? ""}${m[4] ?? ""}${cur.title}`);
      continue;
    }
    if (/^FAMBody|^FAMBullet|^FAMTable|^FAMNewRevised|^MsoNormal$/.test(cls)) {
      if (!cur) { problems.push(`${file}: text before any heading.`); continue; }
      const line = cls === "FAMBullet" && !/^[•·o-]/.test(t) ? `• ${t}` : t;
      cur.text.push(line);
      src += an(t); got += an(t);
      continue;
    }
    problems.push(`${file}: unexpected paragraph style ${cls}: "${t.slice(0, 40)}"`);
  }
}
for (const r of rows) if (rows.some((c) => c.parent === r.id)) r.type = "Domain";
// Placeholders for unassigned numbers ("12 FAM 615 THROUGH 619 UNASSIGNED") are left out.
for (const r of rows.filter((x) => /^((THROUGH|AND) \d+ )?UNASSIGNED$/i.test(x.title) && !x.text.length && !rows.some((c) => c.parent === x.id))) { rows.splice(rows.indexOf(r), 1); if (r.parent) skipped.push(r.id); }
// A subchapter with nothing under it ("unassigned") is left out.
for (const r of rows.filter((x) => x.parent === "" && !rows.some((c) => c.parent === x.id))) { problems.push(`${r.id} is empty.`); rows.splice(rows.indexOf(r), 1); }
if (src !== got) problems.push("Some text didn't land in the profile.");
const outRows = rows.map((r) => ({ id: r.id, parent: r.parent, title: r.title, text: r.text.join("\n"), type: r.type }));
const reqs = outRows.filter((r) => r.type === "Requirement").length;
if (COUNTS.rows && (outRows.length !== COUNTS.rows || reqs !== COUNTS.requirements)) problems.push(`Expected ${COUNTS.rows} rows and ${COUNTS.requirements} requirements, got ${outRows.length} and ${reqs}.`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
const latest = cts.reduce((a, b) => (b.n > a.n ? b : a));
fs.writeFileSync(path.join(out, "dos-12fam600.csv"), csv(outRows));
console.log(`dos-12fam600.csv: ${outRows.length} rows, ${reqs} requirements; latest transmittal CT:DS-${latest.n} (${latest.date}); left out ${skipped.join(", ")}`);
