// Map eMASS export workbooks (POA&M export, control / implementation plan export, test results) onto the same shapes
// the API import uses, so files from air-gapped or API-less sites go through the same preview and rules. Pure.
// Header names vary by eMASS release and component, so columns are found by pattern, and the header row is located
// by looking for the columns each kind needs (exports have title rows above the table).
import { cellDate, type SheetRows } from "./xlsx-read-core.ts";
import { unixDate } from "./emass-api-core.ts";
import type { RemoteControl, RemotePoamFull } from "./emass-import-core.ts";

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

type Cols = Record<string, number>;
function columns(header: string[], want: Record<string, RegExp>): Cols {
  const out: Cols = {};
  for (const [k, re] of Object.entries(want)) { const i = header.findIndex((h) => re.test(norm(h))); if (i >= 0) out[k] = i; }
  return out;
}

/** The first row (in the first 30) that has every required column. */
function findTable(sheets: SheetRows[], want: Record<string, RegExp>, required: string[]) {
  for (const sh of sheets) for (let i = 0; i < Math.min(sh.rows.length, 30); i++) {
    const cols = columns(sh.rows[i] ?? [], want);
    if (required.every((k) => k in cols)) return { sheet: sh.name, header: i, cols, rows: sh.rows.slice(i + 1) };
  }
  return null;
}

const POAM_COLS: Record<string, RegExp> = {
  id: /^(poa m )?item id$|^poam id$|^poa m id$/, uid: /^external uid$/,
  desc: /vulnerability description$|^weakness description$/, control: /^controls? ?(aps)?$|^security control( number)?$|^control acronym$/,
  checks: /^security checks?$/, status: /^(poa m )?status$/, scheduled: /^(poa m )?scheduled completion date$/, completed: /^(poa m )?completion date$/,
  msDesc: /^milestone( with completion dates)?( description)?$|^milestones?$/, msDate: /^milestone scheduled completion date$/,
  source: /^identification source$|source identifying/, org: /^office org$|^poc organization$|^office organization$/, resources: /^resources( required)?$/,
  comments: /^comments$/, rawSeverity: /^raw severity( value)?$/, severity: /^severity( value)?$/, likelihood: /^likelihood$/, impact: /^impact$/,
  recommendations: /^recommendations$/, mitigations: /^mitigations?/,
};

/** POA&M items from an eMASS POA&M export (one row per milestone; item columns blank or repeated on continuation rows). */
export function poamsFromWorkbook(sheets: SheetRows[]): { items: (RemotePoamFull & { milestones: { description: string; scheduledCompletionDate: number }[] })[]; sheet: string; columns: string[] } | { error: string } {
  const t = findTable(sheets, POAM_COLS, ["desc", "status"]);
  if (!t) return { error: "No POA&M table found: the workbook needs a vulnerability description column and a status column." };
  const g = (r: string[], k: string) => (t.cols[k] != null ? (r[t.cols[k]] ?? "").trim() : "");
  type Item = RemotePoamFull & { milestones: { description: string; scheduledCompletionDate: number }[] };
  const items: Item[] = [];
  let cur = null as Item | null;
  for (const r of t.rows) {
    if (!r || r.every((c) => !c || !String(c).trim())) continue;
    const id = Number(g(r, "id")) || 0, desc = g(r, "desc");
    // A row with the same item ID as the one before continues that item, even when the export repeats its description.
    if (id ? id !== cur?.displayPoamId : !!desc) {
      const ctl = g(r, "control").split(/[\s,;]+/)[0]?.replace(/\.\d+$/, "") ?? "";
      const sched = cellDate(g(r, "scheduled")), done = cellDate(g(r, "completed"));
      cur = {
        poamId: id || -(items.length + 1), displayPoamId: id || undefined, externalUid: g(r, "uid") || null,
        status: g(r, "status") || "Ongoing", vulnerabilityDescription: desc, sourceIdentifyingVulnerability: g(r, "source"), pocOrganization: g(r, "org"),
        resources: g(r, "resources"), controlAcronym: ctl, severity: g(r, "severity") || g(r, "rawSeverity"), likelihood: g(r, "likelihood"), impact: g(r, "impact"),
        scheduledCompletionDate: sched ? unixDate(sched)! : null, completionDate: done ? unixDate(done)! : null, comments: g(r, "comments"),
        recommendations: g(r, "recommendations"), mitigations: g(r, "mitigations"), milestones: [],
      };
      items.push(cur);
    }
    const md = g(r, "msDesc");
    if (cur && md) {
      // Some exports put "description - date" in one cell.
      const inline = md.match(/^(.*?)[\s-–]+(\d{1,2}\/\d{1,2}\/\d{4})\s*$/);
      const date = cellDate(g(r, "msDate")) ?? (inline ? cellDate(inline[2] ?? "") : null);
      if (date) cur.milestones.push({ description: (inline && !g(r, "msDate") ? (inline[1] ?? "") : md).trim().slice(0, 2000), scheduledCompletionDate: unixDate(date)! });
    }
  }
  return { items, sheet: t.sheet, columns: Object.keys(t.cols) };
}

const CONTROL_COLS: Record<string, RegExp> = {
  acronym: /^(control )?acronym$|^security control( number| acronym)?$|^control$/, status: /^implementation status$/,
  narrative: /^implementation narrative$|^implementation statement$/, responsible: /^responsible entities$|^responsible entity$/,
  ecd: /^estimated completion date$/, designation: /^(security )?control designation$|^control type$/, na: /^n a justification$|^na justification$|^not applicable justification$/,
};

/** Control implementation details from an eMASS control / implementation plan export. AP-level rows collapse to their control. */
export function controlsFromWorkbook(sheets: SheetRows[]): { controls: RemoteControl[]; sheet: string; columns: string[] } | { error: string } {
  const t = findTable(sheets, CONTROL_COLS, ["acronym", "status"]);
  if (!t) return { error: "No control table found: the workbook needs a control acronym column and an implementation status column." };
  const g = (r: string[], k: string) => (t.cols[k] != null ? (r[t.cols[k]] ?? "").trim() : "");
  const seen = new Map<string, RemoteControl>();
  for (const r of t.rows) {
    const a = g(r ?? [], "acronym").replace(/\.\d+$/, "");
    if (!a || seen.has(a.toUpperCase())) continue;
    const ecd = cellDate(g(r, "ecd"));
    seen.set(a.toUpperCase(), { acronym: a, implementationStatus: g(r, "status"), implementationNarrative: g(r, "narrative"), responsibleEntities: g(r, "responsible"), controlDesignation: g(r, "designation"), estimatedCompletionDate: ecd ? unixDate(ecd)! : null, naJustification: g(r, "na") });
  }
  return { controls: [...seen.values()], sheet: t.sheet, columns: Object.keys(t.cols) };
}

/** Rows from the sheet that has both a CCI and an AP Acronym column, header first, for the CSV AP-map reader. */
export function apRowsFromWorkbook(sheets: SheetRows[]): string[][] | null {
  const t = findTable(sheets, { cci: /^cci( number| id)?$/, ap: /^(ap acronym|assessment procedure|ap|ap number)$/ }, ["cci", "ap"]);
  if (!t) return null;
  const sh = sheets.find((s) => s.name === t.sheet)!;
  return sh.rows.slice(t.header).map((r) => r ?? []);
}

/** What kind of eMASS export a workbook looks like. */
export function detectKind(sheets: SheetRows[]): "poam" | "controls" | "ap" | null {
  if (findTable(sheets, POAM_COLS, ["desc", "status"])) return "poam";
  if (findTable(sheets, CONTROL_COLS, ["acronym", "status"])) return "controls";
  if (apRowsFromWorkbook(sheets)) return "ap";
  return null;
}
