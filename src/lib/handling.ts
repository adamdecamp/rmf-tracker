import "server-only";
import { all, get, getSetting, run, setSetting } from "./db";
import { audit, type User } from "./auth";
import { notifyUsers } from "./notify";
import { unzipEntries } from "./stig-core";
import { decodeText } from "./text-decode-core";
import { parseLines, markingProblem, findIndicators, findIndicatorsInText, embeddedProblem } from "./handling-core";
export * from "./handling-core";

/** The instance's handling boundary: markings it may hold (empty: not enforced) and spillage indicators (empty: none). */
export function handlingSettings() {
  const lines = (k: string) => { try { return parseLines(getSetting(k) ?? ""); } catch { return []; } };
  return { markings: lines("integ_markings"), indicators: lines("integ_spill_words") };
}

export function saveHandling(u: User, markingsText: string, indicatorsText: string) {
  if (!u.is_admin) throw new Error("Only an administrator can change the handling boundary.");
  const markings = parseLines(markingsText), indicators = parseLines(indicatorsText);
  setSetting("integ_markings", markings.join("\n"));
  setSetting("integ_spill_words", indicators.join("\n"));
  // The indicator terms are not logged: a dirty-word list can itself be sensitive.
  audit(u, "Changed handling boundary", { details: { markings, indicators: indicators.length } });
  return { markings, indicators };
}

/** Throw if a marking can't be held here. */
export function assertMarking(marking: string | null | undefined, what?: string) {
  const p = markingProblem(marking, handlingSettings().markings, what);
  if (p) throw new Error(p);
}

export class SpillError extends Error {}

type Source = { id?: number; name: string; system_id: number | null; impl?: string; schedule_minutes?: number | null };

/**
 * A possible spill was stopped before anything was stored: audit it without content, turn off a connector that would
 * pull the same data again, and tell administrators and the system's ISSM and ISSO. Returns the message for the person.
 */
function spill(u: User | null, src: Source, rawWhat: string, rawReason: string): never {
  // Labels come from the submitter (file names, connector names): never repeat one that itself matches an indicator.
  const words = handlingSettings().indicators;
  const what = findIndicators(rawWhat, words).length ? "[name withheld: it matches a spillage indicator]" : rawWhat;
  // The connector's (or system's) own name goes into the notice's subject and body too, so it is held to the same rule.
  const name = findIndicators(src.name, words).length ? "[connector name withheld: it matches a spillage indicator]" : src.name;
  const reason = findIndicators(rawReason, words).length ? "it matched the handling boundary (details withheld)" : rawReason;
  const scheduledApi = !!src.id && (!!src.schedule_minutes || /_api$/.test(src.impl ?? ""));
  if (scheduledApi) run("UPDATE integ_connectors SET enabled = 0, last_error = ?, last_attempt_at = datetime('now') WHERE id = ?", `Turned off after a possible spill was blocked: ${reason}`.slice(0, 500), src.id!);
  audit(u, "Possible spillage blocked", { system: src.system_id ?? undefined, entity: src.id ? "integ_connector" : undefined, id: src.id, details: { source: name, what: what.slice(0, 300), reason, connector_disabled: scheduledApi || undefined } });
  const admins = all<{ id: number }>("SELECT id FROM users WHERE is_admin = 1 AND active = 1").map((r) => r.id);
  const staff = src.system_id ? all<{ user_id: number }>("SELECT DISTINCT user_id FROM effective_roles WHERE system_id = ? AND role IN ('ISSM','ISSO')", src.system_id).map((r) => r.user_id) : [];
  const sysName = src.system_id ? get<{ name: string }>("SELECT name FROM systems WHERE id = ?", src.system_id)?.name : null;
  const sys = sysName && findIndicators(sysName, words).length ? `system #${src.system_id}` : sysName;
  notifyUsers([...admins, ...staff], `Possible spillage blocked: ${name}`,
    [`An import into "${name}"${sys ? ` (${sys})` : ""} was refused because ${reason}.`, `Source: ${what.slice(0, 300)}.`, u ? `Submitted by ${u.username}.` : "Found by a scheduled sync.",
      "Nothing was stored. No content is included in this notice.", scheduledApi ? "The connector has been turned off so it cannot pull the same data again." : "",
      "Follow your organization's spillage procedure (IR-9): identify where else the data went, and contain it."].filter(Boolean).join("\n"), src.id ? `/integrations/connectors/${src.id}` : "/integrations");
  throw new SpillError(`Refused: ${reason}. Nothing was stored. Administrators and the system's ISSM and ISSO have been notified. Do not try again; follow your spillage procedure.`);
}

/**
 * A typed entry (analyst finding, evidence reference) whose text has already been submitted: a marking that is not
 * authorized means the content may be above this instance's level, so it is handled as a possible spill. A missing
 * marking is a plain refusal: nothing suggests the content is above the level.
 */
export function assertEntryMarking(u: User, src: Source, marking: string, what: string) {
  const p = markingProblem(marking, handlingSettings().markings, what);
  if (!p) return;
  if (!marking.trim()) throw new Error(p);
  spill(u, src, what, p.replace(/\.$/, ""));
}

/**
 * Expand ZIP archives so their contents are screened, not their compressed bytes. Excel, Word and PowerPoint files
 * (.xlsx, .docx, .pptx and the like) are ZIP archives of XML, so their text is screened the same way. A ZIP is known by
 * its leading bytes as well as its name, and a ZIP inside a ZIP is opened too, a few levels deep, so renaming a file or
 * wrapping it in a second archive doesn't hide it.
 */
const ZIP_NAME = /\.(zip|xlsx|xlsm|docx|docm|pptx|pptm)$/i, ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]), ZIP_DEPTH = 4;
const looksZip = (f: { name: string; data: Buffer }) => ZIP_NAME.test(f.name) || f.data.subarray(0, 4).equals(ZIP_MAGIC);
const EXPAND_BUDGET = 400 * 1024 * 1024;
function expand(files: { name: string; data: Buffer }[], depth = 0, budget = { left: EXPAND_BUDGET }) {
  const out: { name: string; text: string }[] = [];
  for (const f of files) {
    // Nested archives each have their own size limit, so cap what one upload may expand to in all.
    if (depth > 0 && (budget.left -= f.data.length) < 0) throw new Error("The upload expands beyond the 400 MB safety limit; extract it first.");
    if (looksZip(f) && depth < ZIP_DEPTH) {
      let inner: { name: string; data: Buffer }[] | null = null;
      try { inner = unzipEntries(f.data, /./); } catch { /* not readable as a ZIP: screen the bytes as they are */ }
      if (inner) out.push(...expand(inner.map((e) => ({ name: `${f.name}/${e.name}`, data: e.data })), depth + 1, budget));
      else out.push({ name: f.name, text: f.data.toString("latin1") });
    } else if (looksZip(f)) throw new Error(`${f.name} nests archives more than ${ZIP_DEPTH} deep; extract it first.`);
    else out.push({ name: f.name, text: decodeText(f.data) });
  }
  return out;
}

/**
 * Screen uploaded files before they are parsed or previewed: checklist markings must be authorized, and no spillage
 * indicator may appear anywhere in the (decompressed) content.
 */
export function screenFiles(u: User | null, src: Source, files: { name: string; data: Buffer }[]) {
  const h = handlingSettings();
  if (!h.markings.length && !h.indicators.length) return;
  for (const f of expand(files)) {
    // The name is submitted content too.
    const nameHits = findIndicators(f.name, h.indicators);
    if (nameHits.length) spill(u, src, f.name, `a file name matched spillage indicator${nameHits.length === 1 ? "" : "s"} #${nameHits.join(", #")} on the administrator's list`);
    const p = embeddedProblem(f.name, f.text, h.markings);
    if (p) spill(u, src, f.name, p.replace(/\.$/, ""));
    const hits = findIndicatorsInText(f.text, h.indicators);
    if (hits.length) spill(u, src, f.name, `it matched spillage indicator${hits.length === 1 ? "" : "s"} #${hits.join(", #")} on the administrator's list`);
  }
}

/**
 * Screen every file in a submitted form before the action that receives it runs: spreadsheet imports, evidence and
 * policy documents, and any other upload, not only the Scans and STIGs tabs and the integration connectors. `where` is
 * the page it came from, for the audit record and the notice.
 */
export async function screenFormFiles(u: User, where: string, systemId: number | null, entries: Iterable<unknown>) {
  const h = handlingSettings();
  if (!h.markings.length && !h.indicators.length) return;
  const files: { name: string; data: Buffer }[] = [];
  for (const v of entries) if (v instanceof File && v.size) files.push({ name: v.name, data: Buffer.from(await v.arrayBuffer()) });
  if (files.length) screenFiles(u, { name: `Upload on ${where}`, system_id: systemId }, files);
}

/** Screen records already parsed (API syncs, previews, analyst entries) before they are shown or stored. */
export function screenRecords(u: User | null, src: Source, label: string, records: unknown) {
  const h = handlingSettings();
  if (!h.indicators.length) return;
  // Screen the string values themselves: JSON text would turn a line break into "\n" and hide a term at a line start.
  const parts: string[] = [];
  const walk = (v: unknown, depth: number) => {
    if (depth > 40 || v == null) return;
    if (typeof v === "string") parts.push(v);
    else if (Array.isArray(v)) for (const x of v) walk(x, depth + 1);
    else if (typeof v === "object") for (const [k, x] of Object.entries(v)) { parts.push(k); walk(x, depth + 1); }
  };
  walk(records, 0);
  const hits = findIndicators(parts.join("\n"), h.indicators);
  if (hits.length) spill(u, src, label, `it matched spillage indicator${hits.length === 1 ? "" : "s"} #${hits.join(", #")} on the administrator's list`);
}
