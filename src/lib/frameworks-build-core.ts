// Converts the official NIST SP 800-171 and CMMC source files into the bundle at data/frameworks/frameworks.json.
// Pure (no file access): scripts/build-frameworks.mjs reads the files, and tests exercise the parsers on small extracts.
// Every requirement, objective, point value and POA&M rule comes from the source text; the build fails if a count
// the regulation states does not match what was parsed.

export type R2Req = { id: string; family: string; type: "basic" | "derived"; text: string; discussion: string; objectives: { id: string; text: string }[]; examine: string; interview: string; test: string };
export type StmtItem = { label: string; prose: string; items: StmtItem[] };
export type R3Req = {
  id: string; family: string; title: string; withdrawn: { how: string; to: string[] } | null;
  statement: StmtItem[]; discussion: string; objectives: { id: string; text: string }[]; examine: string; interview: string; test: string; controls: string[];
};
export type L1Req = { id: string; far: string; text: string; nist: string[] };
export type L2Req = { id: string; nist: string; points: number; partial: { points: number; when: string; poam: boolean } | null; ssp: boolean; poam: boolean; name: string | null };
export type L3Req = { id: string; text: string; odps: string[]; poam: boolean; name: string | null };
export type Source = { key: string; title: string; url: string; retrieved: string; sha256: string; bytes: number; version?: string; note?: string };

export type Bundle = {
  built: string;
  sources: Source[];
  r2: { families: { id: string; title: string; dd: string }[]; reqs: R2Req[] };
  r3: { title: string; version: string; published: string; families: { id: string; title: string }[]; reqs: R3Req[] };
  cmmc: {
    far_clause: string;
    l1: L1Req[]; l2: L2Req[]; l3: L3Req[];
    rules: { conditional_ratio: number; closeout_days: number; l2_max: number; l3_max: number; l2_total_points: number };
  };
};

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export const decode = (s: string) =>
  s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&(\w+);/g, (m, k) => ENT[k] ?? m);
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const num = (id: string) => id.split(/[.[\]]/).filter(Boolean).map((x) => (/^\d+$/.test(x) ? x.padStart(4, "0") : x)).join(".");
const byId = (a: { id: string }, b: { id: string }) => (num(a.id) < num(b.id) ? -1 : num(a.id) > num(b.id) ? 1 : 0);
const SMALL = new Set(["and", "of", "the", "for", "to", "in"]);
export const titleCase = (s: string) => s.toLowerCase().split(" ").map((w, i) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");

function must(cond: unknown, what: string): asserts cond {
  if (!cond) throw new Error(`Source check failed: ${what}`);
}

/* ---------------- eCFR XML ---------------- */

/** Each eCFR section (DIV8) as lines of plain text: paragraphs, headings and table rows each on a line, table cells split by " | ". */
export function ecfrSections(xml: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const m of xml.matchAll(/<DIV8 N="([^"]+)"[^>]*>([\s\S]*?)<\/DIV8>/g)) {
    const [, n = "", body = ""] = m;
    const t = body.replace(/<\/(P|HEAD|FP|TR|HD1|HD2|HD3|CAPTION)>/g, "\n").replace(/<\/(TD|TH)>/g, " | ").replace(/<br\s*\/?>/g, " ").replace(/<[^>]+>/g, "");
    out.set(n, decode(t).split("\n").map(squash).filter(Boolean));
  }
  return out;
}

/** CMMC identifiers in a run of text, normalized: the rule has a few typos such as "IA-L2-3.5.1" and "AC.L2- 3.1.19". */
export function cmmcIds(text: string, level: 2 | 3): string[] {
  const re = level === 2 ? /\b([A-Z]{2})[.-]\s?L2-\s?(3\.\d+\.\d+)(?![\d.]*e)/g : /\b([A-Z]{2})\.L3-(3\.\d+\.\d+e)/g;
  return [...text.matchAll(re)].map((m) => `${m[1]}.L${level}-${m[2]}`);
}

/** 32 CFR 170.24(c)(2)(i)(B): the 5-point and 3-point lists, the two partially effective requirements and the SSP requirement. */
export function parsePoints(lines: string[]) {
  const lists: Record<string, string[]> = { "5 basic": [], "5 derived": [], "3 basic": [], "3 derived": [] };
  let cur: 5 | 3 | null = null, partial: string[] = [], ssp: string[] = [];
  for (const l of lines) {
    if (/^\(1\) For NIST SP 800-171 R2 basic and derived security requirements/.test(l) && /five \(5\) points are subtracted/.test(l)) cur = 5;
    else if (/^\(2\) For basic and derived security requirements/.test(l) && /three \(3\) points are subtracted/.test(l)) cur = 3;
    else if (/^\(3\) All remaining derived security requirements/.test(l)) cur = null;
    else if (/^\(4\) Two derived security requirements/.test(l)) partial = cmmcIds(l.split("can be partially effective")[0] ?? "", 2);
    else if (/^\(5\) OSAs must have a System Security Plan/.test(l)) ssp = cmmcIds(l.split(" in place ")[0] ?? "", 2);
    else if (cur) {
      const m = l.match(/^\((i|ii)\) (Basic|Derived) security requirements\.(.*)$/);
      if (m) {
        const [, , kind = "", ids = ""] = m, key = `${cur} ${kind.toLowerCase()}`, list = lists[key];
        if (!list) throw new Error(`No list for ${key}`);
        list.push(...cmmcIds(ids, 2));
      }
    }
  }
  return { lists, partial, ssp };
}

/** 32 CFR 170.21(a)(2)(iii) and (a)(3)(ii): requirements that may never be on a POA&M, with the short names the rule gives them. */
export function parsePoamExclusions(lines: string[]) {
  const l2: { id: string; name: string }[] = [], l3: { id: string; name: string }[] = [];
  let cur: typeof l2 | null = null;
  for (const l of lines) {
    if (/^\(iii\) None of the following security requirements are included in the POA&M/.test(l)) { cur = l2; continue; }
    if (/^\(ii\) The POA&M does not include any of following security requirements/.test(l)) { cur = l3; continue; }
    if (!cur) continue;
    const m = l.match(/^\([A-Z]\) ([A-Z]{2}\.L[23]-3\.\d+\.\d+e?) (.+?)\.?$/);
    if (m) cur.push({ id: m[1] ?? "", name: m[2] ?? "" });
    else cur = null;
  }
  return { l2, l3 };
}

/** 32 CFR 170.15(c)(1)(ii) Table 2: each Level 1 requirement and the SP 800-171 R2 requirement(s) whose 800-171A objectives assess it. */
export function parseL1Map(lines: string[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const start = lines.findIndex((l) => /^Table 2 to /.test(l));
  must(start >= 0, "Table 2 to 170.15(c)(1)(ii) not found");
  let cur: string | null = null;
  for (const l of lines.slice(start + 1)) {
    if (/^\* Three of the/.test(l)) break;
    // Cells may share a line or sit on lines of their own, depending on the XML's layout.
    for (const cell of l.split("|").map((c) => c.trim()).filter(Boolean)) {
      const id = cell.match(/\b([A-Z]{2}\.L1-b\.1\.[ivx]+)\b/);
      if (id) { cur = id[1] ?? null; continue; }
      const r = cell.match(/^(3\.\d+\.\d+)$/);
      if (r?.[1] && cur) map.set(cur, [...(map.get(cur) ?? []), r[1]]);
    }
  }
  return map;
}

const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv"];

/** FAR 52.204-21(b)(1)(i) through (xv), and the clause date. */
export function parseFar(lines: string[]) {
  const start = lines.findIndex((l) => /^\(b\) Safeguarding requirements and procedures\./.test(l));
  must(start >= 0, "FAR 52.204-21(b) not found");
  const items: { far: string; text: string }[] = [];
  for (const l of lines.slice(start + 1)) {
    if (/^\(2\) Other requirements\./.test(l)) break;
    const m = l.match(/^\(([ivx]+)\) (.+)$/);
    if (m?.[1] && ROMAN.includes(m[1])) items.push({ far: `b.1.${m[1]}`, text: m[2] ?? "" });
  }
  const clause = lines.find((l) => /^Basic Safeguarding of Covered Contractor Information Systems \(/.test(l)) ?? "";
  return { items, clause };
}

/** 32 CFR 170.14(c)(4) Table 1, read from the XML so the DoD-assigned parameters (italicized in the rule) are kept. */
export function parseL3(xml: string): { id: string; text: string; odps: string[] }[] {
  const i = xml.search(/Table 1 to &#xA7; 170\.14\(/);
  must(i >= 0, "Table 1 to 170.14(c)(4) not found");
  const table = xml.slice(i, xml.indexOf("</TABLE>", i));
  const out: { id: string; text: string; odps: string[] }[] = [];
  for (const m of table.matchAll(/<TR>\s*<TD[^>]*>\(([ivx]+)\) ([A-Z]{2}\.L3-3\.\d+\.\d+e)<\/TD>\s*<TD[^>]*>([\s\S]*?)<\/TD>\s*<\/TR>/g)) {
    const [, , id = "", raw = ""] = m;
    const cell = raw.replace(/<\/E><E T="03">/g, "");
    const odps = [...cell.matchAll(/<E T="03">([\s\S]*?)<\/E>/g)].map((x) => squash(decode((x[1] ?? "").replace(/<[^>]+>/g, ""))).replace(/[\s,;.]+$/, "")).filter(Boolean);
    out.push({ id, text: squash(decode(cell.replace(/<[^>]+>/g, ""))), odps });
  }
  return out;
}

/* ---------------- NIST CPRT exports (SP 800-171 R2 and SP 800-171A) ---------------- */

type CprtEl = { element_type: string; element_identifier: string; title: string; text: string };
type Cprt = { documents: { doc_identifier: string; name: string; version: string; website: string }[]; elements: CprtEl[]; relationships: { source_element_identifier: string; dest_element_identifier: string }[] };
/** A CPRT export, with identifiers trimmed (some carry a trailing space, e.g. "DS-3.1.1[b] "). */
export const cprt = (json: string): Cprt => {
  const r: Cprt = JSON.parse(json).response.elements;
  return {
    documents: r.documents,
    elements: r.elements.map((e) => ({ ...e, element_identifier: e.element_identifier.trim() })),
    relationships: r.relationships.map((x) => ({ ...x, source_element_identifier: x.source_element_identifier.trim(), dest_element_identifier: x.dest_element_identifier.trim() })),
  };
};
const clean = (s: string) => s.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

export function parseR2(r2: Cprt, a: Cprt) {
  const families = r2.elements.filter((e) => e.element_type === "family").map((e) => ({ id: e.element_identifier, title: titleCase(squash(e.title)) })).sort(byId);
  const type = new Map<string, "basic" | "derived">();
  for (const x of r2.relationships) if (x.dest_element_identifier === "RT_basic" || x.dest_element_identifier === "RT_derived") type.set(x.source_element_identifier, x.dest_element_identifier === "RT_basic" ? "basic" : "derived");
  const disc = new Map(r2.elements.filter((e) => e.element_type === "discussion").map((e) => [e.element_identifier.replace(/^D_/, ""), clean(e.text)]));
  const objectives = new Map<string, { id: string; text: string }[]>();
  for (const e of a.elements.filter((x) => x.element_type === "determination")) {
    // A requirement with a single determination statement has no letter (e.g. DS-3.14.4).
    const m = e.element_identifier.match(/^DS-(3\.\d+\.\d+)(\[[a-z]+\])?$/);
    must(m, `unexpected SP 800-171A determination id ${e.element_identifier}`);
    const [, req = "", letter = ""] = m;
    objectives.set(req, [...(objectives.get(req) ?? []), { id: req + letter, text: squash(e.text) }]);
  }
  const method = (kind: string, id: string) => squash(a.elements.find((e) => e.element_type === kind && e.element_identifier === `${kind.charAt(0).toUpperCase()}-${id}`)?.text ?? "");
  const aReqs = new Set(a.elements.filter((e) => e.element_type === "security_requirement").map((e) => e.element_identifier));
  const reqs: R2Req[] = r2.elements.filter((e) => e.element_type === "requirement").map((e) => {
    const id = e.element_identifier;
    must(type.has(id), `requirement type for ${id}`);
    must(aReqs.has(id), `SP 800-171A procedure for ${id}`);
    const objs = (objectives.get(id) ?? []).sort((x, y) => (x.id.length - y.id.length) || (x.id < y.id ? -1 : 1));
    must(objs.length > 0, `SP 800-171A objectives for ${id}`);
    return { id, family: id.split(".").slice(0, 2).join("."), type: type.get(id)!, text: squash(e.text), discussion: disc.get(id) ?? "", objectives: objs,
      examine: method("examine", id), interview: method("interview", id), test: method("test", id) };
  }).sort(byId);
  return { families, reqs };
}

/* ---------------- NIST OSCAL catalog (SP 800-171 Rev 3, with SP 800-171A Rev 3 objectives) ---------------- */

type Part = { id?: string; name: string; prose?: string; props?: { name: string; value: string; ns?: string }[]; parts?: Part[]; links?: { href: string; rel: string }[] };
const prop = (x: { props?: { name: string; value: string }[] }, n: string) => x.props?.find((p) => p.name === n)?.value;

/** "AC-02(03)" in the catalog's references becomes the 800-53 OSCAL id "ac-2.3". */
export const oscalControlId = (t: string) => {
  const m = t.match(/^([A-Z]{2})-(\d+)(?:\((\d+)\))?$/);
  return m ? `${(m[1] ?? "").toLowerCase()}-${Number(m[2])}${m[3] ? `.${Number(m[3])}` : ""}` : null;
};

export function parseR3(json: string) {
  const cat = JSON.parse(json).catalog;
  const res = new Map<string, any>((cat["back-matter"]?.resources ?? []).map((r: any) => [r.uuid, r]));
  const families = cat.groups.map((g: any) => ({ id: g.id.replace(/^SP_800_171_/, ""), title: g.title }));
  const reqs: R3Req[] = [];
  for (const g of cat.groups) for (const c of g.controls ?? []) {
    const id = c.id.replace(/^SP_800_171_/, "");
    const params = new Map<string, any>((c.params ?? []).map((p: any) => [p.id, p]));
    const insert = (s: string): string => s.replace(/\{\{\s*insert:\s*param,\s*([^}\s]+)\s*\}\}/g, (_m, pid: string) => {
      const p = params.get(pid);
      if (!p) return "[Assignment: organization-defined value]";
      if (p.select) return `[Selection (${p.select["how-many"] === "one-or-more" ? "one or more" : "one"}): ${(p.select.choice ?? []).map(insert).join("; ")}]`;
      return `[Assignment: ${p.usage ?? p.label ?? "organization-defined value"}]`;
    });
    const parts: Part[] = c.parts ?? [];
    const item = (p: Part): StmtItem => {
      const last = (prop(p, "label") ?? "").split(".").pop() ?? "";
      return { label: /^\d+$/.test(last) ? `${Number(last)}.` : last ? `${last}.` : "", prose: insert(p.prose ?? ""), items: (p.parts ?? []).filter((x) => x.name === "item").map(item) };
    };
    const st = parts.find((p) => p.name === "statement");
    const statement = st ? [...(st.prose ? [{ label: "", prose: insert(st.prose), items: [] }] : []), ...(st.parts ?? []).filter((x) => x.name === "item").map(item)] : [];
    const odpObjectives = [...params.values()].map((p) => ({ id: prop(p, "label") ?? p.id, text: insert(p.guidelines?.[0]?.prose ?? "") })).filter((o) => o.text);
    const objectives = parts.filter((p) => p.name === "assessment-objective").map((p) => ({ id: (p.id ?? "").replace(/^assessment-objective_DS-/, ""), text: squash(insert(p.prose ?? "")) }));
    const method = (m: string) => parts.filter((p) => p.name === "assessment-method" && p.props?.some((x) => x.name === "method" && x.value === m))
      .flatMap((p) => (p.parts ?? []).filter((x) => x.name === "assessment-objects").map((x) => (x.prose ?? "").split(/\n+/).map(squash).filter(Boolean).join("; "))).join("; ");
    const controls: string[] = [];
    for (const l of c.links ?? []) {
      if (l.rel !== "reference") continue;
      const r = res.get(String(l.href).replace(/^#/, ""));
      const cid = r && (r.rlinks ?? []).some((x: any) => /SP_800_53_/.test(x.href)) ? oscalControlId(r.title) : null;
      if (cid && !controls.includes(cid)) controls.push(cid);
    }
    const withdrawn = (c.props ?? []).some((p: any) => p.name === "status" && p.value === "withdrawn");
    const to = (c.links ?? []).filter((l: any) => l.rel === "incorporated_into" || l.rel === "addressed_by");
    reqs.push({
      id, family: g.id.replace(/^SP_800_171_/, ""), title: c.title === id ? "" : c.title,
      withdrawn: withdrawn ? { how: to[0]?.rel === "addressed_by" ? "Addressed by" : to.length ? "Incorporated into" : "Withdrawn", to: to.map((l: any) => String(l.href)) } : null,
      statement, discussion: clean((parts.find((p) => p.name === "guidance")?.prose ?? "").replace(/\[\]\([^)]*\)/g, "")),
      objectives: withdrawn ? [] : [...odpObjectives, ...objectives], examine: method("EXAMINE"), interview: method("INTERVIEW"), test: method("TEST"), controls,
    });
  }
  return { title: cat.metadata.title as string, version: String(cat.metadata.version), published: String(cat.metadata.published ?? cat.metadata["last-modified"] ?? "").slice(0, 10), families, reqs };
}

/* ---------------- the bundle ---------------- */

export function buildBundle(src: { r2: string; a: string; r3: string; cfr: string; far: string }, sources: Source[], built: string): Bundle {
  const R2 = cprt(src.r2), A = cprt(src.a);
  must(R2.documents[0]?.doc_identifier === "SP_800_171_2_0_0", "SP 800-171 R2 export");
  // CPRT names this export "Assessing Enhanced Security Requirements..." but it is SP 800-171A (June 2018): it links to
  // NIST.SP.800-171A.pdf and holds the 320 determination statements for the 110 R2 requirements, checked below.
  must(/NIST\.SP\.800-171A\.pdf$/.test(A.documents[0]?.website ?? ""), "SP 800-171A export");
  const r2 = parseR2(R2, A);
  must(r2.families.length === 14 && r2.reqs.length === 110, `SP 800-171 R2 has 14 families and 110 requirements (got ${r2.families.length}, ${r2.reqs.length})`);
  must(r2.reqs.reduce((k, r) => k + r.objectives.length, 0) === 320, "SP 800-171A has 320 determination statements");

  const cfr = ecfrSections(src.cfr), far = ecfrSections(src.far);
  const s14 = cfr.get("170.14"), s15 = cfr.get("170.15"), s21 = cfr.get("170.21"), s24 = cfr.get("170.24"), sFar = far.get("52.204-21");
  must(s14 && s15 && s21 && s24 && sFar, "32 CFR 170.14, 170.15, 170.21, 170.24 and FAR 52.204-21");
  must(s14.some((l) => /^\(3\) CMMC Level 2 security requirements\. The security requirements in CMMC Level 2 are identical to the requirements in NIST SP 800-171 R2\./.test(l)), "170.14(c)(3): Level 2 is SP 800-171 R2");

  // Domain abbreviations (170.14(b): domains map to the R2 families), read from the identifiers the rule uses.
  const dd = new Map<string, string>();
  for (const l of [...s21, ...s24]) for (const id of cmmcIds(l, 2)) {
    const fam = (id.split("-")[1] ?? "").split(".").slice(0, 2).join("."), d = id.slice(0, 2);
    must(!dd.has(fam) || dd.get(fam) === d, `one domain per family (${fam}: ${dd.get(fam)} and ${d})`);
    dd.set(fam, d);
  }
  must(r2.families.every((f) => dd.has(f.id)), "a domain abbreviation for every family");

  const pts = parsePoints(s24);
  must(pts.lists["5 basic"]?.length === 23 && pts.lists["5 derived"]?.length === 19 && pts.lists["3 basic"]?.length === 7 && pts.lists["3 derived"]?.length === 7,
    `170.24 point lists (got ${Object.entries(pts.lists).map(([k, v]) => `${k}: ${v.length}`).join(", ")})`);
  must(pts.partial.join() === "IA.L2-3.5.3,SC.L2-3.13.11", "170.24(c)(2)(i)(B)(4) partially effective requirements");
  must(pts.ssp.join() === "CA.L2-3.12.4", "170.24(c)(2)(i)(B)(5) SSP requirement");
  const ex = parsePoamExclusions(s21);
  must(ex.l2.length === 6 && ex.l3.length === 7, `170.21 POA&M exclusions (got ${ex.l2.length} and ${ex.l3.length})`);
  must(s21.some((l) => /^\(i\) The assessment score divided by the total number of CMMC Level 2 security requirements is greater than or equal to 0\.8;/.test(l)), "170.21(a)(2)(i) 0.8");
  must(s21.some((l) => /^\(i\) The assessment score divided by the total number of CMMC Level 3 security requirements is greater than or equal to 0\.8;/.test(l)), "170.21(a)(3)(i) 0.8");
  must(s21.some((l) => /within 180-days of the Conditional CMMC Status Date/.test(l)), "170.21(b) 180 days");
  must(s21.some((l) => /except SC\.L2-3\.13\.11 CUI Encryption may be included on a POA&M if encryption is employed but it is not FIPS-validated/.test(l)), "170.21(a)(2)(ii) encryption exception");

  const point = new Map<string, number>();
  for (const [k, ids] of Object.entries(pts.lists)) for (const id of ids) {
    const r = r2.reqs.find((x) => `${dd.get(x.family)}.L2-${x.id}` === id);
    must(r, `${id} is an R2 requirement`);
    must(r.type === k.split(" ")[1], `${id} is ${k.split(" ")[1]} in SP 800-171 R2`);
    must(!point.has(id), `${id} listed once`);
    point.set(id, Number(k.split(" ")[0]));
  }
  const excl2 = new Map(ex.l2.map((x) => [x.id, x.name]));
  const l2: L2Req[] = r2.reqs.map((r) => {
    const id = `${dd.get(r.family)}.L2-${r.id}`;
    const partial = pts.partial.includes(id);
    const ssp = pts.ssp.includes(id);
    must(point.has(id) || partial || ssp || r.type === "derived", `${id}: every basic requirement has a listed value`);
    const points = ssp ? 0 : partial ? 5 : point.get(id) ?? 1;
    return {
      id, nist: r.id, points, ssp,
      partial: partial ? (id.startsWith("IA.")
        ? { points: 3, when: "MFA is implemented only for remote and privileged users (5 points if not implemented for any users)", poam: false }
        : { points: 3, when: "Encryption is employed but is not FIPS-validated (5 points if encryption is not employed)", poam: true }) : null,
      poam: points === 1 && !excl2.has(id), name: excl2.get(id) ?? null,
    };
  });
  for (const x of ex.l2) must(l2.some((r) => r.id === x.id), `${x.id} is a Level 2 requirement`);
  const total = l2.reduce((k, r) => k + r.points, 0);
  // 23x5 + 19x5 + 14x3 + 2x5 (partials at their full value) + 51x1, with CA.L2-3.12.4 carrying no points: a score from 110 down to -203.
  must(total === 313, `Level 2 point values total 313 (got ${total})`);

  const l1map = parseL1Map(s15);
  const farText = parseFar(sFar);
  must(farText.items.length === 15, `FAR 52.204-21(b)(1) has 15 requirements (got ${farText.items.length})`);
  const l1: L1Req[] = farText.items.map((f) => {
    const id = [...l1map.keys()].find((k) => k.endsWith(`-${f.far}`));
    must(id, `Table 2 maps FAR ${f.far}`);
    const nist = l1map.get(id)!;
    must(nist.every((n) => r2.reqs.some((r) => r.id === n)), `${id} maps to R2 requirements`);
    return { id, far: f.far, text: f.text, nist };
  });
  must(l1map.size === 15, "Table 2 has 15 Level 1 requirements");

  const t1 = parseL3(src.cfr);
  must(t1.length === 24, `Table 1 to 170.14(c)(4) has 24 requirements (got ${t1.length})`);
  const excl3 = new Map(ex.l3.map((x) => [x.id, x.name]));
  for (const x of ex.l3) must(t1.some((r) => r.id === x.id), `${x.id} is a Level 3 requirement`);
  const l3: L3Req[] = t1.map((r) => ({ ...r, poam: !excl3.has(r.id), name: excl3.get(r.id) ?? null }));

  const r3 = parseR3(src.r3);
  const active = r3.reqs.filter((r) => !r.withdrawn);
  must(r3.families.length === 17 && active.length === 97, `SP 800-171 Rev 3 has 17 families and 97 requirements (got ${r3.families.length}, ${active.length})`);
  must(active.every((r) => r.objectives.length > 0), "every Rev 3 requirement has objectives");

  return {
    built, sources,
    r2: { families: r2.families.map((f) => ({ ...f, dd: dd.get(f.id)! })), reqs: r2.reqs },
    r3,
    cmmc: { far_clause: farText.clause, l1, l2, l3, rules: { conditional_ratio: 0.8, closeout_days: 180, l2_max: l2.length, l3_max: l3.length, l2_total_points: total } },
  };
}
