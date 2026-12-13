/**
 * MITRE ATT&CK (Enterprise) and the Center for Threat-Informed Defense's mappings of SP 800-53 Rev. 5 controls to it,
 * bundled in data/attack/enterprise-attack.json by scripts/convert-attack.mjs. From a system's controls this works out,
 * for each technique, whether a control that mitigates it is implemented, only planned, or missing: a threat-informed
 * view of the selection (RA-3, PM-16, SA-8, CA-7). Pure.
 */

export type Tactic = { id: string; short: string; name: string; order: number; summary: string };
export type Technique = { id: string; name: string; tactics: string[]; platforms: string[]; summary: string };
export type AttackData = {
  format: "rmf-tracker-attack/1"; domain: string; version: string; notice: string;
  sources: { name: string; url: string; file: string; sha256: string }[];
  tactics: Tactic[]; techniques: Technique[];
  /** Technique id → SP 800-53 Rev. 5 base controls (ids such as "ac-2") that mitigate it. */
  mitigatedBy: Record<string, string[]>;
  /** Techniques the mappings say no SP 800-53 control mitigates (for example abuse of a provider's own resources). */
  unmappable: string[];
};

export const TECHNIQUE_ID = /^T\d{4}(\.\d{3})?$/;
export const attackUrl = (id: string) => `https://attack.mitre.org/${id.startsWith("TA") ? "tactics" : "techniques"}/${id.replace(".", "/")}/`;
export const parentOf = (id: string) => (id.includes(".") ? id.split(".")[0] : null);

/**
 * How well a system's controls answer a technique.
 * - mitigated: at least one mapped control is selected and implemented (by the system or its provider).
 * - planned: mapped controls are selected, none implemented yet.
 * - gap: mapped controls exist but none is selected (or all are tailored out).
 * - unmappable: the mappings say no SP 800-53 control mitigates it.
 * - unmapped: the mappings don't cover it.
 */
export type Coverage = "mitigated" | "planned" | "gap" | "unmappable" | "unmapped";
export const COVERAGE: Record<Coverage, { label: string; tone: string; why: string }> = {
  mitigated: { label: "Mitigated", tone: "ok", why: "A control that mitigates it is selected and implemented." },
  planned: { label: "Planned", tone: "warn", why: "Controls that mitigate it are selected but none is implemented yet." },
  gap: { label: "Gap", tone: "bad", why: "None of the controls that mitigate it is selected." },
  unmappable: { label: "No 800-53 mitigation", tone: "", why: "The mappings say no SP 800-53 control mitigates it; it needs other measures or acceptance." },
  unmapped: { label: "Not mapped", tone: "", why: "The mappings do not cover this technique." },
};
export const COVERAGE_ORDER: Coverage[] = ["gap", "planned", "mitigated", "unmappable", "unmapped"];

/** One of a system's controls, by its base SP 800-53 id without revision ("ac-2"). */
export type SystemControl = { id: string; included: boolean; implemented: boolean };
export const IMPLEMENTED = new Set(["Implemented", "Alternative Implementation"]);

export type TechniqueCoverage = {
  technique: Technique; coverage: Coverage;
  /** The mapped controls with what the system has for each. */
  controls: { id: string; state: "implemented" | "selected" | "absent" }[];
};

export function coverageOf(data: AttackData, controls: SystemControl[]): TechniqueCoverage[] {
  const by = new Map(controls.map((c) => [c.id, c]));
  const unmappable = new Set(data.unmappable);
  return data.techniques.map((technique) => {
    const mapped = data.mitigatedBy[technique.id] ?? [];
    const list = mapped.map((id) => {
      const c = by.get(id);
      return { id, state: (!c || !c.included ? "absent" : c.implemented ? "implemented" : "selected") as "implemented" | "selected" | "absent" };
    });
    const coverage: Coverage = !mapped.length ? (unmappable.has(technique.id) ? "unmappable" : "unmapped")
      : list.some((c) => c.state === "implemented") ? "mitigated" : list.some((c) => c.state === "selected") ? "planned" : "gap";
    return { technique, coverage, controls: list };
  });
}

export type TacticTally = { tactic: Tactic; counts: Record<Coverage, number>; total: number };
/** Counts per tactic (a technique under several tactics counts in each), in matrix order. */
export function tallyByTactic(data: AttackData, rows: TechniqueCoverage[]): TacticTally[] {
  return data.tactics.map((tactic) => {
    const counts = Object.fromEntries(COVERAGE_ORDER.map((c) => [c, 0])) as Record<Coverage, number>;
    let total = 0;
    for (const r of rows) if (r.technique.tactics.includes(tactic.short)) { counts[r.coverage]++; total++; }
    return { tactic, counts, total };
  });
}
export function tally(rows: TechniqueCoverage[]): Record<Coverage, number> {
  const counts = Object.fromEntries(COVERAGE_ORDER.map((c) => [c, 0])) as Record<Coverage, number>;
  for (const r of rows) counts[r.coverage]++;
  return counts;
}

/** Control id → the techniques it helps mitigate. */
export function techniquesByControl(data: AttackData): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const [t, cs] of Object.entries(data.mitigatedBy)) for (const c of cs) { if (!m.has(c)) m.set(c, []); m.get(c)!.push(t); }
  return m;
}

/** Techniques whose id, name or summary contains every word of the query, case aside. */
export function searchTechniques(list: Technique[], query: string): Technique[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((t) => { const hay = `${t.id} ${t.name} ${t.summary}`.toLowerCase(); return words.every((w) => hay.includes(w)); });
}

/** A control id as the mappings write it, from a system's control id of either revision ("r4_ac-2" → "ac-2"). */
export const mappingId = (controlId: string) => controlId.replace(/^r4_/, "");
