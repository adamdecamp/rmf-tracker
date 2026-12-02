import "server-only";
import { all, get, run } from "./db";
import { SCAN_POAM_SOURCE } from "./scan-core";
import { audit, hasRole, type User } from "./auth";
import { EDITOR_ROLES } from "./rmf";
import { registration } from "./registration";
import { fr26, frRelevant } from "./fedramp26";
import { vulnsByPlugin } from "./scan";
import { kevMap } from "./kev";
import { kevMatches } from "./kev-core";
import { ocrPicture } from "./fedramp-ocr";
import { scnOutstanding } from "./changes";
import type { OpsInput } from "./fedramp-ops-core";
import { painSeverity, vulnStatus, vulnProblem, reduce, vdtReport, aviReport, historyReport, type Vuln, type Cls } from "./fedramp-ver-core";

type Row = Omit<Vuln, "reductions" | "kev_due"> & { system_id: number; source: string; source_ref: string; cves: string; reductions: string; poam_id: number | null };
const toVuln = (r: Row, kev = kevMap()): Vuln & { source: string; source_ref: string; cves: string[]; poam_id: number | null } => {
  const cves = JSON.parse(r.cves || "[]") as string[];
  return { ...r, cves, reductions: JSON.parse(r.reductions || "[]"), kev_due: kevMatches(cves, kev)[0]?.due ?? null };
};
const must = (u: User, systemId: number) => { if (!hasRole(u, systemId, EDITOR_ROLES)) throw new Error("You need the SO, ISSM, ISSO, CCP or PO role on this system to record vulnerability evaluations."); };

/** The class the timeframes are read for: the recorded one, or none (timeframes then aren't computed). */
const clsOf = (systemId: number): Cls | null => frRelevant(systemId).profile?.cls ?? null;

/** The system's vulnerability records with their status against the class's timeframes. */
export function frVulns(systemId: number, now = new Date().toISOString()) {
  const kev = kevMap(), cls = clsOf(systemId), d = fr26();
  return all<Row>("SELECT * FROM fr_vulns WHERE system_id = ? ORDER BY disposition <> '', accepted, id DESC", systemId).map((r) => {
    const v = toVuln(r, kev);
    return { v, st: cls ? vulnStatus(v, d, cls, now) : { evaluationDue: null, mitigationDue: null, acceptBy: null, overdue: false, why: [], mustAccept: false } };
  });
}
export const frVuln = (systemId: number, id: number) => frVulns(systemId).find((x) => x.v.id === id) ?? null;

/** Detected findings not yet under a record: current scan plugin groups and open connector vulnerabilities. */
export function frVulnCandidates(systemId: number) {
  const have = new Set(all<{ k: string }>("SELECT source || ':' || source_ref AS k FROM fr_vulns WHERE system_id = ? AND source <> 'manual'", systemId).map((r) => r.k));
  const scans = vulnsByPlugin(systemId).filter((g) => !have.has(`scan:${g.plugin_id}`))
    .map((g) => ({ source: "scan" as const, ref: String(g.plugin_id), title: g.plugin_name, detected: g.first_seen, cves: g.cves, hosts: g.hosts.length, sourceName: "Vulnerability scan" }));
  const findings = all<{ id: number; title: string; first_seen: string; cves: string }>("SELECT id, title, first_seen, cves FROM integ_findings WHERE system_id = ? AND type = 'vulnerability' AND status = 'Open' ORDER BY first_seen", systemId)
    .filter((f) => !have.has(`finding:${f.id}`)).map((f) => ({ source: "finding" as const, ref: String(f.id), title: f.title, detected: f.first_seen, cves: JSON.parse(f.cves || "[]") as string[], hosts: 1, sourceName: "Security tool" }));
  return [...scans, ...findings];
}

/** Open a record for detected findings (or one entered by hand). The detection time comes from the source. */
export function openFrVuln(u: User, systemId: number, x: { source: "scan" | "finding" | "manual"; ref?: string; title?: string; detected_at?: string; detection_source?: string }) {
  must(u, systemId);
  let title = (x.title ?? "").trim(), detected = x.detected_at ?? "", src = (x.detection_source ?? "").trim(), cves: string[] = [];
  if (x.source !== "manual") {
    const c = frVulnCandidates(systemId).find((y) => y.source === x.source && y.ref === x.ref);
    if (!c) throw new Error("That finding is already under a record or is no longer open.");
    title = title || c.title; detected = c.detected; cves = c.cves; src = src || c.sourceName;
  }
  if (!title) throw new Error("Describe the vulnerability.");
  if (!detected) throw new Error("Enter when it was detected.");
  const id = Number(run("INSERT INTO fr_vulns(system_id, source, source_ref, title, cves, detected_at, detection_source, created_by) VALUES (?,?,?,?,?,?,?,?)",
    systemId, x.source, x.source === "manual" ? "" : x.ref ?? "", title.slice(0, 500), JSON.stringify(cves), detected, src.slice(0, 200), u.id).lastInsertRowid);
  audit(u, "Opened a FedRAMP vulnerability record", { system: systemId, details: { id, source: x.source, ref: x.ref } });
  return id;
}

/** Open records for every current scan group and connector vulnerability not yet under one. */
export function openAllFrVulns(u: User, systemId: number) {
  must(u, systemId);
  let n = 0;
  for (const c of frVulnCandidates(systemId)) { openFrVuln(u, systemId, { source: c.source, ref: c.ref }); n++; }
  return n;
}

type Eval = Pick<Vuln, "title" | "detection_source" | "evaluated_at" | "irv" | "lev" | "pain" | "next_at" | "next_rating" | "accepted" | "acceptance" | "disposition" | "disposed_at" | "impact" | "supplementary">;
/** Record the evaluation (VER-EVA), acceptance and disposition. A lower N-rating than before is recorded as a reduction. */
export function saveFrVuln(u: User, systemId: number, id: number, x: Eval, now = new Date().toISOString()) {
  must(u, systemId);
  const cur = frVuln(systemId, id);
  if (!cur) throw new Error("Vulnerability record not found.");
  let v: Vuln = { ...cur.v, ...x, title: x.title.trim().slice(0, 500), acceptance: x.acceptance.trim().slice(0, 4000), impact: x.impact.trim().slice(0, 2000), supplementary: x.supplementary.trim().slice(0, 4000),
    disposed_at: x.disposition ? (x.disposed_at ?? cur.v.disposed_at ?? now) : null, pain: cur.v.pain };
  const p = vulnProblem({ ...v, pain: x.pain });
  if (p) throw new Error(p);
  if (cur.v.pain != null && x.pain != null && x.pain < cur.v.pain && cur.v.evaluated_at) v = reduce(v, x.pain, now);
  else v = { ...v, pain: x.pain };
  v = { ...v, next_at: x.next_at, next_rating: x.next_rating };
  run(`UPDATE fr_vulns SET title = ?, detection_source = ?, evaluated_at = ?, irv = ?, lev = ?, pain = ?, reductions = ?, next_at = ?, next_rating = ?, accepted = ?, acceptance = ?,
    disposition = ?, disposed_at = ?, impact = ?, supplementary = ?, updated_at = datetime('now') WHERE id = ?`,
    v.title, v.detection_source.trim().slice(0, 200), v.evaluated_at, v.irv, v.lev, v.pain, JSON.stringify(v.reductions), v.next_at, v.next_rating, v.accepted ? 1 : 0, v.acceptance, v.disposition, v.disposed_at, v.impact, v.supplementary, id);
  audit(u, "Recorded a FedRAMP vulnerability evaluation", { system: systemId, details: { id, pain: v.pain, irv: v.irv, lev: v.lev, accepted: !!v.accepted, disposition: v.disposition || undefined, reduced: v.reductions.length > cur.v.reductions.length || undefined } });
}

/** The three reports, from the records and the system's Certification Package Overview URI. */
export function verReports(systemId: number, from: string, to: string, now = new Date().toISOString()) {
  const vs = frVulns(systemId, now), uri = registration(systemId).fr_cpo_uri;
  return { vdt: vdtReport(vs, from, to, uri), avi: aviReport(vs, from, to, uri), history: historyReport(vs, now, uri) };
}

/** Counts for the FedRAMP 2026 tab. */
export function verPicture(systemId: number) {
  const vs = frVulns(systemId);
  return { total: vs.length, open: vs.filter(({ v }) => !v.disposition && !v.accepted).length, unevaluated: vs.filter(({ v }) => !v.evaluated_at && !v.disposition).length,
    overdue: vs.filter(({ st }) => st.overdue).length, mustAccept: vs.filter(({ st }) => st.mustAccept).length, accepted: vs.filter(({ v }) => !!v.accepted && !v.disposition).length,
    candidates: frVulnCandidates(systemId).length, hasClass: !!clsOf(systemId) };
}

/** The FedRAMP reminder input for a system with a certification profile, or null without one. */
export function fedrampOpsInput(systemId: number, name: string, now = new Date().toISOString()): OpsInput | null {
  if (!frRelevant(systemId).profile) return null;
  const ocr = ocrPicture(systemId);
  return {
    system_id: systemId, system: name,
    vulns: frVulns(systemId, now).filter(({ v }) => !v.disposition && !v.accepted).map(({ v, st }) => ({ id: v.id, title: v.title, evaluated: !!v.evaluated_at, evaluationDue: st.evaluationDue, mitigationDue: st.mitigationDue, overdue: st.overdue, mustAccept: st.mustAccept, why: st.why })),
    notices: scnOutstanding(systemId, now.slice(0, 10)).map(({ change, n }) => ({ changeId: change.id, changeTitle: change.title, label: n.label, rule: n.rule, due: n.due, state: n.state })),
    ocr: { due: ocr.due, overdue: ocr.overdue, none: !ocr.last },
  };
}

type PoamLink = { id: number; status: string; weakness: string; how: "linked" | "scan" | "finding" };
/**
 * The POA&M item a record tracks with: one linked explicitly, else the scan item for its plugin, else the item a security-tool
 * finding was raised to. Null when there is none.
 */
export function linkedPoam(systemId: number, v: { poam_id?: number | null; source: string; source_ref: string }): PoamLink | null {
  const one = (id: number | null | undefined, how: PoamLink["how"]): PoamLink | null => {
    if (!id) return null;
    const p = get<{ id: number; status: string; weakness: string }>("SELECT id, status, weakness FROM poam_items WHERE id = ? AND system_id = ?", id, systemId);
    return p ? { ...p, how } : null;
  };
  if (v.poam_id) return one(v.poam_id, "linked");
  if (v.source === "scan") {
    const p = get<{ id: number; status: string; weakness: string }>("SELECT id, status, weakness FROM poam_items WHERE system_id = ? AND source = ? AND weakness LIKE ? ORDER BY status IN ('Completed','Closed'), id DESC LIMIT 1", systemId, SCAN_POAM_SOURCE, `% Plugin ${v.source_ref}:%`);
    return p ? { ...p, how: "scan" } : null;
  }
  if (v.source === "finding") return one(get<{ poam_id: number | null }>("SELECT poam_id FROM integ_findings WHERE id = ? AND system_id = ?", Number(v.source_ref), systemId)?.poam_id, "finding");
  return null;
}

/** Link a record to a POA&M item of the same system, or clear the explicit link (null). */
export function linkFrVulnPoam(u: User, systemId: number, id: number, poamId: number | null) {
  must(u, systemId);
  if (!frVuln(systemId, id)) throw new Error("Vulnerability record not found.");
  if (poamId && !get("SELECT 1 AS x FROM poam_items WHERE id = ? AND system_id = ?", poamId, systemId)) throw new Error(`POA&M item #${poamId} isn't on this system.`);
  run("UPDATE fr_vulns SET poam_id = ?, updated_at = datetime('now') WHERE id = ?", poamId, id);
  audit(u, poamId ? "Linked a FedRAMP vulnerability record to a POA&M item" : "Cleared a FedRAMP vulnerability record's POA&M link", { system: systemId, details: { id, poam: poamId ?? undefined } });
}

/** Raise a POA&M item for a record that has none: severity from its N-rating, due by its next deadline. */
export function raiseFrVulnPoam(u: User, systemId: number, id: number) {
  must(u, systemId);
  const r = frVuln(systemId, id);
  if (!r) throw new Error("Vulnerability record not found.");
  if (linkedPoam(systemId, r.v)) throw new Error("This record already has a POA&M item.");
  const { v, st } = r;
  const desc = [`FedRAMP vulnerability record VULN-${v.id} (detected ${v.detected_at.slice(0, 10)}${v.detection_source ? ` by ${v.detection_source}` : ""}).`,
    v.pain != null ? `Potential Agency Impact N${v.pain}; internet-reachable: ${v.irv ? "yes" : v.irv === 0 ? "no" : "not evaluated"}; likely exploitable: ${v.lev ? "yes" : v.lev === 0 ? "no" : "not evaluated"}.` : "Not evaluated yet.",
    v.cves.length ? `CVEs: ${v.cves.join(", ")}` : ""].filter(Boolean).join("\n");
  const due = (st.mitigationDue ?? st.evaluationDue)?.slice(0, 10) ?? null;
  const pid = Number(run("INSERT INTO poam_items(system_id, control_id, weakness, description, source, severity, status, scheduled_completion) VALUES (?,?,?,?,?,?,?,?)",
    systemId, "ra-5", `VULN-${v.id}: ${v.title}`.slice(0, 300), desc, "FedRAMP vulnerability record", painSeverity(v.pain), "Open", due).lastInsertRowid);
  run("UPDATE fr_vulns SET poam_id = ?, updated_at = datetime('now') WHERE id = ?", pid, id);
  audit(u, "Raised a POA&M item from a FedRAMP vulnerability record", { system: systemId, details: { id, poam: pid } });
  return pid;
}

/** The records tracking with a POA&M item (for its page). */
export function frVulnsForPoam(systemId: number, poamId: number) {
  return frVulns(systemId).filter(({ v }) => linkedPoam(systemId, v)?.id === poamId);
}
