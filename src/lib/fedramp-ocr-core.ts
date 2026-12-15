// FedRAMP Ongoing Certification Report (CCM-OCR-AVL): every 3 months, high-level summaries of changes, planned changes,
// accepted vulnerabilities, transformative changes, recommendations, active agencies and FedRAMP Reportable Incidents, as
// JSON shaped by FedRAMP's draft schema fedramp-ongoing-certification-report-schema-2026-06-24.json ($schemaVersion 0.2.1).
// Pure. What RAMP records elsewhere is drawn in (transformative and adaptive changes, planned changes, incidents, accepted
// POA&M items); the rest is entered for each report.
import { isDate } from "./accred-core.ts";

export type OcrEntries = { dataChanges: string[]; recommendations: string[]; agencies: string[]; acceptedSummary: string; feedbackSummary: string };
export type OcrChange = { id: number; title: string; type: string; plannedStart: string | null; implementedAt: string | null; status: string };
export type OcrIncident = { id: number; title: string; occurredAt: string; resolvedAt: string | null; lessons: string };
export type OcrInput = { cpoUri: string; from: string; to: string; entries: OcrEntries; changes: OcrChange[]; incidents: OcrIncident[]; accepted: { severity: string }[] };

/** Add calendar months to an ISO date, keeping the day where it exists (Jan 31 + 1 month is Feb 28 or 29). */
export function plusMonths(date: string, months: number) {
  const [y = NaN, m = NaN, d = NaN] = date.slice(0, 10).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
}
const plusDays = (date: string, n: number) => new Date(Date.parse(`${date.slice(0, 10)}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

/** The next report's period: from the day after the last one ended (or 3 months back), for 3 months. */
export function nextOcrPeriod(lastTo: string | null, today: string) {
  const from = lastTo ? plusDays(lastTo, 1) : plusDays(plusMonths(today, -3), 1);
  return { from, to: plusDays(plusMonths(from, 3), -1) };
}

/** When the next report is due: 3 months after the last period ended (CCM-OCR-AVL); CCM-OCR-NRD asks for it to be published. */
export const nextOcrDue = (lastTo: string | null) => (lastTo ? plusMonths(lastTo, 3) : null);

export function ocrProblem(from: string, to: string) {
  if (!isDate(from) || !isDate(to)) return "Enter the period's dates.";
  if (to < from) return "The period ends before it starts.";
  return null;
}

const within = (d: string | null, from: string, to: string) => !!d && d.slice(0, 10) >= from && d.slice(0, 10) <= to;
const iso = (v: string) => (/Z$|[+-]\d\d:\d\d$/.test(v) ? new Date(v).toISOString() : new Date(`${v.replace(" ", "T")}Z`).toISOString());

/** A summary of accepted vulnerabilities by severity, without detail that could expose the offering (CCM-OCR-LSI). */
export function acceptedSummary(items: { severity: string }[]) {
  if (!items.length) return "No accepted vulnerabilities.";
  const by = items.reduce<Record<string, number>>((o, x) => ((o[x.severity] = (o[x.severity] ?? 0) + 1), o), {});
  const order = ["Very High", "High", "Moderate", "Low", "Very Low"];
  return `${items.length} accepted vulnerabilit${items.length === 1 ? "y" : "ies"} (${order.filter((s) => by[s]).map((s) => `${by[s]} ${s}`).join(", ")}). Full records are reported per VER-RPT-AVI.`;
}

export function buildOcr(x: OcrInput) {
  const t = (v: string) => v.trim();
  const horizon = plusMonths(x.to, 3);
  const notified = x.changes.filter((c) => c.type === "Adaptive" || c.type === "Transformative");
  return {
    certificationPackageOverviewUri: x.cpoUri,
    reportPeriod: { from: x.from, to: x.to },
    certificationDataChanges: [
      ...notified.filter((c) => within(c.implementedAt, x.from, x.to)).map((c) => `${c.type} change #${c.id}: ${c.title} (finished ${c.implementedAt!.slice(0, 10)})`),
      ...x.entries.dataChanges.map(t).filter(Boolean),
    ],
    plannedCertificationDataChanges: {
      planningHorizonThrough: horizon,
      changes: notified.filter((c) => !c.implementedAt && c.status !== "Rejected" && c.plannedStart && c.plannedStart > x.to && c.plannedStart <= horizon)
        .map((c) => `${c.type} change #${c.id}: ${c.title} (planned to start ${c.plannedStart})`),
    },
    acceptedVulnerabilities: t(x.entries.acceptedSummary) || acceptedSummary(x.accepted),
    transformativeChanges: x.changes.filter((c) => c.type === "Transformative" && (within(c.implementedAt, x.from, x.to) || within(c.plannedStart, x.from, x.to)))
      .map((c) => `#${c.id}: ${c.title} (${c.implementedAt ? `finished ${c.implementedAt.slice(0, 10)}` : `planned to start ${c.plannedStart}`})`),
    updatedRecommendations: x.entries.recommendations.map(t).filter(Boolean),
    activeAgencies: x.entries.agencies.map(t).filter(Boolean),
    reportableIncidents: {
      incidents: x.incidents.filter((i) => within(i.occurredAt, x.from, x.to) || within(i.resolvedAt, x.from, x.to) || (i.occurredAt.slice(0, 10) < x.from && (!i.resolvedAt || i.resolvedAt.slice(0, 10) >= x.from)))
        .map((i) => ({ summary: `INC-${i.id}: ${i.title}`, occurredAt: iso(i.occurredAt), ...(i.resolvedAt ? { resolvedAt: iso(i.resolvedAt) } : {}),
          ...(t(i.lessons) ? { incidentLessonsLearned: i.lessons.split(/\n+/).map(t).filter(Boolean) } : {}) })),
    },
  };
}
