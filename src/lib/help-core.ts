// In-app help: the README and docs/*.md read as help topics, offline, with links from each page to its topic and a
// first-week guide for each role. A small Markdown reader for what these files use (headings, paragraphs, nested
// lists, tables, code blocks, quotes, bold, italics, code and links); raw HTML is left out. Pure.

export type Inline =
  | { t: "text"; v: string } | { t: "b"; c: Inline[] } | { t: "i"; c: Inline[] } | { t: "code"; v: string }
  | { t: "link"; href: string; c: Inline[] };
export type ListItem = { c: Inline[]; sub: Block[] };
export type Block =
  | { t: "h"; level: number; id: string; c: Inline[]; text: string }
  | { t: "p"; c: Inline[] }
  | { t: "ul" | "ol"; items: ListItem[] }
  | { t: "table"; head: Inline[][]; rows: Inline[][][] }
  | { t: "pre"; v: string }
  | { t: "quote"; c: Block[] };

/** GitHub's heading anchors: lower case, punctuation dropped, spaces to dashes. */
export function slug(text: string): string {
  return text.toLowerCase().replace(/<[^>]+>/g, "").replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");
}

/** Inline Markdown: `code`, **bold**, *italic* / _italic_, [text](href). */
export function inline(s: string): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  const flush = () => { if (buf) { out.push({ t: "text", v: buf }); buf = ""; } };
  let i = 0;
  while (i < s.length) {
    const ch = s.charAt(i), rest = s.slice(i);
    if (ch === "\\" && i + 1 < s.length && /[\\`*_[\]()#+\-.!|<>]/.test(s.charAt(i + 1))) { buf += s.charAt(i + 1); i += 2; continue; }
    if (ch === "`") {
      const end = s.indexOf("`", i + 1);
      if (end > i) { flush(); out.push({ t: "code", v: s.slice(i + 1, end) }); i = end + 1; continue; }
    }
    if (rest.startsWith("**")) {
      const end = s.indexOf("**", i + 2);
      if (end > i + 2) { flush(); out.push({ t: "b", c: inline(s.slice(i + 2, end)) }); i = end + 2; continue; }
    }
    if ((ch === "*" || ch === "_") && s.charAt(i + 1) && s.charAt(i + 1) !== " " && (ch === "*" || i === 0 || /[\s(]/.test(s.charAt(i - 1)))) {
      const re = ch === "*" ? /\*(?!\*)/g : /_(?=[\s.,;:!?)]|$)/g;
      re.lastIndex = i + 1;
      const m = re.exec(s);
      if (m && m.index > i + 1) { flush(); out.push({ t: "i", c: inline(s.slice(i + 1, m.index)) }); i = m.index + 1; continue; }
    }
    if (ch === "[") {
      const m = /^\[((?:[^\][]|\[[^\]]*\])*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/.exec(rest);
      if (m) { flush(); out.push({ t: "link", href: m[2] ?? "", c: inline(m[1] ?? "") }); i += m[0].length; continue; }
    }
    if (ch === "<") {
      const m = /^<\/?[a-zA-Z][^>]*>/.exec(rest);
      if (m) { i += m[0].length; continue; } // raw HTML is dropped
    }
    buf += ch; i++;
  }
  flush();
  return out;
}

/** Plain text of inline content, for search and headings. */
export function plain(c: Inline[]): string {
  return c.map((x) => (x.t === "text" || x.t === "code" ? x.v : plain(x.c))).join("");
}

const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((x) => x.trim().replace(/\\\|/g, "|"));
const isRule = (line: string) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line);
const listRe = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/;

/** Block Markdown. */
export function parse(md: string): Block[] {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  return blocks(lines);
}

function blocks(lines: string[]): Block[] {
  const out: Block[] = [];
  const at = (k: number) => lines[k] ?? ""; // every read is guarded by k < lines.length
  let i = 0;
  while (i < lines.length) {
    const line = at(i);
    if (!line.trim()) { i++; continue; }
    // Code fence
    const fence = /^\s*(```|~~~)/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !at(i).trim().startsWith(fence[1] ?? "")) body.push(at(i++));
      i++;
      out.push({ t: "pre", v: body.join("\n") });
      continue;
    }
    // Heading
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      const [, hashes = "", title = ""] = h, c = inline(title), text = plain(c);
      out.push({ t: "h", level: hashes.length, id: slug(text), c, text });
      i++; continue;
    }
    // Raw HTML line (an image, a comment): left out
    if (/^\s*<[^>]+>\s*$/.test(line) || /^\s*<!--/.test(line)) { i++; continue; }
    // Quote
    if (/^\s*>/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^\s*>/.test(at(i))) body.push(at(i++).replace(/^\s*>\s?/, ""));
      out.push({ t: "quote", c: blocks(body) });
      continue;
    }
    // Table
    if (line.includes("|") && i + 1 < lines.length && isRule(at(i + 1))) {
      const head = cells(line).map(inline);
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && at(i).includes("|") && at(i).trim()) rows.push(cells(at(i++)).map(inline));
      out.push({ t: "table", head, rows });
      continue;
    }
    // List
    const li = listRe.exec(line);
    if (li) {
      const indent = (li[1] ?? "").length, ordered = /\d/.test(li[2] ?? "");
      const items: ListItem[] = [];
      while (i < lines.length) {
        const m = listRe.exec(at(i));
        if (!m || (m[1] ?? "").length !== indent) break;
        const text = [m[3] ?? ""];
        const sub: string[] = [];
        i++;
        while (i < lines.length) {
          const l = at(i);
          if (!l.trim()) {
            // A blank line ends the item unless the list (or its sub-list) carries on after it
            const next = lines.slice(i + 1).find((x) => x.trim());
            const nm = next ? listRe.exec(next) : null;
            if (nm && ((nm[1] ?? "").length > indent || ((nm[1] ?? "").length === indent && /\d/.test(nm[2] ?? "") === ordered))) { i++; continue; }
            break;
          }
          const lm = listRe.exec(l);
          if (lm && (lm[1] ?? "").length <= indent) break;
          const lead = l.length - l.trimStart().length;
          if (lm || sub.length) { sub.push(l.slice(Math.min(lead, indent + 2))); i++; continue; }
          if (lead > indent || !/^\s*(#|\||>|```)/.test(l)) { text.push(l.trim()); i++; continue; }
          break;
        }
        items.push({ c: inline(text.join(" ")), sub: blocks(sub) });
      }
      out.push({ t: ordered ? "ol" : "ul", items });
      continue;
    }
    // Paragraph
    const para: string[] = [];
    while (i < lines.length && at(i).trim() && !/^(#{1,6})\s/.test(at(i)) && !listRe.test(at(i)) && !/^\s*(```|~~~|>)/.test(at(i))
      && !(at(i).includes("|") && i + 1 < lines.length && isRule(at(i + 1)))) para.push(at(i++).trim());
    if (para.length) out.push({ t: "p", c: inline(para.join(" ")) });
    else i++;
  }
  return out;
}

/** Plain text of blocks, for search. */
export function blockText(b: Block[]): string {
  return b.map((x) => {
    switch (x.t) {
      case "h": return x.text;
      case "p": return plain(x.c);
      case "ul": case "ol": return x.items.map((it) => `${plain(it.c)} ${blockText(it.sub)}`).join(" ");
      case "table": return [...x.head, ...x.rows.flat()].map(plain).join(" ");
      case "pre": return x.v;
      case "quote": return blockText(x.c);
    }
  }).join("\n");
}

/** A help document: the README, or one of docs/*.md. */
export type Doc = { key: string; file: string; title: string };
export const DOCS: Doc[] = [
  { key: "readme", file: "README.md", title: "RAMP manual" },
  { key: "frameworks", file: "docs/FRAMEWORKS.md", title: "Frameworks and profiles" },
  { key: "integrations", file: "docs/INTEGRATIONS.md", title: "Security tool integrations" },
  { key: "coverage", file: "docs/COVERAGE.md", title: "What is covered" },
  { key: "connected-reporting", file: "docs/CONNECTED-REPORTING.md", title: "Connected posture reporting" },
  { key: "grc-sync", file: "docs/GRC-SYNC-DESIGN.md", title: "GRC tool sync (design)" },
  { key: "accessibility", file: "docs/ACCESSIBILITY.md", title: "Accessibility" },
];

/** A topic: one "##" section of a document, with everything under it. */
export type Topic = { doc: string; id: string; title: string; blocks: Block[]; text: string };

/** Split a document at its "##" headings. What comes before the first one is the "overview" topic. */
export function topics(doc: string, md: string): Topic[] {
  const all = parse(md);
  const out: Topic[] = [];
  let cur: Topic = { doc, id: "overview", title: "Overview", blocks: [], text: "" };
  for (const b of all) {
    if (b.t === "h" && b.level <= 2) {
      // The document's own title names its overview; a later top-level heading starts a topic like "##" does.
      if (b.level === 1 && !cur.blocks.length && !out.length) { cur.title = b.text === "RAMP" ? "Overview" : b.text; continue; }
      if (cur.blocks.length) out.push(cur);
      cur = { doc, id: b.id, title: b.text, blocks: [], text: "" };
      continue;
    }
    cur.blocks.push(b);
  }
  if (cur.blocks.length) out.push(cur);
  // Repeated headings get GitHub's -1, -2 suffixes
  const seen = new Map<string, number>();
  for (const t of out) { const n = seen.get(t.id) ?? 0; seen.set(t.id, n + 1); if (n) t.id = `${t.id}-${n}`; t.text = `${t.title}\n${blockText(t.blocks)}`; }
  return out;
}

/** Every heading id inside a topic (for anchors that point inside one). */
export function anchorsIn(t: Topic): string[] {
  const ids: string[] = [];
  const walk = (b: Block[]) => { for (const x of b) { if (x.t === "h") ids.push(x.id); if (x.t === "quote") walk(x.c); if (x.t === "ul" || x.t === "ol") x.items.forEach((it) => walk(it.sub)); } };
  walk(t.blocks);
  return ids;
}

/**
 * Where a link in a help document goes: a web address stays as it is (shown as text in air-gapped mode by the page), a
 * link to another help document or an anchor goes to the topic that holds it, and a link to a source file has no page.
 */
export function resolveLink(href: string, fromDoc: string, index: { doc: string; id: string; anchors: string[] }[]): { kind: "web" | "help" | "none"; href: string } {
  if (/^https?:\/\//i.test(href)) return { kind: "web", href };
  if (/^mailto:/i.test(href)) return { kind: "none", href };
  const [file, hash = ""] = href.split("#");
  let doc = fromDoc;
  if (file) {
    const name = file.replace(/^\.\//, "").replace(/^\.\.\//, "");
    const d = DOCS.find((x) => x.file === name || x.file === `docs/${name}` || x.file.endsWith(`/${name}`));
    if (!d) return { kind: "none", href };
    doc = d.key;
  }
  const inDoc = index.filter((t) => t.doc === doc);
  if (!hash) return { kind: "help", href: `/help/${doc}` };
  const t = inDoc.find((x) => x.id === hash) ?? inDoc.find((x) => x.anchors.includes(hash));
  if (!t) return { kind: "help", href: `/help/${doc}` };
  return { kind: "help", href: `/help/${doc}/${t.id}${t.id === hash ? "" : `#${hash}`}` };
}

export type Hit = { doc: string; id: string; title: string; snippet: string; score: number };

/** Topics matching every word of the query, title matches first, with a snippet around the first match. */
export function search(all: Topic[], query: string, limit = 30): Hit[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 1).slice(0, 8);
  if (!words.length) return [];
  const hits: Hit[] = [];
  for (const t of all) {
    const low = t.text.toLowerCase();
    if (!words.every((w) => low.includes(w))) continue;
    const title = t.title.toLowerCase();
    const score = words.reduce((a, w) => a + (title.includes(w) ? 10 : 0) + Math.min(5, low.split(w).length - 1), 0);
    const at = low.indexOf(words[0] ?? "", title.length); // words is not empty here
    const from = Math.max(0, (at < 0 ? 0 : at) - 80);
    const snippet = (from ? "…" : "") + t.text.slice(from, from + 220).replace(/\s+/g, " ").trim() + "…";
    hits.push({ doc: t.doc, id: t.id, title: t.title, snippet, score });
  }
  return hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit);
}

/**
 * The help topic for a page, by its path. The first pattern that matches wins; `:id` is any number. Topics are README
 * section ids (tests check each still exists).
 */
export const PAGE_HELP: [string, string][] = [
  ["/systems/:id/authorize/changes", "changes-since-authorization-ca-7-cm-3-cm-4"],
  ["/systems/:id/authorize", "authorization-decision-document"],
  ["/systems/:id/categorize", "what-it-covers"],
  ["/systems/:id/select/template", "system-templates-s-1-s-2-s-3"],
  ["/systems/:id/select", "sp-800-53-rev-4-or-rev-5"],
  ["/systems/:id/controls/copy", "reusing-implementation-statements-s-4-i-1"],
  ["/systems/:id/controls", "changing-several-controls-at-once-s-3-i-1"],
  ["/systems/:id/implement/quality", "statement-quality-checks-s-4-i-1"],
  ["/systems/:id/implement", "reusing-implementation-statements-s-4-i-1"],
  ["/systems/:id/assess", "assessment-progress-ca-2"],
  ["/systems/:id/poam", "poam-across-systems"],
  ["/systems/:id/monitor", "change-control-cm-3-cm-4"],
  ["/systems/:id/conmon", "continuous-monitoring-reports-ca-7-pm-31"],
  ["/systems/:id/schedule", "rmf-schedule-ato-timeline"],
  ["/systems/:id/evidence", "evidence-requests-ca-2"],
  ["/systems/:id/artifacts", "artifacts-versions-and-reviews"],
  ["/systems/:id/reports", "word-copies-of-the-reports"],
  ["/systems/:id/emass", "emass-rest-api-push"],
  ["/systems/:id/threats/models", "threat-model-worksheets-ra-3-sa-8-sa-112"],
  ["/systems/:id/threats", "threat-modeling-with-mitre-attck-ra-3-pm-16"],
  ["/systems/:id/risks", "risk-register-ra-3-pm-9-pm-28"],
  ["/systems/:id/supply-chain", "supply-chain-risk-management-sr-3-sr-4-sr-5-sr-6-sr-11"],
  ["/systems/:id/crypto", "cryptographic-inventory-sc-13-sp-800-171-31311-post-quantum-migration"],
  ["/systems/:id/contingency", "contingency-planning-cp-2-cp-4-cp-6-through-cp-9"],
  ["/systems/:id/incidents", "incident-handling-and-reporting-ir-4-ir-5-ir-6-ir-8"],
  ["/systems/:id/pentest", "penetration-testing-and-red-team-exercises-ca-8"],
  ["/systems/:id/prepare", "registration-profile-p-18"],
  ["/systems/:id/diagram", "boundary-and-data-flow-diagram-pl-2-ca-3-cm-8"],
  ["/systems/:id", "a-systems-pages"],
  ["/systems/new", "running-it"],
  ["/systems", "a-systems-pages"],
  ["/inbox", "owners-and-my-work"],
  ["/poam", "poam-across-systems"],
  ["/portfolio", "portfolio-report"],
  ["/reports", "reports-and-saved-views"],
  ["/metrics", "security-metrics"],
  ["/posture-reports", "posture-reports-to-the-organization-above"],
  ["/directives", "security-directives-si-5"],
  ["/threats/d3fend", "defensive-and-attack-catalogs-d3fend-atlas-capec-cwe-ra-3-sa-8-sa-11"],
  ["/threats/atlas", "defensive-and-attack-catalogs-d3fend-atlas-capec-cwe-ra-3-sa-8-sa-11"],
  ["/threats/capec", "defensive-and-attack-catalogs-d3fend-atlas-capec-cwe-ra-3-sa-8-sa-11"],
  ["/threats/cwe", "defensive-and-attack-catalogs-d3fend-atlas-capec-cwe-ra-3-sa-8-sa-11"],
  ["/threats/engage", "adversary-engagement-and-cvss-sc-26-sc-30-ra-5"],
  ["/threats/cvss", "adversary-engagement-and-cvss-sc-26-sc-30-ra-5"],
  ["/threats", "threat-modeling-with-mitre-attck-ra-3-pm-16"],
  ["/incidents", "incident-handling-and-reporting-ir-4-ir-5-ir-6-ir-8"],
  ["/pentest", "penetration-testing-and-red-team-exercises-ca-8"],
  ["/crypto", "cryptographic-inventory-sc-13-sp-800-171-31311-post-quantum-migration"],
  ["/certificates", "pki-certificates-sc-12-sc-17"],
  ["/facilities", "facilities-pe-2-pe-3-pe-18"],
  ["/integrations", "security-tool-integrations"],
  ["/search", "search"],
  ["/organization/templates", "system-templates-s-1-s-2-s-3"],
  ["/organization", "policy-and-procedure-library-the--1-controls"],
  ["/control-library", "framework-profiles-and-the-control-library"],
  ["/frameworks", "nist-sp-800-171-and-cmmc"],
  ["/admin/users", "bulk-account-provisioning-roster-import"],
  ["/admin/personnel", "personnel-security-ps-3-ps-6"],
  ["/admin/audit/review", "audit-record-review-au-6"],
  ["/admin/ramp-package", "authorizing-ramp-itself"],
  ["/admin/audit", "tamper-evident-audit-log-au-9"],
  ["/admin/training", "training-and-qualifications-at-2-at-3-at-4"],
  ["/admin/settings", "deploying-air-gapped-or-connected"],
  ["/account/two-factor", "two-factor-sign-in-ia-21-ia-22-ia-28"],
  ["/account", "api-for-scripts-and-integrations"],
];

/** The README topic for a path, or null. */
export function helpFor(pathname: string): string | null {
  const p = pathname.replace(/\/+$/, "") || "/";
  for (const [pat, topic] of PAGE_HELP) {
    const re = new RegExp(`^${pat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/:id/g, "\\d+")}(?:/.*)?$`);
    if (re.test(p)) return topic;
  }
  return null;
}
