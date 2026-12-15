// Finding a software package across systems, for a vulnerability advisory, a tasking order or a data call (SR-4, SI-2,
// SI-5, CM-8): what was asked for (a name, a package URL or a CPE) and whether an SBOM package or an inventory item is
// that package. Pure.

export type Purl = { type: string; namespace: string; name: string; version: string };
export type PkgQuery =
  | ({ kind: "purl" } & Purl)
  | { kind: "cpe"; prefix: string; vendor: string; product: string; version: string }
  | { kind: "name"; name: string };

const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** The parts of a package URL (pkg:type/namespace/name@version?qualifiers#subpath), decoded and lowercased; null if it isn't one. */
export function purlParts(purl: string): Purl | null {
  const m = /^pkg:\/*([^/]+)\/(.+)$/i.exec(purl.trim());
  if (!m) return null;
  let rest = (m[2] ?? "").replace(/#.*$/, "").replace(/\?.*$/, "");
  let version = "";
  const at = rest.lastIndexOf("@");
  if (at > 0 && at > rest.lastIndexOf("/")) { version = decode(rest.slice(at + 1)); rest = rest.slice(0, at); }
  const segs = rest.split("/").filter(Boolean).map(decode);
  const name = segs.pop();
  if (!name) return null;
  return { type: (m[1] ?? "").toLowerCase(), namespace: segs.join("/").toLowerCase(), name: name.toLowerCase(), version };
}

/** A CPE in the CPE 2.3 formatted-string form (a CPE 2.2 URI is rewritten), lowercased. */
export function normCpe(cpe: string): string {
  const s = cpe.trim().toLowerCase();
  return s.startsWith("cpe:/") ? `cpe:2.3:${s.slice(5)}` : s;
}

const ANY = new Set(["", "*", "-"]);

/** What was asked for: a package URL, a CPE (trailing wildcards dropped), or a plain name. Null when blank or malformed. */
export function parsePackageQuery(q: string): PkgQuery | null {
  const t = q.trim();
  if (!t) return null;
  if (/^pkg:/i.test(t)) { const p = purlParts(t); return p ? { kind: "purl", ...p } : null; }
  if (/^cpe:/i.test(t)) {
    const prefix = normCpe(t).replace(/(:[*-]?)+$/, "");
    const parts = prefix.split(":");
    if (parts.length < 5 || ANY.has(parts[4] ?? "")) return null; // needs at least part, vendor and product
    return { kind: "cpe", prefix, vendor: ANY.has(parts[3] ?? "") ? "" : (parts[3] ?? ""), product: parts[4] ?? "", version: ANY.has(parts[5] ?? "") ? "" : (parts[5] ?? "") };
  }
  return { kind: "name", name: t.toLowerCase() };
}

/** The version the query itself names (pkg:npm/lodash@4.17.20, or a CPE with a version), used when no range is given. */
export const queryVersion = (q: PkgQuery) => (q.kind === "name" ? "" : q.version);

/** The query written out, for headings and exports. */
export function queryText(q: PkgQuery): string {
  if (q.kind === "name") return q.name;
  if (q.kind === "cpe") return q.prefix;
  return `pkg:${q.type}/${q.namespace ? `${q.namespace}/` : ""}${q.name}`;
}

/**
 * Whether an SBOM package is the one asked for.
 * - A package URL matches packages whose own package URL has the same type, name and (when given) namespace, at any version.
 * - A CPE matches packages whose CPE starts with it, at a field boundary.
 * - A name matches the package's name, its name after a Maven group (org.apache.logging.log4j:log4j-core), or the name
 *   in its package URL, with or without the namespace. With `contains`, any package whose name or package URL contains it.
 */
export function sbomPackageMatches(p: { name: string; purl: string; cpe: string }, q: PkgQuery, contains = false): boolean {
  if (q.kind === "purl") {
    const x = purlParts(p.purl);
    return !!x && x.type === q.type && x.name === q.name && (!q.namespace || x.namespace === q.namespace);
  }
  if (q.kind === "cpe") {
    const c = normCpe(p.cpe);
    return c.startsWith(q.prefix) && (c.length === q.prefix.length || c[q.prefix.length] === ":");
  }
  const name = p.name.trim().toLowerCase();
  if (contains) return name.includes(q.name) || p.purl.toLowerCase().includes(q.name);
  const x = purlParts(p.purl);
  const forms = [name, name.split(":").pop() ?? "", x?.name ?? "", ...(x?.namespace ? [`${x.namespace}/${x.name}`, `${x.namespace}:${x.name}`] : [])];
  return forms.includes(q.name);
}

/** Text as space-separated words, so a name matches whole words only (log4j-core is not log4j-core-extras). */
const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9.+#-]+/g, " ").trim()} `;

/**
 * Whether an inventory item is the one asked for. Inventory names are free text ("Apache Log4j 2", "Microsoft Exchange
 * Server 2016"), so a name matches when the vendor and name contain it, a package URL when they contain its name as a
 * word, and a CPE when they contain its vendor and product (underscores read as spaces).
 */
export function inventoryMatches(c: { name: string; vendor: string }, q: PkgQuery): boolean {
  const hay = words(`${c.vendor} ${c.name}`);
  if (q.kind === "name") return `${c.vendor} ${c.name}`.toLowerCase().includes(q.name);
  if (q.kind === "purl") return hay.includes(words(q.name));
  return hay.includes(words(q.product.replace(/_/g, " "))) && (!q.vendor || hay.includes(words(q.vendor.replace(/_/g, " "))));
}
