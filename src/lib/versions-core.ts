// Version ordering and affected-version ranges, for finding which systems run an affected release of a package
// (SR-4, SI-2, SI-5). Pure.
//
// Versions come from SBOMs and inventories of every ecosystem (Maven, npm, PyPI, NuGet, Debian, RPM, vendor products),
// so the ordering is deliberately general rather than one ecosystem's rules:
//  - numbers compare as numbers (2.10 is after 2.9), and missing trailing parts count as zero (2.0 equals 2.0.0);
//  - pre-release words (dev, alpha, beta, milestone, rc, preview, snapshot) come before the release they lead to
//    (2.0-beta9 is before 2.0). A lone a, b or m counts as one only when a number follows (1.0a1), so OpenSSL's 1.1.1k
//    stays after 1.1.1;
//  - other words after a version come after it (1.0-sp1 is after 1.0; 2.3.4-1ubuntu1 is after 2.3.4);
//  - an epoch (1:2.3) outranks everything else, and a leading v is ignored.
// A version with no digits at all ("latest", "unknown") can't be placed, so a range can't say whether it is affected.

const PRE: Record<string, number> = { dev: 0, alpha: 1, a: 1, beta: 2, b: 2, milestone: 3, m: 3, rc: 4, cr: 4, pre: 4, preview: 4, snapshot: 5 };
/** Words that mean the release itself (1.0.Final, 1.0-GA). */
const RELEASE = new Set(["final", "ga", "release"]);

type Tok = number | string;
type Parsed = { epoch: number; toks: Tok[] };

function parse(v: string): Parsed | null {
  let s = v.trim().toLowerCase().replace(/^v(?=\d)/, "");
  if (!/\d/.test(s)) return null;
  let epoch = 0;
  const e = /^(\d+):(.+)$/.exec(s);
  if (e) { epoch = Number(e[1]); s = e[2] ?? s; }
  const toks = (s.match(/\d+|[a-z]+/g) ?? []).map((t): Tok => (/^\d+$/.test(t) ? Number(t) : t)).filter((t) => !(typeof t === "string" && RELEASE.has(t)));
  return toks.length ? { epoch, toks } : null;
}

const isPre = (toks: Tok[], i: number) => {
  const t = toks[i];
  return typeof t === "string" && t in PRE && (t.length > 1 || typeof toks[i + 1] === "number");
};

/** Where a token sorts at its position: a pre-release word, then the end of the version (or a zero), then other words, then numbers above zero. */
function klass(toks: Tok[], i: number): number {
  const t = toks[i];
  if (t === undefined || t === 0) return 1;
  if (typeof t === "number") return 3;
  return isPre(toks, i) ? 0 : 2;
}

function cmpAt(a: Tok[], b: Tok[], i: number): number {
  const ka = klass(a, i), kb = klass(b, i);
  if (ka !== kb) return ka < kb ? -1 : 1;
  const x = a[i], y = b[i];
  if (ka === 3) return (x as number) < (y as number) ? -1 : (x as number) > (y as number) ? 1 : 0;
  if (ka === 0) { const d = (PRE[x as string] ?? NaN) - (PRE[y as string] ?? NaN); return d < 0 ? -1 : d > 0 ? 1 : 0; } // rc and cr, a and alpha are the same stage
  if (ka === 2) return (x as string) < (y as string) ? -1 : (x as string) > (y as string) ? 1 : 0;
  return 0;
}

/** -1, 0 or 1 as a is before, the same as, or after b; null when either has no digits to place it by. */
export function compareVersions(a: string, b: string): -1 | 0 | 1 | null {
  const x = parse(a), y = parse(b);
  if (!x || !y) return null;
  if (x.epoch !== y.epoch) return x.epoch < y.epoch ? -1 : 1;
  for (let i = 0, n = Math.max(x.toks.length, y.toks.length); i < n; i++) {
    const c = cmpAt(x.toks, y.toks, i);
    if (c) return c as -1 | 1;
  }
  return 0;
}

export type Op = "<" | "<=" | ">" | ">=" | "=" | "!=" | "prefix";
export type Constraint = { op: Op; v: string };
/** Alternatives, any of which may match; every constraint in an alternative must hold. */
export type Range = Constraint[][];

const WORD_OPS: [RegExp, Op][] = [[/^(before|prior to|below|earlier than)\s+/i, "<"], [/^(after|later than)\s+/i, ">"], [/^(up to|through|thru)\s+/i, "<="], [/^(from|since)\s+/i, ">="]];

/**
 * Read an affected-version range as advisories write it.
 * - Operators: <2.17.1, >=2.0-beta9 <2.15.0 (all must hold), =2.14.1 or just 2.14.1, !=2.16.0.
 * - Words: "before 2.17.1", "prior to 2.17.1", "up to 2.14.1", "from 2.0".
 * - Spans: "2.0-beta9 - 2.14.1" or "2.0 to 2.14.1" (both ends included).
 * - Wildcards: 2.14.x or 2.14.* (every 2.14 release).
 * - Alternatives separated by || or a comma: ">=2.0 <2.15.0, 2.16.0".
 */
export function parseRange(text: string): { range: Range; error?: string } {
  const range: Range = [];
  for (const alt0 of text.split(/\|\||,/)) {
    let alt = alt0.trim();
    if (!alt) continue;
    const span = /^(\S+)\s+(?:-|to|through|thru)\s+(\S+)$/i.exec(alt);
    if (span?.[1] && span[2] && parse(span[1]) && parse(span[2])) { range.push([{ op: ">=", v: span[1] }, { op: "<=", v: span[2] }]); continue; }
    for (const [re, op] of WORD_OPS) if (re.test(alt)) { alt = op + alt.replace(re, ""); break; }
    const out: Constraint[] = [];
    for (const part of alt.replace(/(<=|>=|==|!=|<|>|=)\s+/g, "$1").split(/\s+/)) {
      const m = /^(<=|>=|==|!=|<|>|=)?(.+)$/.exec(part)!;
      const op = (m[1] === "==" ? "=" : m[1] ?? "=") as Op, v = m[2] ?? "";
      const wild = /^(.*\d)(?:[.-][x*]|\*)$/i.exec(v); // 2.14.x, 2.14.*, 2.14* (not 1.1.1x, a letter release)
      if (wild?.[1] && op === "=") { out.push({ op: "prefix", v: wild[1] }); continue; }
      if (!parse(v)) return { range: [], error: `"${part}" is not a version.` };
      out.push({ op, v });
    }
    if (out.length) range.push(out);
  }
  return { range };
}

function holds(version: string, c: Constraint): boolean | null {
  if (c.op === "prefix") {
    const x = parse(version), p = parse(c.v);
    if (!x || !p) return null;
    return x.epoch === p.epoch && p.toks.every((_, i) => cmpAt(x.toks, p.toks, i) === 0);
  }
  const d = compareVersions(version, c.v);
  if (d === null) return null;
  return c.op === "<" ? d < 0 : c.op === "<=" ? d <= 0 : c.op === ">" ? d > 0 : c.op === ">=" ? d >= 0 : c.op === "=" ? d === 0 : d !== 0;
}

/** Whether the version is in the range: true or false, or null when the version can't be placed (blank, or no digits). */
export function inRange(version: string, range: Range): boolean | null {
  if (!parse(version)) return null;
  return range.some((alt) => alt.every((c) => holds(version, c) === true));
}

/** The range written back in operator form, for headings and exports. */
export function rangeText(range: Range): string {
  return range.map((alt) => alt.map((c) => (c.op === "prefix" ? `${c.v}.*` : c.op === "=" ? c.v : `${c.op}${c.v}`)).join(" ")).join(" || ");
}
