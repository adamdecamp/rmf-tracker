// Handling boundary for imported security data (AC-4, AC-16, SC-16, IR-9): which markings this instance may hold, and a
// spillage indicator ("dirty word") screen. Pure, so it is unit-tested directly.

/** Normalize a marking for comparison: case, spacing, and spacing around "/", "//" and the commas of "REL TO USA, AUS". */
export const normMarking = (s: string) => s.trim().toUpperCase().replace(/\s+/g, " ").replace(/\s*\/\/\s*/g, "//").replace(/\s*\/\s*/g, "/").replace(/\s*,\s*/g, ", ");

/** One entry per line. Commas are kept, since markings such as "REL TO USA, AUS" contain them. Blank lines and duplicates are dropped. */
export function parseLines(text: string, maxItems = 50, maxLen = 120): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const v = raw.trim();
    if (!v || out.includes(v)) continue;
    if (v.length > maxLen) throw new Error(`"${v.slice(0, 40)}…" is longer than ${maxLen} characters.`);
    out.push(v);
  }
  if (out.length > maxItems) throw new Error(`At most ${maxItems} entries.`);
  return out;
}

/**
 * Why a marking can't be held here, or null. With no authorized list the boundary is not enforced. When it is, an unmarked
 * record is refused too: unknown handling is not assumed to be the lowest.
 */
export function markingProblem(marking: string | null | undefined, allowed: string[], what = "This data"): string | null {
  if (!allowed.length) return null;
  const list = allowed.join("; ");
  if (!marking || !marking.trim()) return `${what} has no handling marking. This instance only holds data marked: ${list}.`;
  const ok = new Set(allowed.map(normMarking));
  return ok.has(normMarking(marking)) ? null : `${what} is marked "${marking.trim()}", which is not on this instance's authorized list (${list}).`;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Spillage indicators found in text: case-sensitive, as banner markings are written in capitals, and not part of a longer
 * word or code (so "SECRET" does not match "SECRETS" or "client_SECRET_ID"). Returns 1-based positions in the list, so
 * audit records and emails can say which entries matched without repeating terms that may themselves be sensitive.
 */
export function findIndicators(text: string, words: string[]): number[] {
  const hits: number[] = [];
  words.forEach((w, i) => {
    if (!w) return;
    // A boundary is needed only at an end of the term that is itself a letter or digit: "SECRET//" must still match
    // "SECRET//NOFORN", while "SECRET" must not match inside "SECRETS".
    const word = /[A-Za-z0-9_]/;
    // A space in a term matches any run of white space, so "TOP SECRET" is still found wrapped onto two lines, with a
    // double space or with a non-breaking space.
    const body = w.trim().split(/\s+/).map(esc).join("\\s+");
    const re = new RegExp(`${word.test(w.charAt(0)) ? "(?<![A-Za-z0-9_])" : ""}${body}${word.test(w.charAt(w.length - 1)) ? "(?![A-Za-z0-9_])" : ""}`);
    if (re.test(text)) hits.push(i + 1);
  });
  return hits;
}

/**
 * Indicators found in raw file text. JSON and similar formats escape line breaks ("\n"), slashes ("\/") and other
 * characters ("S"), which would hide a term or break its boundary, so the text is also screened with those decoded.
 */
export function findIndicatorsInText(text: string, words: string[]): number[] {
  // One pass, so an escaped backslash followed by "n" stays a backslash and the letter n.
  const decoded = text.replace(/\\(u[0-9a-fA-F]{4}|[nrt\\/"'])/g, (_, g: string) =>
    g[0] === "u" && g.length === 5 ? String.fromCharCode(parseInt(g.slice(1), 16)) : g === "n" || g === "r" || g === "t" ? "\n" : g);
  return [...new Set([...findIndicators(text, words), ...(decoded === text ? [] : findIndicators(decoded, words))])].sort((a, b) => a - b);
}

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim();

/**
 * Markings a STIG Viewer checklist (.ckl) carries about itself: the asset's MARKING element and each STIG's
 * "classification" (STIG_INFO SI_DATA). Other formats carry no marking of their own, so they rely on the indicator screen.
 */
export function cklMarkings(xml: string): { marking: string[]; classification: string[] } {
  const marking = [...xml.matchAll(/<MARKING>([^<]*)<\/MARKING>/g)].map((m) => decode(m[1] ?? "")).filter(Boolean);
  const classification = [...xml.matchAll(/<SI_DATA>\s*<SID_NAME>\s*classification\s*<\/SID_NAME>\s*<SID_DATA>([^<]*)<\/SID_DATA>/g)].map((m) => decode(m[1] ?? "")).filter(Boolean);
  return { marking: [...new Set(marking)], classification: [...new Set(classification)] };
}

/** The first embedded marking in a checklist that is not authorized here, with a reason, or null. */
export function embeddedProblem(name: string, text: string, allowed: string[]): string | null {
  if (!allowed.length || !/\.ckl$/i.test(name)) return null;
  const m = cklMarkings(text);
  for (const v of m.marking) { const p = markingProblem(v, allowed, `${name}`); if (p) return p; }
  for (const v of m.classification) { const p = markingProblem(v, allowed, `A STIG in ${name}`); if (p) return p; }
  return null;
}
