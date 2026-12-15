// Configuration checks from every connected tool (SCAP/XCCDF results, STIG checklists), rolled up to SP 800-53 controls
// through their CCIs: the same rule as the STIGs tab, so a control is Other Than Satisfied when any mapped check is open.
// Pure, so it is unit-tested directly.
import { controlsForCcis, controlStigResult, type CciMap } from "./stig-core.ts";

export type CheckStatus = "Open" | "NotAFinding" | "Not_Applicable" | "Not_Reviewed";
export type ConfigFinding = {
  id: number; title: string; severity: string | null; status: string; asset: string | null; stig_rule: string | null;
  obs: { product: string; state: string; status_orig: string | null; ccis: string[] }[];
};

const NA = /^not[\s_-]?applicable$|^notapplicable$/i;

/**
 * One result per finding from its current observations (ones the source no longer reports are left out):
 * any open check is Open (an exception does not make it pass); otherwise any check not yet reviewed is Not Reviewed;
 * all not applicable is Not Applicable; and a pass, a verified fix or a false positive is Not a Finding.
 */
export function checkStatus(f: ConfigFinding): CheckStatus | null {
  const cur = f.obs.filter((o) => o.state !== "not detected");
  if (!cur.length) return null;
  if (f.status !== "False positive" && cur.some((o) => o.state === "open")) return "Open";
  if (cur.every((o) => o.state !== "open" && NA.test(o.status_orig ?? ""))) return "Not_Applicable";
  if (f.status === "False positive" || f.status === "Closed - verified") return "NotAFinding";
  if (cur.some((o) => o.state === "unknown")) return "Not_Reviewed";
  return "NotAFinding";
}

export type ControlRow = {
  control: string; result: ReturnType<typeof controlStigResult>; total: number;
  open: { id: number; title: string; rule: string | null; asset: string | null; severity: string | null }[];
  pass: number; na: number; notReviewed: number; sources: string[];
};

/** Per-control results, plus how many checks could not be mapped for the system's revision. */
export function controlRollup(findings: ConfigFinding[], map: CciMap, rev: "rev4" | "rev5") {
  const by = new Map<string, { f: ConfigFinding; st: CheckStatus }[]>();
  let checks = 0, noCci = 0, otherRev = 0;
  for (const f of findings) {
    const st = checkStatus(f);
    if (!st) continue;
    checks++;
    const ccis = [...new Set(f.obs.flatMap((o) => o.ccis))];
    if (!ccis.length) { noCci++; continue; }
    const controls = controlsForCcis(ccis, map, rev);
    if (!controls.length) { if (controlsForCcis(ccis, map, rev === "rev4" ? "rev5" : "rev4").length) otherRev++; else noCci++; continue; }
    for (const c of controls) by.set(c, [...(by.get(c) ?? []), { f, st }]);
  }
  const rows: ControlRow[] = [...by.entries()].map(([control, list]) => ({
    control, result: controlStigResult(list.map((x) => ({ status: x.st, severity: x.f.severity ?? "", ccis: [] }))), total: list.length,
    open: list.filter((x) => x.st === "Open").map((x) => ({ id: x.f.id, title: x.f.title, rule: x.f.stig_rule, asset: x.f.asset, severity: x.f.severity })),
    pass: list.filter((x) => x.st === "NotAFinding").length, na: list.filter((x) => x.st === "Not_Applicable").length, notReviewed: list.filter((x) => x.st === "Not_Reviewed").length,
    sources: [...new Set(list.flatMap((x) => x.f.obs.map((o) => o.product)))].sort(),
  }));
  const order = { "Other Than Satisfied": 0, null: 1, Satisfied: 2, "Not Applicable": 3 } as Record<string, number>;
  rows.sort((a, b) => (order[String(a.result)] ?? NaN) - (order[String(b.result)] ?? NaN) || a.control.localeCompare(b.control, undefined, { numeric: true }));
  return { rows, checks, noCci, otherRev };
}

/** Assessment severity for a control: High with any CAT I (critical or high) open check, else Moderate with a medium, else Low. */
export const rollupSeverity = (r: ControlRow) => (r.open.some((o) => o.severity === "critical" || o.severity === "high") ? "High" : r.open.some((o) => o.severity === "medium") ? "Moderate" : "Low");
