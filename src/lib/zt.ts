import "server-only";
import fs from "node:fs";
import path from "node:path";
import { all, DATA_DIR, APP_ROOT } from "./db";
import { ztFromControl, ztRollup, levelReadiness, type ZtStatus, type ZtMode } from "./zt-core";
export * from "./zt-core";
import { bareId } from "./rev";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type ZtActivity = {
  id: string; name: string; level: "Target" | "Advanced"; phase: string; pillar: string; capId: string; capName: string;
  zig: string; zigAct: string; zigCite: string; controls: string[]; classified: string[]; cite: string; src: string; conf: string;
};
export type ZtControl = {
  id: string; fam: string; name: string; pillars: string[]; dotmlpf: string | null; caps: [string, string][];
  acts: [string, string, string, string][]; ovCite: string; cnssi: string | null; cnssiCite: string | null; clsOv: string | null;
  c1015: string | null; zig: string | null; csfc: number; notes: string | null;
};
export type ZtData = {
  version: string; built: string; acts: ZtActivity[]; ctrls: Record<string, ZtControl>; catalog: Record<string, [string, number]>;
  sources: string[][]; preds: Record<string, { pred: string[]; succ: string[]; cite: string }>; cf: string[][];
  nss: Record<string, [string, number, string]>;
};

const BUNDLED = path.join(APP_ROOT, "data", "zt", "zt-overlays.json");
const OVERRIDE = () => path.join(DATA_DIR, "zt-overlays.json");

type G = typeof globalThis & { __zt?: { mtime: number; file: string; data: ZtData } };

/** Bundled dataset, or an admin-uploaded replacement in the runtime data folder. */
export function ztData(): ZtData {
  const file = fs.existsSync(OVERRIDE()) ? OVERRIDE() : BUNDLED;
  const mtime = fs.statSync(file).mtimeMs;
  const g = globalThis as G;
  if (!g.__zt || g.__zt.file !== file || g.__zt.mtime !== mtime) g.__zt = { file, mtime, data: JSON.parse(fs.readFileSync(file, "utf8")) };
  return g.__zt.data;
}
export const ztSourceIsOverride = () => fs.existsSync(OVERRIDE());

/** Accept a ZT Control Compliance Mapper .html (embedded ztdata block) or its JSON dataset. */
export function installZtDataset(text: string) {
  let json = text.trim();
  if (!json.startsWith("{")) {
    const m = json.match(/<script type="application\/json" id="ztdata">([\s\S]*?)<\/script>/);
    if (!m) throw new Error("No embedded ztdata dataset found in that file.");
    json = m[1];
  }
  const d = JSON.parse(json) as ZtData;
  if (!Array.isArray(d.acts) || !d.ctrls || !d.preds || !d.nss) throw new Error("Not a ZT Control Compliance Mapper dataset (needs acts, ctrls, preds, nss).");
  for (const a of d.acts) if (typeof a.id !== "string" || !Array.isArray(a.controls)) throw new Error("Activity records are malformed.");
  fs.writeFileSync(OVERRIDE(), JSON.stringify(d));
  return { activities: d.acts.length, controls: Object.keys(d.ctrls).length, built: d.built };
}
export function resetZtDataset() {
  if (fs.existsSync(OVERRIDE())) fs.unlinkSync(OVERRIDE());
}

/** "AC-2(7)" -> "ac-2.7" (OSCAL id) */
export const toOscalId = (id: string) => id.trim().toLowerCase().replace(/\s+/g, "").replace(/\((\d+)\)/g, ".$1").replace(/-0+(\d)/, "-$1");
/** "ac-2.7" -> "AC-2(7)" */
export const toZtId = (id: string) => bareId(id).toUpperCase().replace(/\.(\d+)/g, "($1)");

export const PILLARS = ["User", "Device", "Application & Workload", "Data", "Network & Environment", "Automation & Orchestration", "Visibility & Analytics"];

export type SysControl = { control_id: string; included: number; impl_status: string; assess_status: string; inherited_status?: string | null; inherited_assess?: string | null };

export function ztReadiness(rows: SysControl[], mode: ZtMode = "standard", threshold = 80) {
  const d = ztData();
  const map = new Map<string, ZtStatus>();
  for (const r of rows) map.set(toZtId(r.control_id), ztFromControl(r));
  const cs = (id: string): ZtStatus => map.get(id) ?? "M";
  return ztRollup(d, cs, mode, threshold);
}

/**
 * A system's ZT Target readiness (as ztReadiness(systemControls(id)).levels.Target.ready), from only the columns it reads,
 * for pages that show it for every system. Inherited controls take the provider's statuses, as systemControls gives them.
 */
export function ztTargetReady(systemId: number, mode: ZtMode = "standard", threshold = 80): number | null {
  const rows = all<{ control_id: string; included: number; impl_status: string; assess_status: string; inherited_status: string | null; inherited_assess: string | null }>(
    `SELECT sc.control_id, sc.included, sc.impl_status, sc.assess_status,
       CASE WHEN sc.control_type = 'Common' THEN p.impl_status END AS inherited_status,
       CASE WHEN sc.control_type = 'Common' THEN p.assess_status END AS inherited_assess
     FROM system_controls sc LEFT JOIN system_controls p ON sc.control_type = 'Common' AND p.system_id = sc.inherited_from AND p.control_id = sc.control_id
     WHERE sc.system_id = ?`, systemId);
  if (!rows.length) return null;
  // No catalog join or ordering: the dashboard runs this for every system, and a map by control id needs neither.
  const map = new Map<string, ZtStatus>();
  for (const r of rows) map.set(toZtId(r.control_id), ztFromControl(r));
  return levelReadiness(ztData(), (id) => map.get(id) ?? "M", "Target", mode, threshold);
}

/** Controls an overlay adds: ZT Target, ZT Target+Advanced, or the CNSSI 1253E Classified System Overlay. */
export function overlayControls(kind: "zt-target" | "zt-advanced" | "classified"): string[] {
  const d = ztData();
  const ids = new Set<string>();
  if (kind === "classified") {
    for (const r of d.cf) if (r[0] === "Classified Overlay - no ZT mapping" || r[0] === "Classified Overlay - ZT mapped") ids.add(r[1]);
  } else {
    for (const a of d.acts) if (a.level === "Target" || kind === "zt-advanced") a.controls.forEach((c) => ids.add(c));
  }
  return [...ids].map(toOscalId);
}

/** CNSSI 1253 baseline at a given impact level (entries at that level or below). */
export function cnssiBaseline(level: "Low" | "Moderate" | "High"): string[] {
  const max = "LMH".indexOf(level[0]);
  return Object.entries(ztData().nss).filter(([, v]) => "LMH".indexOf(v[0]) <= max).map(([k]) => toOscalId(k));
}

export function ztForControl(oscalId: string) {
  const d = ztData();
  const zid = toZtId(oscalId);
  return { info: d.ctrls[zid] as ZtControl | undefined, nss: d.nss[zid], acts: d.acts.filter((a) => a.controls.includes(zid)) };
}
