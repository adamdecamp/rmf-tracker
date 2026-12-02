// SP 800-60 Vol. 2 Rev. 1 information types (bundled in data/sp800-60) and how they replace the earlier hand-entered
// list. Pure: no file or database access.

export type Level = "Low" | "Moderate" | "High";
/** SP 800-60's "Special Factors Affecting ... Impact Determination" text, per objective, where the publication gives it. */
export type SpecialFactors = { conf?: string; integ?: string; avail?: string };
export type OfficialType = { code: string; name: string; area: string; line: string; conf: Level; integ: Level; avail: Level; factors?: SpecialFactors };
export type InfoTypeData = { source: { title: string; url: string; retrieved: string; sha256: string; note: string }; types: OfficialType[]; excluded: { code: string; name: string; reason: string }[] };
export type InfoTypeRow = { id: number; code: string; name: string; category: string | null; conf: string; integ: string; avail: string; custom: number; retired: number };

/** Earlier built-in rows that aren't SP 800-60 types and stay offered: organization-defined starting points. */
export const ORG_DEFINED = new Set(["PII", "CUI"]);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * How to bring the info_types table in line with SP 800-60:
 * - update: a built-in row whose code and name match a type gets SP 800-60's category and provisional levels;
 * - insert: types with no such row are added;
 * - retire: other built-in rows (a code that names a different type in SP 800-60, or no type at all) stop being offered.
 *   They stay in the table, so systems that chose them keep them; custom rows are never touched.
 */
export function infoTypePlan(official: OfficialType[], rows: InfoTypeRow[]) {
  const builtIn = rows.filter((r) => !r.custom);
  const update: { id: number; t: OfficialType }[] = [], insert: OfficialType[] = [], matched = new Set<number>();
  for (const t of official) {
    const r = builtIn.find((x) => x.code === t.code && norm(x.name) === norm(t.name));
    if (r) { matched.add(r.id); if (r.category !== t.line || r.conf !== t.conf || r.integ !== t.integ || r.avail !== t.avail || r.retired) update.push({ id: r.id, t }); }
    else insert.push(t);
  }
  const retire = builtIn.filter((r) => !matched.has(r.id) && !ORG_DEFINED.has(r.code) && !r.retired).map((r) => r.id);
  return { update, insert, retire };
}

/** Label for the picker: code, name, line of business and provisional levels. */
export const infoTypeLabel = (t: { code: string; name: string; category: string | null; conf: string; integ: string; avail: string; custom: number }) =>
  `${t.code} ${t.name}${t.category ? ` (${t.category})` : ""} — ${t.conf}/${t.integ}/${t.avail}${t.custom ? " (custom)" : ""}`;
