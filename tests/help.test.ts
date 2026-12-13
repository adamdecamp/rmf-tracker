import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parse, inline, plain, slug, topics, anchorsIn, resolveLink, search, helpFor, PAGE_HELP, DOCS, type Block } from "../src/lib/help-core.ts";
import { GUIDES, guidesFor, stepHref } from "../src/lib/help-guides-core.ts";

const readme = topics("readme", fs.readFileSync("README.md", "utf8"));
const index = DOCS.flatMap((d) => topics(d.key, fs.readFileSync(d.file, "utf8"))).map((t) => ({ doc: t.doc, id: t.id, anchors: anchorsIn(t) }));
const anchors = new Set(readme.flatMap((t) => [t.id, ...anchorsIn(t)]));

test("headings get GitHub's anchors", () => {
  assert.equal(slug("Changes since authorization (CA-7, CM-3, CM-4)"), "changes-since-authorization-ca-7-cm-3-cm-4");
  assert.equal(slug("Policy and procedure library (the -1 controls)"), "policy-and-procedure-library-the--1-controls");
  assert.equal(slug("POA&M across systems"), "poam-across-systems");
});

test("inline: bold, italics, code, links, escapes, and raw HTML left out", () => {
  const c = inline("A **bold _x_** `a*b` [link](docs/X.md#y) *it* \\*not\\* <img src=x> snake_case_name end");
  assert.deepEqual(c.map((x) => x.t), ["text", "b", "text", "code", "text", "link", "text", "i", "text"]);
  assert.equal(plain(c), "A bold x a*b link it *not*  snake_case_name end");
});

test("blocks: headings, nested lists, tables, code, quotes and paragraphs", () => {
  const b = parse([
    "# Title", "", "Para one", "continues.", "", "- a", "  - a1", "  - a2", "- b", "", "1. one", "2. two", "",
    "| H1 | H2 |", "| --- | --- |", "| x \\| y | z |", "", "```", "code **raw**", "```", "", "> quoted", "", "## Section",
  ].join("\n"));
  assert.deepEqual(b.map((x) => x.t), ["h", "p", "ul", "ol", "table", "pre", "quote", "h"]);
  const ul = b[2] as Extract<Block, { t: "ul" | "ol" }>;
  assert.equal(ul.items.length, 2);
  assert.equal((ul.items[0].sub[0] as Extract<Block, { t: "ul" | "ol" }>).items.length, 2);
  assert.equal(plain((b[1] as Extract<Block, { t: "p" }>).c), "Para one continues.");
  const t = b[4] as Extract<Block, { t: "table" }>;
  assert.equal(plain(t.rows[0][0]), "x | y");
  assert.equal((b[5] as Extract<Block, { t: "pre" }>).v, "code **raw**");
});

test("the README splits into topics with unique ids, and every document parses", () => {
  assert.ok(readme.length > 50);
  assert.equal(new Set(readme.map((t) => t.id)).size, readme.length);
  assert.equal(readme[0].id, "overview");
  for (const d of DOCS) assert.ok(topics(d.key, fs.readFileSync(d.file, "utf8")).length > 0, d.file);
});

test("links go to the topic holding the anchor, other documents, or nowhere for source files", () => {
  assert.deepEqual(resolveLink("#calendar-of-due-dates", "readme", index), { kind: "help", href: "/help/readme/calendar-of-due-dates" });
  assert.deepEqual(resolveLink("#nist-sp-800-171-and-cmmc", "readme", index), { kind: "help", href: "/help/readme/what-it-covers#nist-sp-800-171-and-cmmc" });
  assert.equal(resolveLink("docs/FRAMEWORKS.md", "readme", index).href, "/help/frameworks");
  assert.equal(resolveLink("INTEGRATIONS.md", "grc-sync", index).href, "/help/integrations");
  assert.equal(resolveLink("https://example.test/x", "readme", index).kind, "web");
  assert.equal(resolveLink("src/lib/oscal.ts", "readme", index).kind, "none");
});

test("every link in the shipped documents resolves (no dead help links)", () => {
  const dead: string[] = [];
  const walk = (doc: string, b: Block[]) => {
    for (const x of b) {
      const inl = x.t === "h" || x.t === "p" ? [x.c] : x.t === "table" ? [...x.head, ...x.rows.flat()] : x.t === "ul" || x.t === "ol" ? x.items.map((i) => i.c) : [];
      const scan = (c: ReturnType<typeof inline>) => c.forEach((y) => { if (y.t === "link") { const [f, h] = y.href.split("#"); const r = resolveLink(y.href, doc, index); if (r.kind === "help" && h && !r.href.includes(h) && !index.some((t) => t.doc === r.href.split("/")[2] && t.anchors.includes(h))) dead.push(`${doc}: ${y.href}`); void f; } else if (y.t !== "text" && y.t !== "code") scan(y.c); });
      inl.forEach(scan);
      if (x.t === "quote") walk(doc, x.c);
      if (x.t === "ul" || x.t === "ol") x.items.forEach((i) => walk(doc, i.sub));
    }
  };
  for (const d of DOCS) for (const t of topics(d.key, fs.readFileSync(d.file, "utf8"))) walk(d.key, t.blocks);
  assert.deepEqual(dead, []);
});

test("search finds every word, title matches first, with a snippet", () => {
  const hits = search(readme, "calendar outlook");
  assert.equal(hits[0].id, "calendar-of-due-dates");
  assert.ok(hits[0].snippet.length > 20);
  assert.deepEqual(search(readme, "x"), [], "one-letter words are ignored");
  assert.deepEqual(search(readme, "zzqqxxnotaword"), []);
});

test("pages map to help topics that exist in the README", () => {
  for (const [, a] of PAGE_HELP) assert.ok(anchors.has(a), `no README heading for ${a}`);
  assert.equal(helpFor("/systems/12/authorize/changes"), "changes-since-authorization-ca-7-cm-3-cm-4");
  assert.equal(helpFor("/systems/12/authorize"), "authorization-decision-document");
  assert.equal(helpFor("/systems/12/poam/57"), "poam-across-systems");
  assert.equal(helpFor("/systems/12"), "a-systems-pages");
  assert.equal(helpFor("/my-work/"), "owners-and-my-work");
  assert.equal(helpFor("/"), null);
  assert.equal(helpFor("/systemsx"), null);
});

test("guides: steps point at real topics, the right guides come first, and links fill in a system", () => {
  for (const g of GUIDES) for (const s of g.steps) assert.ok(anchors.has(s.anchor), `${g.id}: no README heading for ${s.anchor}`);
  assert.equal(new Set(GUIDES.map((g) => g.id)).size, GUIDES.length);
  const r = guidesFor(["ISSO", "AODR"], false);
  assert.deepEqual(r.mine.map((g) => g.id), ["isso", "ao"]);
  assert.ok(!r.other.some((g) => r.mine.includes(g)));
  assert.deepEqual(guidesFor([], true).mine.map((g) => g.id), ["admin"]);
  assert.equal(stepHref("/systems/{sys}/poam", 7), "/systems/7/poam");
  assert.equal(stepHref("/systems/{sys}/poam", null), "/systems");
  assert.equal(stepHref("/my-work", null), "/my-work");
});

test("more specific pages come before the page they sit under", () => {
  assert.equal(helpFor("/systems/3/implement/quality"), "statement-quality-checks-s-4-i-1");
  assert.equal(helpFor("/systems/3/diagram"), "boundary-and-data-flow-diagram-pl-2-ca-3-cm-8");
});
