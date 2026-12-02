// FedRAMP Incident Evaluation and Communication (IEC rules of the Consolidated Rules for 2026) for an incident: whether it
// is a FedRAMP Reportable Incident (IEC-CSO-EFR), its Potential Agency Impact N-rating (IEC-CSO-EFI; N5 by default,
// IEC-CSO-DPR), the fields of the Initial, Ongoing and Final reports (IEC-CSO-IIR, -OIR, -FIR), and the report as JSON shaped
// by FedRAMP's draft schema fedramp-incident-report-schema-2026-06-24.json ($schemaVersion 0.2.1). Pure.

export const IEC_REPORTS = ["Initial", "Ongoing", "Final"] as const;
export type IecReport = (typeof IEC_REPORTS)[number];
export const PAIN_TEXT: Record<number, string> = {
  1: "likely minimal customer effect on one or more agencies", 2: "likely narrow customer effect on one or more agencies",
  3: "likely disruptive customer effect on one agency", 4: "likely debilitating effect on one agency, or disruptive effect on more than one",
  5: "likely debilitating customer effect on more than one agency",
};

export type Iec = {
  reportable: "" | "yes" | "no"; evaluatedAt: string | null; evaluation: string;
  pain: number | null; painHistory: { at: string; rating: number }[]; painNotes: string;
  coordinator: string; startedAt: string | null; detectionSource: string; functionalImpact: string; recoveryPlan: string; agencies: string[];
  observedActivity: string; iocs: string[]; cves: string[]; responseActivities: string; resolvedAt: string | null;
  sent: { type: IecReport; at: string }[];
};
export const EMPTY_IEC: Iec = { reportable: "", evaluatedAt: null, evaluation: "", pain: null, painHistory: [], painNotes: "", coordinator: "", startedAt: null, detectionSource: "",
  functionalImpact: "", recoveryPlan: "", agencies: [], observedActivity: "", iocs: [], cves: [], responseActivities: "", resolvedAt: null, sent: [] };

export function parseIec(json: string | null | undefined): Iec {
  try { const o = JSON.parse(json || "{}"); return { ...EMPTY_IEC, ...o, painHistory: o.painHistory ?? [], agencies: o.agencies ?? [], iocs: o.iocs ?? [], cves: o.cves ?? [], sent: o.sent ?? [] }; }
  catch { return { ...EMPTY_IEC, painHistory: [], agencies: [], iocs: [], cves: [], sent: [] }; }
}

const CVE = /^CVE-[0-9]{4}-[0-9]{4,}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/;
/** A list from a form field: one per line or comma separated, trimmed, without blanks or repeats. */
export const listOf = (v: string) => [...new Set(v.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean))];

export function iecProblem(x: Iec): string | null {
  if (!["", "yes", "no"].includes(x.reportable)) return "Unknown evaluation result.";
  if (x.reportable && !x.evaluation.trim()) return "Explain the evaluation: does it affect, or likely affect, the confidentiality or integrity of federal customer data (IEC-CSO-EFR)?";
  if (x.pain != null && !(Number.isInteger(x.pain) && x.pain >= 1 && x.pain <= 5)) return "A Potential Agency Impact N-rating for an incident is N1 to N5 (IEC-CSO-EFI).";
  for (const t of [x.evaluatedAt, x.startedAt, x.resolvedAt]) if (t && !TIME.test(t)) return "Enter times as dates and times.";
  const bad = x.cves.find((c) => !CVE.test(c));
  if (bad) return `${bad} isn't a CVE identifier (CVE-YYYY-NNNN).`;
  return null;
}

/** Record a new rating: the previous one goes into the history (IEC-CSO-IIR asks for historical and current ratings). */
export function ratePain(x: Iec, rating: number | null, at: string): Iec {
  if (rating === x.pain) return x;
  return { ...x, pain: rating, painHistory: x.pain != null ? [...x.painHistory, { at, rating: x.pain }] : x.painHistory };
}

/** The rating in effect: the estimate, or N5 when none has been made (IEC-CSO-DPR). */
export const painInEffect = (x: Iec) => ({ rating: x.pain ?? 5, assumed: x.pain == null });

export type IecIncident = { id: number; title: string; description: string; detected_at: string; root_cause: string; closed_at: string | null; events: { at: string; kind: string; text: string }[] };

/**
 * One report. Only a FedRAMP Reportable Incident is reported; the Ongoing and Final reports carry the Ongoing fields too
 * (IEC-CSO-FIR asks for final updates to all previously reported information). A Final report needs the resolution time.
 */
export function buildIecReport(type: IecReport, i: IecIncident, x: Iec, cpoUri: string, trackingPrefix = "INC-") {
  if (x.reportable !== "yes") throw new Error("Only a FedRAMP Reportable Incident is reported; record the evaluation first (IEC-CSO-EFR).");
  const resolved = x.resolvedAt ?? (i.closed_at ? toIso(i.closed_at) : null);
  if (type === "Final" && !resolved) throw new Error("A Final Incident Report needs the time the incident was resolved and recovery completed.");
  const p = painInEffect(x);
  const t = (v: string) => v.trim();
  const later = type !== "Initial";
  const notes = [p.assumed ? "Not yet rated: treated as N5 by default (IEC-CSO-DPR)." : "", t(x.painNotes)].filter(Boolean).join(" ");
  // Stage changes and reports, but not the entry made when the incident was recorded ("Detected: …"): it's dated when it was
  // entered in RAMP, while detectedAt carries the actual detection time.
  const milestones = i.events.filter((e) => (e.kind === "Stage" && !e.text.startsWith("Detected:")) || e.kind === "Report")
    .map((e) => ({ occurredAt: toIso(e.at), milestoneDescription: e.text || e.kind }));
  return {
    certificationPackageOverviewUri: cpoUri,
    reportType: type,
    providerTrackingId: `${trackingPrefix}${i.id}`,
    ...(t(x.coordinator) ? { federalIncidentCoordinator: t(x.coordinator) } : {}),
    incidentDescription: [t(i.title), t(i.description)].filter(Boolean).join(": "),
    timeline: {
      ...(x.startedAt ? { startedAt: x.startedAt } : {}), detectedAt: toIso(i.detected_at),
      ...(t(x.detectionSource) ? { detectionSource: t(x.detectionSource) } : {}), ...(x.evaluatedAt ? { evaluationCompletedAt: x.evaluatedAt } : {}),
      ...(milestones.length ? { milestones } : {}),
    },
    potentialImpact: { ...(x.painHistory.length ? { historicalRating: x.painHistory.map((h) => h.rating) } : {}), currentRating: p.rating, ...(notes ? { evaluationNotes: notes } : {}) },
    ...(t(x.functionalImpact) ? { functionalImpact: t(x.functionalImpact) } : {}),
    ...(t(x.recoveryPlan) ? { recoveryPlan: t(x.recoveryPlan) } : {}),
    ...(x.agencies.length ? { affectedAgencies: x.agencies } : {}),
    ...(later && t(x.observedActivity) ? { observedActivity: t(x.observedActivity) } : {}),
    ...(later && x.iocs.length ? { indicatorsOfCompromise: x.iocs } : {}),
    ...(later && x.cves.length ? { relatedCveIds: x.cves } : {}),
    ...(later && t(i.root_cause) ? { rootCause: t(i.root_cause) } : {}),
    ...(later && t(x.responseActivities) ? { responseAndRecoveryActivities: t(x.responseActivities) } : {}),
    ...(type === "Final" && resolved ? { resolvedAt: resolved } : {}),
  };
}

/** SQLite "YYYY-MM-DD HH:MM:SS" (UTC) or an ISO time as an ISO date-time with Z. */
export function toIso(v: string) {
  if (/Z$|[+-]\d\d:\d\d$/.test(v)) return new Date(v).toISOString();
  return new Date(`${v.replace(" ", "T")}Z`).toISOString();
}
