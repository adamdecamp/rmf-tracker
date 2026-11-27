import "server-only";
import fs from "node:fs";
import path from "node:path";
import { all, get, run, tx, OSCAL_DIR } from "./db";
import { withRev, type Rev } from "./rev";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Part = { id?: string; name: string; prose?: string; props?: any[]; parts?: Part[]; links?: any[] };

export type StatementItem = { id: string; label: string; prose: string; items: StatementItem[] };
export type Param = { id: string; label: string; guideline?: string; choices?: string[]; howMany?: string };
export type Objective = { id: string; label: string; prose: string; depth: number };
export type Method = { method: string; objects: string };

const prop = (p: { props?: any[] }, name: string, cls?: string) =>
  p.props?.find((x) => x.name === name && (cls === undefined ? !x.class : x.class === cls))?.value as string | undefined;
// Rev 5 objectives carry an "sp800-53a" label; Rev 4 objectives carry a plain label.
const objLabel = (p: Part) => prop(p, "label", "sp800-53a") ?? prop(p, "label") ?? "";
const isObjective = (p: Part) => p.name === "assessment-objective" || p.name === "objective";
const isMethod = (p: Part) => p.name === "assessment-method" || p.name === "assessment";

function statement(part: Part): StatementItem {
  return { id: part.id ?? "", label: prop(part, "label") ?? "", prose: part.prose ?? "", items: (part.parts ?? []).filter((p) => p.name === "item").map(statement) };
}

function objectives(part: Part, depth: number, out: Objective[]) {
  for (const p of part.parts ?? []) {
    if (!isObjective(p)) continue;
    out.push({ id: p.id ?? "", label: objLabel(p), prose: p.prose ?? "", depth });
    objectives(p, depth + 1, out);
  }
}

function params(ps: any[] | undefined): Param[] {
  return (ps ?? []).map((p) => ({
    id: p.id,
    label: p.label ?? prop(p, "label", "sp800-53a") ?? p.id,
    guideline: p.guidelines?.[0]?.prose,
    choices: p.select?.choice ?? p.select?.alternatives,
    howMany: p.select?.["how-many"],
  }));
}

function profileIds(file: string): Set<string> {
  const f = path.join(OSCAL_DIR, file);
  if (!fs.existsSync(f)) return new Set();
  const prof = JSON.parse(fs.readFileSync(f, "utf8")).profile;
  const ids = new Set<string>();
  for (const imp of prof.imports ?? []) for (const inc of imp["include-controls"] ?? []) for (const id of inc["with-ids"] ?? []) ids.add(id);
  return ids;
}

export const CATALOG_FILES: Record<Rev, string> = { rev5: "NIST_SP-800-53_rev5_catalog.json", rev4: "NIST_SP-800-53_rev4_catalog.json" };
const PROFILE = (rev: Rev, level: string) => `NIST_SP-800-53_${rev}_${level}-baseline_profile.json`;

/** Rev 4 catalogs say "Revision 4" in the title and use a 2015 date as version. */
export function detectRev(cat: any): Rev {
  const t = `${cat?.metadata?.title ?? ""} ${cat?.metadata?.version ?? ""}`;
  return /revision\s*4|rev\.?\s*4\b|^2015|\b4\.\d/i.test(t) && !/revision\s*5|rev\.?\s*5\b|\b5\.\d/i.test(t) ? "rev4" : "rev5";
}

/** Load an OSCAL catalog (JSON text) plus its revision's 800-53B / Rev 4 baseline profiles. */
export function loadCatalog(catalogJson: string, source: string, forceRev?: Rev) {
  const cat = JSON.parse(catalogJson).catalog;
  if (!cat?.groups) throw new Error("Not an OSCAL catalog: missing catalog.groups");
  const rev = forceRev ?? detectRev(cat);
  const base = {
    low: profileIds(PROFILE(rev, "LOW")),
    moderate: profileIds(PROFILE(rev, "MODERATE")),
    high: profileIds(PROFILE(rev, "HIGH")),
    privacy: rev === "rev5" ? profileIds(PROFILE(rev, "PRIVACY")) : new Set<string>(),
  };
  let count = 0;
  tx(() => {
    const insC = (c: any, family: string, parent: string | null) => {
      const parts: Part[] = c.parts ?? [];
      const smt = parts.find((p) => p.name === "statement");
      const gdn = parts.find((p) => p.name === "guidance");
      const obj: Objective[] = [];
      const objRoot = parts.find(isObjective);
      if (objRoot) {
        if (objRoot.prose && !/^determine if/i.test(objRoot.prose)) obj.push({ id: objRoot.id ?? "", label: objLabel(objRoot), prose: objRoot.prose, depth: 0 });
        objectives(objRoot, 0, obj);
      }
      const methods: Method[] = parts.filter(isMethod).map((p) => ({
        method: (p.props?.find((x: any) => x.name === "method")?.value ?? "").toUpperCase(),
        objects: p.parts?.find((x) => x.name === "assessment-objects" || x.name === "objects")?.prose ?? "",
      }));
      const withdrawn = (prop(c, "status") ?? "").toLowerCase() === "withdrawn";
      const links: any[] = c.links ?? [];
      const ref = (h: string) => withRev(rev, String(h).replace(/^#/, ""));
      const id = withRev(rev, c.id);
      run(
        `INSERT INTO controls (id, rev, family_id, parent_id, label, title, sort_id, statement, guidance, params, objectives, methods, related, withdrawn, withdrawn_to, impl_level, base_low, base_moderate, base_high, base_privacy)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET rev=excluded.rev, family_id=excluded.family_id, parent_id=excluded.parent_id, label=excluded.label, title=excluded.title, sort_id=excluded.sort_id,
           statement=excluded.statement, guidance=excluded.guidance, params=excluded.params, objectives=excluded.objectives, methods=excluded.methods, related=excluded.related,
           withdrawn=excluded.withdrawn, withdrawn_to=excluded.withdrawn_to, impl_level=excluded.impl_level, base_low=excluded.base_low, base_moderate=excluded.base_moderate,
           base_high=excluded.base_high, base_privacy=excluded.base_privacy`,
        id, rev, family, parent, prop(c, "label") ?? c.id.toUpperCase(), c.title, prop(c, "sort-id") ?? c.id,
        JSON.stringify(smt ? statement(smt) : null), gdn?.prose ?? "", JSON.stringify(params(c.params)), JSON.stringify(obj), JSON.stringify(methods),
        JSON.stringify(links.filter((l) => l.rel === "related").map((l) => ref(l.href))),
        withdrawn ? 1 : 0,
        withdrawn ? links.filter((l) => /incorporated-into|moved-to/.test(l.rel)).map((l) => String(l.href).replace(/^#/, "").toUpperCase()).join(", ") : null,
        c.props?.find((x: any) => x.name === "implementation-level")?.value ?? null,
        base.low.has(c.id) ? 1 : 0, base.moderate.has(c.id) ? 1 : 0, base.high.has(c.id) ? 1 : 0, base.privacy.has(c.id) ? 1 : 0,
      );
      count++;
      for (const e of c.controls ?? []) insC(e, family, id);
    };
    cat.groups.forEach((g: any, i: number) => {
      run("INSERT INTO control_families(id, title, sort) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET title = CASE WHEN ? = 'rev5' THEN excluded.title ELSE control_families.title END", g.id, g.title, i, rev);
      for (const c of g.controls ?? []) insC(c, g.id, null);
    });
    run(
      `INSERT INTO catalog_meta(rev, title, version, last_modified, loaded_at, source) VALUES (?,?,?,?,datetime('now'),?)
       ON CONFLICT(rev) DO UPDATE SET title=excluded.title, version=excluded.version, last_modified=excluded.last_modified, loaded_at=excluded.loaded_at, source=excluded.source`,
      rev, cat.metadata?.title ?? "", cat.metadata?.version ?? "", cat.metadata?.["last-modified"] ?? "", source,
    );
  });
  return { count, rev, version: cat.metadata?.version as string };
}

/** Load each bundled revision the first time the app runs (works offline). */
export function ensureCatalog() {
  for (const rev of ["rev5", "rev4"] as Rev[]) {
    if (get("SELECT 1 AS x FROM catalog_meta WHERE rev = ?", rev)) continue;
    const f = path.join(OSCAL_DIR, CATALOG_FILES[rev]);
    if (!fs.existsSync(f)) { if (rev === "rev5") throw new Error(`Bundled catalog not found at ${f}`); continue; }
    loadCatalog(fs.readFileSync(f, "utf8"), "Bundled (offline)", rev);
  }
}

export type ControlRow = {
  id: string; rev: Rev; family_id: string; parent_id: string | null; label: string; title: string; sort_id: string;
  statement: string; guidance: string; params: string; objectives: string; methods: string; related: string;
  withdrawn: number; withdrawn_to: string | null; impl_level: string | null;
  base_low: number; base_moderate: number; base_high: number; base_privacy: number;
};

export const families = (rev?: Rev) =>
  rev ? all<{ id: string; title: string }>("SELECT f.id, f.title FROM control_families f WHERE EXISTS (SELECT 1 FROM controls c WHERE c.family_id = f.id AND c.rev = ?) ORDER BY f.sort", rev)
    : all<{ id: string; title: string }>("SELECT id, title FROM control_families ORDER BY sort");
export const getControl = (id: string) => get<ControlRow>("SELECT * FROM controls WHERE id = ?", id);
export const catalogMeta = (rev: Rev = "rev5") => get<{ rev: Rev; title: string; version: string; last_modified: string; loaded_at: string; source: string }>("SELECT * FROM catalog_meta WHERE rev = ?", rev);
export const catalogMetas = () => all<{ rev: Rev; title: string; version: string; last_modified: string; loaded_at: string; source: string }>("SELECT * FROM catalog_meta ORDER BY rev DESC");

/** Replace "{{ insert: param, x }}" tokens with system values or "[Assignment: label]". */
export function renderProse(prose: string, ps: Param[], values: Record<string, string> = {}): string {
  return prose.replace(/\{\{\s*insert:\s*param,\s*([^\s}]+)\s*\}\}/g, (_m, id: string) => {
    if (values[id]) return `«${values[id]}»`;
    const p = ps.find((x) => x.id === id);
    if (!p) return `[${id}]`;
    if (p.choices) return `[Selection${p.howMany === "one-or-more" ? " (one or more)" : ""}: ${p.choices.map((c) => renderProse(c, ps, values)).join("; ")}]`;
    return `[Assignment: ${/^organization-defined/.test(p.label) ? "" : "organization-defined "}${p.label}]`;
  });
}

export function statementText(item: StatementItem | null, ps: Param[], values: Record<string, string> = {}, indent = ""): string {
  if (!item) return "";
  const lines: string[] = [];
  if (item.prose) lines.push(`${indent}${item.label ? item.label + " " : ""}${renderProse(item.prose, ps, values)}`);
  for (const s of item.items) lines.push(statementText(s, ps, values, item.prose ? indent + "  " : indent));
  return lines.join("\n");
}
