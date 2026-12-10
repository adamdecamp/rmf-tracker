// Minimal .xlsx reader: sheet names and cell text, enough for exported workbooks. No dependencies.
import { unzipEntries, xmlDecode } from "./stig-core.ts";
import { isDate } from "./accred-core.ts";

export type SheetRows = { name: string; rows: string[][] };

const colIndex = (ref: string) => { let n = 0; for (const ch of ref.replace(/\d+$/, "").toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
/**
 * A cell's text: every <t> run, in order. An empty run is written <t/>, which must not be read as an opening tag (it
 * would swallow the formatting markup up to the next </t>). Phonetic guides (<rPh>, East Asian ruby text) are not
 * part of the value.
 */
const text = (xml: string) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*\/>|<t\b(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => xmlDecode(m[1] ?? "")).join("");

export function readXlsx(buf: Buffer, maxBytes = 60 * 1024 * 1024): SheetRows[] {
  const files = new Map(unzipEntries(buf, /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/, maxBytes).map((e) => [e.name, e.data.toString("utf8")]));
  const wb = files.get("workbook.xml");
  if (!wb) throw new Error("Not an Excel workbook (.xlsx). Save it as .xlsx first; older .xls files are not supported.");
  const rels = new Map([...(files.get("workbook.xml.rels") ?? "").matchAll(/<Relationship\b[^>]*>/g)].map((m) => [m[0].match(/\bId="([^"]+)"/)?.[1] ?? "", m[0].match(/\bTarget="([^"]+)"/)?.[1] ?? ""]));
  const shared = [...(files.get("sharedStrings.xml") ?? "").matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => text(m[1]));
  const out: SheetRows[] = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = xmlDecode(m[0].match(/\bname="([^"]*)"/)?.[1] ?? "");
    const rid = m[0].match(/\br:id="([^"]+)"/)?.[1] ?? "";
    const target = (rels.get(rid) ?? "").split("/").pop() ?? "";
    const xml = files.get(target);
    if (!xml) continue;
    const rows: string[][] = [];
    for (const r of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const rn = Number(r[1].match(/\br="(\d+)"/)?.[1] ?? rows.length + 1) - 1;
      const row: string[] = [];
      let auto = 0;
      for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = c[1].match(/\br="([A-Z]+\d+)"/)?.[1];
        const idx = ref ? colIndex(ref) : auto;
        auto = idx + 1;
        const type = c[1].match(/\bt="([^"]+)"/)?.[1] ?? "n";
        const inner = c[2] ?? "";
        const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let val = "";
        if (type === "s") val = shared[Number(v)] ?? "";
        else if (type === "inlineStr") val = text(inner);
        else if (type === "b") val = v === "1" ? "TRUE" : v === "0" ? "FALSE" : "";
        else val = v != null ? xmlDecode(v) : "";
        row[idx] = val;
      }
      rows[rn] = Array.from(row, (x) => x ?? "");
    }
    out.push({ name, rows: Array.from(rows, (x) => x ?? []) });
  }
  if (!out.length) throw new Error("The workbook has no readable sheets.");
  return out;
}

/** YYYY-MM-DD when that day exists, else null (no 2026-02-30 or month 13). */
const realDay = (y: string, mo: string, d: string) => {
  const iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === iso ? iso : null;
};

/** Excel serial day (1900 system) or a text date → YYYY-MM-DD. A day that doesn't exist is null, not passed on. */
export function cellDate(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  if (/^\d{4,5}(\.\d+)?$/.test(t)) { const n = Number(t); if (n > 20000 && n < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000).toISOString().slice(0, 10); }
  const real = (iso: string) => (isDate(iso) ? iso : null);
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return realDay(m[1], m[2], m[3]);
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return realDay(m[3], m[1], m[2]);
  const d = Date.parse(t);
  if (!Number.isFinite(d)) return null;
  // Text such as "Dec 10, 2026" parses as local midnight: take the local day, not the UTC one, or east of UTC it is a day early.
  const x = new Date(d);
  return realDay(String(x.getFullYear()), String(x.getMonth() + 1), String(x.getDate()));
}
