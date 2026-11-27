// SP 800-53 revision handling. Rev 5 control IDs are stored as-is ("ac-2.7");
// Rev 4 IDs carry an "r4_" prefix ("r4_ac-2.7") so both catalogs share one table.

export type Rev = "rev4" | "rev5";
export const REVS: { id: Rev; name: string; note: string }[] = [
  { id: "rev5", name: "SP 800-53 Rev. 5", note: "Current revision (Sep 2020, release 5.2.0). Baselines from SP 800-53B; supports privacy, CNSSI 1253, Zero Trust and classified overlays." },
  { id: "rev4", name: "SP 800-53 Rev. 4", note: "Legacy revision (Apr 2013, updated Jan 2015). NIST Low/Moderate/High baselines. Use for systems still authorized against Rev 4." },
];
export const revName = (r: string | null | undefined) => REVS.find((x) => x.id === r)?.name ?? "SP 800-53 Rev. 5";

const PREFIX = "r4_";
export const bareId = (id: string) => (id.startsWith(PREFIX) ? id.slice(PREFIX.length) : id);
export const revOf = (id: string): Rev => (id.startsWith(PREFIX) ? "rev4" : "rev5");
export const withRev = (rev: Rev | string, id: string) => (rev === "rev4" ? PREFIX + bareId(id) : bareId(id));

/** Normalize user input like "AC-2 (7)", "ac-02(07)", "AC-2.7" to the stored ID for a revision. */
export function parseControlId(raw: string, rev: Rev | string) {
  const id = raw.trim().toLowerCase().replace(/[–—]/g, "-").replace(/\s+/g, "").replace(/\((\d+)\)/g, ".$1").replace(/-0+(\d)/, "-$1").replace(/\.0+(\d)/, ".$1");
  return withRev(rev, id);
}
