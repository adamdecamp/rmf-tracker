// DoD's CMMC Scoping Guides (Level 1 and Level 2, version 2.13), bundled in data/frameworks/cmmc-scoping-l<level>.json by
// scripts/convert-cmmc-scoping-guide.mjs: the guide's sections in order, and which section explains each asset category.
// Pure: the server reads the file.
import type { Category, Level } from "./cmmc-scope-core";

export type GuideSection = { id: string; heading: string; depth: number; text: string };
export type ScopingGuide = { title: string; level: 1 | 2; version: string; published: string; document: string; publisher: string; source: string; license_note: string; sections: GuideSection[] };

/** The guide's section on an asset category at a level, by section id; null where the guide has none (Level 3 has no bundled guide). */
export function sectionFor(level: Level, c: Category | "ESP"): string | null {
  if (level === 1) return ({ "FCI Asset": "in-scope-assets", "CUI Asset": "in-scope-assets", "Specialized Asset": "specialized-assets", "Out-of-Scope Asset": "out-of-scope-assets", ESP: "additional-guidance-on-level-1-scoping" } as Record<string, string>)[c] ?? null;
  if (level === 2) return ({ "CUI Asset": "cui-assets", "Security Protection Asset": "security-protection-assets-security-protection-data", "Contractor Risk Managed Asset": "contractor-risk-managed-assets",
    "Specialized Asset": "specialized-assets", "Out-of-Scope Asset": "out-of-scope-assets", ESP: "external-service-provider-considerations" } as Record<string, string>)[c] ?? null;
  return null;
}

export type Block = { kind: "p"; text: string } | { kind: "ul"; items: { text: string; sub: string[] }[] };

/** A section's text as paragraphs and bullet lists (a "  ◦ " line is a sub-item of the bullet above it). */
export function blocks(text: string): Block[] {
  const out: Block[] = [];
  for (const chunk of text.split(/\n\n+/)) {
    let list: Extract<Block, { kind: "ul" }> | null = null;
    for (const line of chunk.split("\n")) {
      if (line.startsWith("• ")) { if (!list) { list = { kind: "ul", items: [] }; out.push(list); } list.items.push({ text: line.slice(2), sub: [] }); }
      else if (line.startsWith("  ◦ ") && list?.items.length) list.items.at(-1)!.sub.push(line.slice(4));
      else { list = null; if (line.trim()) out.push({ kind: "p", text: line.trim() }); }
    }
  }
  return out;
}
