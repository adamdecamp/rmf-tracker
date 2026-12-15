// Mapped CSV/JSON import: any tool's export, read through column mappings the administrator sets on the connector.
// No vendor format is assumed; the mapping comes from the person who knows the export. Pure, so it is unit-tested.
import { isOneOf, isObjectLike } from "./guards-core.ts";
import { parseCsv } from "./table-core.ts";
import { emptyAsset, emptyObs, sevFromCvss, stigBase, isoTime, normHost, isIp, SEVERITIES, type Batch, type AssetObs, type Obs, type Severity } from "./integ-core.ts";

/** The connector settings this importer reads (all strings, as stored). */
export type MappedConfig = Partial<Record<
  "type" | "title" | "severity" | "sevValues" | "host" | "ip" | "fqdn" | "cve" | "port" | "protocol" | "id" | "description" | "remediation"
  | "firstSeen" | "lastSeen" | "status" | "openValues" | "closedValues" | "noStatus" | "stigRule" | "cci", string>>;

/** Columns a mapping can name, in the order the settings form shows them. */
export const MAPPED_COLUMNS = ["title", "severity", "host", "ip", "fqdn", "cve", "port", "protocol", "id", "description", "remediation", "firstSeen", "lastSeen", "status", "stigRule", "cci"] as const;

/** Nested JSON becomes dotted keys ("host.name"); arrays of plain values become "a; b"; deeper arrays stay JSON. */
function flatten(o: unknown, prefix = "", out: Record<string, string> = {}, depth = 0): Record<string, string> {
  if (o == null) return out;
  if (Array.isArray(o)) {
    out[prefix] = o.every((x) => x == null || typeof x !== "object") ? o.filter((x) => x != null).join("; ") : JSON.stringify(o).slice(0, 8000);
    return out;
  }
  if (typeof o === "object" && depth < 6) { for (const [k, v] of Object.entries(o)) flatten(v, prefix ? `${prefix}.${k}` : k, out, depth + 1); return out; }
  out[prefix || "value"] = typeof o === "object" ? JSON.stringify(o) : String(o);
  return out;
}

/** Records from a CSV (header row first) or JSON file: an array, an object holding the first array, or JSON lines. */
export function readRecords(name: string, text: string): { rows: Record<string, string>[]; note: string | null } {
  const t = text.replace(/^\uFEFF/, "").trim();
  if (!t) throw new Error(`${name} is empty.`);
  if (/\.(json|jsonl|ndjson)$/i.test(name) || t.startsWith("[") || t.startsWith("{")) {
    let data: unknown, note: string | null = null;
    try { data = JSON.parse(t); }
    catch {
      try { data = t.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l)); note = "read as JSON lines"; }
      catch { throw new Error(`${name} is neither JSON nor JSON lines.`); }
    }
    if (!Array.isArray(data) && data && typeof data === "object") {
      // A wrapper holds an array of records (objects); a single record may have list fields such as tags.
      const k = Object.keys(data).find((key) => { const v = (data as Record<string, unknown>)[key]; return Array.isArray(v) && v.length > 0 && v.every((x) => x && typeof x === "object" && !Array.isArray(x)); });
      if (k) { note = `records read from the "${k}" array`; data = (data as Record<string, unknown>)[k]; } else data = [data];
    }
    return { rows: (data as unknown[]).filter(isObjectLike).map((r) => flatten(r)), note };
  }
  const table = parseCsv(t).filter((r) => r.some((c) => (c ?? "").trim()));
  if (table.length < 2) throw new Error(`${name} needs a header row and at least one record.`);
  const head = (table[0] ?? []).map((h) => (h ?? "").trim());
  return { rows: table.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()]))), note: null };
}

const list = (s: string | undefined) => (s ?? "").split(/[;,\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean);

/** "Sev 5=critical; 4=high" into a lookup; levels must be the normalized severities. */
export function parseSevValues(s: string | undefined): Record<string, Severity> {
  const out: Record<string, Severity> = {};
  for (const part of (s ?? "").split(/[;\n,]/)) {
    const m = part.match(/^\s*(.+?)\s*=\s*(\w+)\s*$/);
    if (!m) { if (part.trim()) throw new Error(`Severity values: "${part.trim()}" is not "value=level".`); continue; }
    const [, value = "", level = ""] = m;
    const lv = level.toLowerCase();
    if (!isOneOf(SEVERITIES, lv)) throw new Error(`Severity values: "${level}" is not one of ${SEVERITIES.join(", ")}.`);
    out[value.toLowerCase()] = lv;
  }
  return out;
}

/**
 * A source severity in plain terms. Recognized without a map: the words critical, high, medium or moderate, low and
 * info; DoD CAT I to III; and decimal CVSS-style scores. Bare integers mean different things in different tools, so
 * they need the map; anything unrecognized stays unknown.
 */
export function mappedSeverity(v: string | null | undefined, map: Record<string, Severity>): Severity | null {
  const s = (v ?? "").trim();
  if (!s) return null;
  const k = s.toLowerCase();
  if (map[k]) return map[k];
  if (/^crit/.test(k)) return "critical";
  if (/^high$/.test(k)) return "high";
  if (/^(medium|moderate)$/.test(k)) return "medium";
  if (/^low$/.test(k)) return "low";
  if (/^(info|informational|none)$/.test(k)) return "info";
  const cat = k.match(/^cat\s*(i{1,3})$/);
  if (cat) return cat[1] === "i" ? "high" : cat[1] === "ii" ? "medium" : "low";
  if (/^\d{1,2}\.\d+$/.test(k) && Number(k) <= 10) return sevFromCvss(Number(k));
  return null;
}

/** Check a mapping when it is saved, so a mistake shows then rather than at the next import. */
export function validateMapping(cfg: MappedConfig) {
  parseSevValues(cfg.sevValues);
  if (cfg.type && !["vulnerability", "configuration", "alert"].includes(cfg.type)) throw new Error("Choose a record type.");
}

/** Normalize a mapped export into a batch. Mapped imports name no coverage, so they never mark findings not detected. */
export function fromMapped(text: string, name: string, cfg: MappedConfig, label: string): Batch {
  if (!cfg.title?.trim()) throw new Error("Set this connector's column mappings first: at least the column that holds each record's title.");
  const type = cfg.type === "configuration" || cfg.type === "alert" ? cfg.type : "vulnerability";
  const sevMap = parseSevValues(cfg.sevValues);
  const opens = list(cfg.openValues), closes = list(cfg.closedValues);
  const { rows, note } = readRecords(name, text);
  if (!rows.length) throw new Error(`${name} has no records.`);
  // Column names match regardless of case; a mapped column the file lacks is named with the columns it has.
  const keys = new Map<string, string>();
  for (const r of rows.slice(0, 50)) for (const k of Object.keys(r)) if (!keys.has(k.toLowerCase())) keys.set(k.toLowerCase(), k);
  const missing = MAPPED_COLUMNS.filter((f) => cfg[f]?.trim() && !keys.has(cfg[f]!.trim().toLowerCase()));
  const have = [...keys.values()].slice(0, 30).join(", ");
  if (missing.includes("title")) throw new Error(`${name}: the title column "${cfg.title}" is not in the file. Its columns are: ${have}.`);
  const col = (f: (typeof MAPPED_COLUMNS)[number]) => { const c = cfg[f]?.trim(); return c ? keys.get(c.toLowerCase()) ?? null : null; };
  const get = (r: Record<string, string>, f: (typeof MAPPED_COLUMNS)[number]) => { const c = col(f); const v = c ? r[c] : undefined; return v == null || v === "" ? null : v; };

  const assets = new Map<string, AssetObs>(), obs: Obs[] = [], warnings: string[] = [];
  let noTitle = 0, unknownSev = 0, unknownStatus = 0;
  for (const r of rows) {
    const title = get(r, "title");
    if (!title) { noTitle++; continue; }
    const hostRaw = get(r, "host"), ipRaw = get(r, "ip");
    const hostIsIp = !!hostRaw && isIp(hostRaw.trim());
    // A host value with dots that is not an address is a fully qualified name, so it matches as one.
    const hostIsFqdn = !!hostRaw && !hostIsIp && hostRaw.includes(".");
    const fqdn = normHost(get(r, "fqdn")) ?? (hostIsFqdn ? normHost(hostRaw) : null);
    const ip = ipRaw?.trim() || (hostIsIp ? hostRaw!.trim() : null);
    const hostname = hostRaw && !hostIsIp && !hostIsFqdn ? normHost(hostRaw) : null;
    const ref = fqdn ?? hostname ?? ip;
    if (ref && !assets.has(ref)) assets.set(ref, emptyAsset({ ref, hostname: hostname && hostname !== fqdn ? hostname : fqdn ? (fqdn.split(".")[0] ?? null) : hostname, fqdn, ip }));
    const sevOrig = get(r, "severity");
    const severity = mappedSeverity(sevOrig, sevMap);
    if (sevOrig && !severity) unknownSev++;
    const st = get(r, "status");
    let open: boolean | null;
    if (col("status")) {
      const k = (st ?? "").trim().toLowerCase();
      open = closes.includes(k) ? false : opens.includes(k) ? true : null;
      if (open == null) unknownStatus++;
    } else open = type === "alert" || cfg.noStatus === "unknown" ? null : true;
    const cveList = [...new Set((get(r, "cve") ?? "").match(/CVE-\d{4}-\d{4,}/gi)?.map((c) => c.toUpperCase()) ?? [])];
    const port = Number(get(r, "port"));
    const id = get(r, "id");
    const first = isoTime(get(r, "firstSeen")), last = isoTime(get(r, "lastSeen"));
    obs.push(emptyObs({
      type, assetRef: ref, sourceId: (id ?? [title, ref ?? "", get(r, "port") ?? "", cveList.join(" ")].join("|")).slice(0, 300), title: title.slice(0, 300),
      description: (get(r, "description") ?? "").slice(0, 8000), remediation: get(r, "remediation")?.slice(0, 4000) ?? null,
      severityOrig: sevOrig, severity, cves: cveList, port: Number.isInteger(port) && port > 0 && port < 65536 ? port : null, protocol: get(r, "protocol")?.toLowerCase() ?? null,
      stigRule: type === "configuration" ? stigBase(get(r, "stigRule")) : null, ccis: [...new Set((get(r, "cci") ?? "").match(/CCI-\d+/gi)?.map((c) => c.toUpperCase()) ?? [])],
      firstSeen: first, lastSeen: last, detectedAt: type === "alert" ? first ?? last : null, statusOrig: st, open,
      provenance: "file", confidence: "medium", raw: Object.fromEntries(Object.entries(r).slice(0, 80).map(([k, v]) => [k, String(v).slice(0, 2000)])),
    }));
  }
  // The import result names the file before each warning.
  if (note) warnings.push(`${note.charAt(0).toUpperCase()}${note.slice(1)}.`);
  if (noTitle) warnings.push(`${noTitle} record(s) without a title were skipped.`);
  if (unknownSev) warnings.push(`${unknownSev} severity value(s) were not recognized and are unknown; map them under severity values.`);
  if (unknownStatus) warnings.push(`${unknownStatus} status value(s) were neither an open nor a closed value, so their state is unknown.`);
  if (missing.length) warnings.push(`Mapped column(s) not in the file: ${missing.map((f) => cfg[f]).join(", ")}.`);
  const mapped = new Set(MAPPED_COLUMNS.map((f) => cfg[f]?.trim().toLowerCase()).filter(Boolean));
  const unread = [...keys.values()].filter((k) => !mapped.has(k.toLowerCase()));
  if (unread.length) warnings.push(`${unread.length} column(s) not mapped, so not normalized (kept in each record's raw copy): ${unread.slice(0, 15).join(", ")}${unread.length > 15 ? ", …" : ""}.`);
  if (keys.size > 80) warnings.push(`Records have ${keys.size} columns; the raw copy keeps the first 80.`);
  return { assets: [...assets.values()], identities: [], obs, coverage: [], warnings, sourceLabel: label };
}
