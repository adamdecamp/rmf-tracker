import "server-only";
import { getSystem, systemControls } from "./systems";
import { agencyMarksFor } from "./agency-frequency";
import { addDays, dueBy, forecast } from "./assess-schedule-core";

const today = () => new Date().toISOString().slice(0, 10);

/** Scopes an assessment plan can start from; the agency ones only on a CMS ARS or DHS 4300A baseline with its module on. */
export function scopeChoices(systemId: number): { v: string; l: string }[] {
  const s = getSystem(systemId);
  const am = s ? agencyMarksFor(s, systemControls(s.id).map((r) => r.control_id)) : null;
  return [
    { v: "all", l: "All selected controls" },
    { v: "unassessed", l: "Controls not yet assessed" },
    { v: "due", l: "Controls due within 30 days (ConMon)" },
    { v: "due_end", l: "Controls due by the end date" },
    ...(am?.kind === "dhs" ? [{ v: "agency_core", l: "DHS core controls (assessed every year)" }] : []),
    ...(am?.kind === "cms" ? [{ v: "agency_frequent", l: `Controls ${am.source} assesses more often than yearly` }] : []),
    { v: "ots", l: "Other-than-satisfied controls (reassessment, A-5)" },
    { v: "list", l: "Specific controls (list below)" },
  ];
}

/** The selected controls an assessment plan covers, for a scope from scopeChoices. "list" is handled by the caller. */
export function assessmentScope(systemId: number, mode: string, opts: { end?: string | null; day?: string } = {}): string[] {
  const day = opts.day ?? today();
  const rows = systemControls(systemId).filter((r) => r.included);
  const ids = (xs: { control_id: string }[]) => xs.map((r) => r.control_id);
  switch (mode) {
    case "all": return ids(rows);
    case "unassessed": return ids(rows.filter((r) => r.assess_status === "Not Assessed"));
    case "ots": return ids(rows.filter((r) => r.assess_status === "Other Than Satisfied"));
    case "due": return ids(dueBy(rows, addDays(day, 30)));
    case "due_end":
      if (!opts.end) throw new Error("Set the end date to plan the controls due by it.");
      return ids(dueBy(rows, opts.end));
    case "agency_core": case "agency_frequent": {
      const s = getSystem(systemId)!;
      const am = agencyMarksFor(s, ids(rows));
      if (!am || (mode === "agency_core") !== (am.kind === "dhs")) throw new Error("The system's baseline doesn't set that scope.");
      return ids(rows.filter((r) => mode === "agency_core" ? am.marks[r.control_id]?.core : (am.marks[r.control_id]?.days ?? 365) < 365));
    }
  }
  throw new Error("Choose a scope.");
}

/** Selected controls by when they come due over the next 12 months. */
export const assessForecast = (systemId: number, day = today()) => forecast(systemControls(systemId), day);

