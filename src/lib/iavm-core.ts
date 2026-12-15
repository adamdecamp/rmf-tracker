// DISA Information Assurance Vulnerability Management (IAVM) notices: IAVA, IAVB and IAVT numbers with compliance dates.
// A finding tied to a notice is due on the notice's compliance date or the CAT remediation deadline, whichever is earlier,
// so loading notices never loosens local policy. Pure.
import { cellDate } from "./xlsx-read-core.ts";
import { dueDate, type Cat } from "./scan-core.ts";
import { kevMatches, type KevEntry } from "./kev-core.ts";

export type Notice = { iav: string; title: string; released: string | null; compliance: string | null };

/** "IAVA #2026-A-0042", "2026-a-42" → "2026-A-0042". */
export function normIav(v: string): string | null {
  const m = v.toUpperCase().match(/(\d{4})\s*-\s*([ABT])\s*-\s*(\d{1,4})/);
  return m ? `${m[1]}-${m[2]}-${(m[3] ?? "").padStart(4, "0")}` : null;
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Notices from an exported notice list (header row first). Needs an IAV number column and a compliance date column. */
export function noticesFromRows(rows: string[][]): { notices: Notice[]; errors: string[] } {
  const head = (rows[0] ?? []).map(norm);
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const ci = col(/^(iav(m|a)?( notice)?( number| id| no)?|iavm|notice( number| id)?|iav number)$/), di = col(/compliance( date)?|due date|^suspense/), ti = col(/^(title|name|subject|description)$/), ri = col(/release( date)?|^released|publish/);
  if (ci < 0 || di < 0) return { notices: [], errors: ['The list needs an IAV number column (for example "IAV Number") and a "Compliance Date" column.'] };
  const notices = new Map<string, Notice>(), errors: string[] = [];
  rows.slice(1).forEach((r, i) => {
    const iav = normIav(r[ci] ?? "");
    if (!iav) { if ((r[ci] ?? "").trim()) errors.push(`Row ${i + 2}: "${r[ci]}" is not an IAV number.`); return; }
    const compliance = cellDate(r[di] ?? "");
    if (!compliance && (r[di] ?? "").trim()) errors.push(`Row ${i + 2}: "${r[di]}" is not a date.`);
    notices.set(iav, { iav, title: ti >= 0 ? (r[ti] ?? "").trim().slice(0, 500) : "", released: ri >= 0 ? cellDate(r[ri] ?? "") : null, compliance });
  });
  return { notices: [...notices.values()], errors };
}

export type Due = { due: string; basis: string; iav: string | null; kev?: string | null };

/**
 * Remediation deadline for a finding: the CAT window from first detection, or an earlier IAVM compliance date, or an
 * earlier CISA KEV due date (BOD 22-01) for any of its CVEs. The earliest wins, so neither list loosens local policy.
 */
export function effectiveDue(firstSeen: string, cat: Cat, iavms: string[], notices: Map<string, Notice>, cves: string[] = [], kev?: Map<string, KevEntry>, days?: Record<Cat, number>): Due {
  const catDue = dueDate(firstSeen, cat, days);
  let best: Due = { due: catDue, basis: "CAT window", iav: null };
  for (const raw of iavms) {
    const iav = normIav(raw);
    const n = iav ? notices.get(iav) : undefined;
    if (n?.compliance && n.compliance < best.due) best = { due: n.compliance, basis: `IAV${iav!.split("-")[1]} ${iav}`, iav };
  }
  const k = kev ? kevMatches(cves, kev)[0] : undefined;
  if (k && k.due < best.due) best = { due: k.due, basis: `CISA KEV ${k.cve}`, iav: null, kev: k.cve };
  return best;
}
