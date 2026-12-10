import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { blocks, sectionFor, type ScopingGuide } from "../src/lib/cmmc-scoping-guide-core.ts";
import { CATEGORIES } from "../src/lib/cmmc-scope-core.ts";

const guide = (level: number) => JSON.parse(fs.readFileSync(new URL(`../data/frameworks/cmmc-scoping-l${level}.json`, import.meta.url), "utf8")) as ScopingGuide;

test("the bundled Level 1 scoping guide: DoD's sections in order, footnotes as notes, no running headers", () => {
  const g = guide(1);
  assert.equal(g.version, "2.13"); assert.equal(g.document, "DoD-CIO-00005");
  assert.match(g.source, /SHA-256 fef1da3962dc1ba4f98ebdd41bb71bdaf17bcaf9cc0359bbd5dbe14b807c8cad/);
  assert.deepEqual(g.sections.map((s) => s.heading), ["Introduction", "Purpose and Audience", "Identifying the CMMC Assessment Scope", "Level 1 Assessment Scope", "In-Scope Assets", "Out-of-Scope Assets", "Specialized Assets", "Additional Guidance on Level 1 Scoping"]);
  const by = new Map(g.sections.map((s) => [s.id, s]));
  assert.match(by.get("introduction")!.text, /CMMC Scoping Guide – Level 2 document/, "a number is not taken for a footnote mark off its footnote's page");
  assert.match(by.get("in-scope-assets")!.text, /\(FCI\)\.\n\n• Process – FCI is used by an asset[^\n]+\n• Store – [^\n]+\n• Transmit – [^\n]+\n\nThese assets are part of the CMMC Assessment Scope/);
  assert.match(by.get("specialized-assets")!.text, /\n• Operational Technology \(OT\) means programmable/, "footnote mark 1 removed");
  assert.match(by.get("specialized-assets")!.text, /\n\nNote 1: Operational Technology includes hardware and software/);
  assert.match(by.get("additional-guidance-on-level-1-scoping")!.text, /\n\nNote 2: It is recommended that an OSA develop a SSP as a best practice at Level 1\./);
  assert.ok(!g.sections.some((s) => /CMMC Assessment Scope – Level \d \||intentionally left blank|NOTICES/.test(s.text)));
});

test("each Level 1 and 2 asset category points at a section of the bundled guide; Level 3 has none", () => {
  for (const level of [1, 2] as const) {
    if (!fs.existsSync(new URL(`../data/frameworks/cmmc-scoping-l${level}.json`, import.meta.url))) continue;
    const ids = new Set(guide(level).sections.map((s) => s.id));
    for (const c of [...CATEGORIES, "ESP" as const]) { const s = sectionFor(level, c); if (s) assert.ok(ids.has(s), `Level ${level} ${c} → ${s}`); }
  }
  assert.equal(sectionFor(1, "Security Protection Asset"), null);
  assert.equal(sectionFor(3, "CUI Asset"), null);
});

test("a section's text becomes paragraphs and bullet lists with sub-items", () => {
  assert.deepEqual(blocks("Intro:\n• one\n  ◦ a\n  ◦ b\n• two\n\nAfter."), [
    { kind: "p", text: "Intro:" }, { kind: "ul", items: [{ text: "one", sub: ["a", "b"] }, { text: "two", sub: [] }] }, { kind: "p", text: "After." },
  ]);
});
