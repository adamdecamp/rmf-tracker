import "server-only";
import { getSetting, setSetting } from "./db";
import { audit, type User } from "./auth";
import { moduleOn } from "./modules";
import { dhsData } from "./dhs-baselines";
import { fedrampData } from "./fedramp-baselines";
import { readTimelines, timelineChanges, remediationLines, type Timelines } from "./remediation-core";

const KEY = "remediation_timelines";

/** The organization's remediation timelines (defaults where none are set). */
export const remediationTimelines = (): Timelines => readTimelines(getSetting(KEY));

export function saveRemediationTimelines(u: User, next: Timelines) {
  const changes = timelineChanges(remediationTimelines(), next);
  setSetting(KEY, JSON.stringify(next));
  if (changes.length) audit(u, "Set remediation timelines", { details: { changes } });
  return changes.length;
}

/** What the bundled agency baselines say, for reference beside the settings: DHS 4300A and FedRAMP (when those modules are on). */
export function timelineReferences(): { source: string; lines: string[] }[] {
  const out: { source: string; lines: string[] }[] = [];
  if (moduleOn("dhs")) {
    const d = dhsData().details.moderate;
    const lines = [...remediationLines(d["ra-5"]?.tier1), ...remediationLines(d["si-2"]?.tier1)];
    if (lines.length) out.push({ source: "DHS 4300A Attachment CC (Moderate, Tier 1 values)", lines });
  }
  if (moduleOn("fedramp")) {
    const d = fedrampData().details.moderate;
    const lines = [...remediationLines(d["ra-5"]?.params), ...remediationLines(d["si-2"]?.params)];
    if (lines.length) out.push({ source: "FedRAMP legacy Rev. 5 baseline (Moderate)", lines });
  }
  return out;
}
