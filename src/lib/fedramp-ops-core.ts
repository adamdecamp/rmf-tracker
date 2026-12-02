// FedRAMP 2026 deadlines as reminders: vulnerability evaluations and reductions, significant change notices, and the Ongoing
// Certification Report. Used by the system overview's next actions and the reminder digests. Pure.

import type { Reminder } from "./reminder-core";

export type OpsInput = {
  system_id: number; system: string;
  vulns: { id: number; title: string; evaluated: boolean; evaluationDue: string | null; mitigationDue: string | null; overdue: boolean; mustAccept: boolean; why: string[] }[];
  notices: { changeId: number; changeTitle: string; label: string; rule: string; due: string | null; state: string }[];
  ocr: { due: string | null; overdue: boolean; none: boolean };
};

const SOON = { vuln: 3, notice: 7, ocr: 14 }; // calendar days ahead that count as due soon
const days = (from: string, to: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86400_000);

/** Reminders for one system with a FedRAMP certification profile. ISSM and ISSO get them, as for other system deadlines. */
export function fedrampReminders(x: OpsInput, today: string): Reminder[] {
  const out: Reminder[] = [];
  const r = (urgency: Reminder["urgency"], title: string, due: string | null, path: string): Reminder => ({ system_id: x.system_id, system: x.system, kind: "FedRAMP", urgency, title, due, path, roles: ["ISSM", "ISSO"] });
  for (const v of x.vulns) {
    const path = `/systems/${x.system_id}/fedramp/vulns/${v.id}`;
    if (v.mustAccept) out.push(r("Overdue", `VULN-${v.id} ${v.title}: not fully mitigated or remediated within 192 days of evaluation; categorize it as accepted (VER-TFR-MAV).`, null, path));
    else if (v.overdue) out.push(r("Overdue", `VULN-${v.id} ${v.title}: ${v.why.join(" ")}`, v.evaluated ? v.mitigationDue?.slice(0, 10) ?? null : v.evaluationDue?.slice(0, 10) ?? null, path));
    else {
      const due = v.evaluated ? v.mitigationDue : v.evaluationDue;
      if (due && days(today, due) <= SOON.vuln) out.push(r("Due soon", `VULN-${v.id} ${v.title}: ${v.evaluated ? "the next N-rating reduction" : "the evaluation"} is due ${due.slice(0, 10)}.`, due.slice(0, 10), path));
    }
  }
  for (const n of x.notices) {
    const path = `/systems/${x.system_id}/monitor?change=${n.changeId}#change`;
    if (n.state === "Overdue") out.push(r("Overdue", `Change #${n.changeId} ${n.changeTitle}: ${n.label} was due ${n.due} (${n.rule}).`, n.due, path));
    else if (n.state === "Retroactive") out.push(r("Due soon", `Change #${n.changeId} ${n.changeTitle}: emergency change; provide the ${n.rule} notice afterward (SCN-CSO-EMG).`, null, path));
    else if (n.state === "Due" && n.due && days(today, n.due) <= SOON.notice) out.push(r("Due soon", `Change #${n.changeId} ${n.changeTitle}: ${n.label} is due ${n.due} (${n.rule}).`, n.due, path));
  }
  const ocrPath = `/systems/${x.system_id}/reports/ocr`;
  if (x.ocr.none) out.push(r("Due soon", "No Ongoing Certification Report has been sent; one is due every 3 months (CCM-OCR-AVL).", null, ocrPath));
  else if (x.ocr.overdue) out.push(r("Overdue", `The Ongoing Certification Report was due ${x.ocr.due} (CCM-OCR-AVL).`, x.ocr.due, ocrPath));
  else if (x.ocr.due && days(today, x.ocr.due) <= SOON.ocr) out.push(r("Due soon", `The next Ongoing Certification Report is due ${x.ocr.due} (CCM-OCR-AVL).`, x.ocr.due, ocrPath));
  return out;
}
