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

test("the bundled Level 2 scoping guide: every category's section, Table 2 as bullets, the ESP rules nested, Table 1 left out", () => {
  const g = guide(2);
  assert.equal(g.document, "DoD-CIO-00006");
  assert.match(g.source, /SHA-256 377b7583/);
  assert.deepEqual(g.sections.map((s) => s.heading), ["Introduction", "Purpose and Audience", "Identifying the CMMC Assessment Scope", "CMMC Asset Categories", "Additional Guidance on Level 2 Scoping", "CUI Assets",
    "Security Protection Assets/Security Protection Data", "Contractor Risk Managed Assets", "Specialized Assets", "Out-of-Scope Assets", "Defining the CMMC Assessment Scope", "Separation Techniques",
    "External Service Provider Considerations", "Use Cases", "FCI and CUI in the Same Assessment Scope", "FCI and CUI in Different Assessment Scopes", "Use of Enclaves", "Security Protection Data"]);
  const by = new Map(g.sections.map((s) => [s.id, s]));
  assert.match(by.get("security-protection-assets-security-protection-data")!.text,
    /Table 2\. Security Protection Asset Examples:\n• People: Consultants who provide cybersecurity service; Managed service provider personnel who implement system maintenance; Enterprise network administrators\n• Technology: Cloud-based security solutions; Hosted Virtual Private Network \(VPN\) services; SIEM solutions\n• Facilities: Co-located data centers; Security Operations Centers \(SOCs\); OSA office buildings\n/);
  assert.match(by.get("external-service-provider-considerations")!.text, /\n• ESPs that are CSPs,\n  ◦ and store, process, or transmit CUI, must meet the FedRAMP requirements in DFARS clause 252\.204-7012\.\n  ◦ and do NOT store/);
  assert.match(by.get("specialized-assets")!.text, /\n\nNote 1: OT includes hardware and software/);
  assert.match(by.get("security-protection-assets-security-protection-data")!.text, /an OSA's assessed environment/, "entities decoded");
  assert.ok(!g.sections.some((s) => /Table 1\. CMMC Asset|Asset Description|OSA Requirements|CMMC Assessment Scope – Level \d \|/.test(s.text)), "Table 1 and running headers left out");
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
