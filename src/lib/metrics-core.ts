// Organization security metrics (FISMA-style): roll per-system facts up into counts and percentages, and compare with a
// saved snapshot. Pure.

export type SysFacts = {
  impact: string | null; authorized: boolean; atoDays: number | null; notAuthorized: boolean; hva: boolean; nss: boolean; cloud: boolean; fisma: boolean;
  assessedWithinYear: boolean; conmonStrategy: boolean; reviewsCurrent: boolean; scanned: boolean; scansCurrent: boolean;
  piaRequired: boolean; piaApproved: boolean; cpTestedWithinYear: boolean;
  cat1Open: number; kevOverdue: number; vulnOverdue: number; poamOpen: number; poamLate: number;
  incidents12mo: number; incidentsOpen: number; incidentReportsOverdue: number; icActive: number; icCurrent: number;
};

export type Metric = { key: string; label: string; value: number; of?: number; better?: "up" | "down" };
export type Group = { title: string; metrics: Metric[] };

const count = (xs: SysFacts[], f: (s: SysFacts) => boolean) => xs.filter(f).length;
const sum = (xs: SysFacts[], f: (s: SysFacts) => number) => xs.reduce((a, s) => a + f(s), 0);
export const pct = (m: Metric) => (m.of ? Math.round((m.value / m.of) * 1000) / 10 : null);

export function metrics(xs: SysFacts[]): Group[] {
  const n = xs.length, hva = xs.filter((s) => s.hva), high = xs.filter((s) => s.impact === "High"), pia = xs.filter((s) => s.piaRequired), scanned = xs.filter((s) => s.scanned);
  return [
    { title: "Inventory", metrics: [
      { key: "systems", label: "Systems", value: n },
      { key: "impact_high", label: "High impact", value: high.length, of: n },
      { key: "impact_moderate", label: "Moderate impact", value: count(xs, (s) => s.impact === "Moderate"), of: n },
      { key: "impact_low", label: "Low impact", value: count(xs, (s) => s.impact === "Low"), of: n },
      { key: "uncategorized", label: "Not yet categorized", value: count(xs, (s) => !s.impact), of: n, better: "down" },
      { key: "hva", label: "High value assets", value: hva.length, of: n },
      { key: "nss", label: "National security systems", value: count(xs, (s) => s.nss), of: n },
      { key: "cloud", label: "Cloud-hosted", value: count(xs, (s) => s.cloud), of: n },
      { key: "fisma", label: "FISMA reportable", value: count(xs, (s) => s.fisma), of: n },
    ] },
    { title: "Authorization", metrics: [
      { key: "authorized", label: "Current authorization (ATO, ATO with conditions or IATT)", value: count(xs, (s) => s.authorized), of: n, better: "up" },
      { key: "authorized_high", label: "High-impact systems authorized", value: count(high, (s) => s.authorized), of: high.length, better: "up" },
      { key: "authorized_hva", label: "High value assets authorized", value: count(hva, (s) => s.authorized), of: hva.length, better: "up" },
      { key: "expiring90", label: "Authorizations expiring within 90 days", value: count(xs, (s) => s.authorized && s.atoDays != null && s.atoDays <= 90), of: n, better: "down" },
      { key: "expired", label: "Authorizations expired", value: count(xs, (s) => !s.authorized && !s.notAuthorized && s.atoDays != null && s.atoDays < 0), of: n, better: "down" },
      { key: "not_authorized", label: "Never authorized", value: count(xs, (s) => s.notAuthorized), of: n, better: "down" },
    ] },
    { title: "Assessment and continuous monitoring", metrics: [
      { key: "assessed_year", label: "Assessed within the last 12 months", value: count(xs, (s) => s.assessedWithinYear), of: n, better: "up" },
      { key: "conmon_strategy", label: "ConMon strategy documented", value: count(xs, (s) => s.conmonStrategy), of: n, better: "up" },
      { key: "reviews_current", label: "Recurring reviews current", value: count(xs, (s) => s.reviewsCurrent), of: n, better: "up" },
      { key: "scans_current", label: "Every host scanned within 30 days", value: count(scanned, (s) => s.scansCurrent), of: scanned.length, better: "up" },
      { key: "not_scanned", label: "No vulnerability scans imported", value: n - scanned.length, of: n, better: "down" },
    ] },
    { title: "Privacy, contingency and interconnections", metrics: [
      { key: "pia_approved", label: "PIA approved where required", value: count(pia, (s) => s.piaApproved), of: pia.length, better: "up" },
      { key: "cp_tested", label: "Contingency plan tested within 12 months", value: count(xs, (s) => s.cpTestedWithinYear), of: n, better: "up" },
      { key: "ic_current", label: "Active interconnections with a current agreement", value: sum(xs, (s) => s.icCurrent), of: sum(xs, (s) => s.icActive), better: "up" },
    ] },
    { title: "Vulnerabilities and POA&M", metrics: [
      { key: "cat1_open", label: "Open CAT I vulnerability instances", value: sum(xs, (s) => s.cat1Open), better: "down" },
      { key: "kev_overdue", label: "Known exploited vulnerabilities past the CISA due date", value: sum(xs, (s) => s.kevOverdue), better: "down" },
      { key: "vuln_overdue_systems", label: "Systems with vulnerabilities past remediation date", value: count(xs, (s) => s.vulnOverdue > 0), of: n, better: "down" },
      { key: "poam_open", label: "Open POA&M items", value: sum(xs, (s) => s.poamOpen), better: "down" },
      { key: "poam_late", label: "Open POA&M items past scheduled completion", value: sum(xs, (s) => s.poamLate), of: sum(xs, (s) => s.poamOpen), better: "down" },
    ] },
    { title: "Incidents", metrics: [
      { key: "incidents_12mo", label: "Incidents recorded in the last 12 months", value: sum(xs, (s) => s.incidents12mo) },
      { key: "incidents_open", label: "Open incidents", value: sum(xs, (s) => s.incidentsOpen), better: "down" },
      { key: "incident_reports_overdue", label: "Incident reports overdue", value: sum(xs, (s) => s.incidentReportsOverdue), better: "down" },
    ] },
  ];
}

export type Snapshot = Record<string, { value: number; of?: number }>;
export const snapshotOf = (gs: Group[]): Snapshot => Object.fromEntries(gs.flatMap((g) => g.metrics.map((m) => [m.key, { value: m.value, ...(m.of !== undefined ? { of: m.of } : {}) }])));

/** Change from a snapshot: in percentage points when the metric is a share, otherwise in counts; and whether it improved. */
export function delta(m: Metric, prev: { value: number; of?: number } | undefined) {
  if (!prev) return null;
  const now = m.of !== undefined && m.of > 0 ? (m.value / m.of) * 100 : m.of !== undefined ? null : m.value;
  const was = prev.of !== undefined && prev.of > 0 ? (prev.value / prev.of) * 100 : prev.of !== undefined ? null : prev.value;
  if (now == null || was == null) return null;
  const d = Math.round((now - was) * 10) / 10;
  if (!d) return { d: 0, unit: m.of !== undefined ? "pts" : "", good: null };
  return { d, unit: m.of !== undefined ? "pts" : "", good: m.better ? (m.better === "up" ? d > 0 : d < 0) : null };
}

export function csv(gs: Group[], asOf: string, prev?: Snapshot) {
  const rows: (string | number)[][] = [["Group", "Metric", "Value", "Of", "Percent", "As of", ...(prev ? ["Change since snapshot"] : [])]];
  for (const g of gs) for (const m of g.metrics) {
    const p = pct(m), d = prev ? delta(m, prev[m.key]) : null;
    rows.push([g.title, m.label, m.value, m.of ?? "", p ?? "", asOf, ...(prev ? [d ? (d.d === 0 ? "no change" : `${d.d > 0 ? "up" : "down"} ${Math.abs(d.d)}${d.unit ? ` ${d.unit}` : ""}`) : ""] : [])]);
  }
  return rows;
}
