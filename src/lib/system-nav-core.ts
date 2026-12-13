// A system's pages, grouped. Twenty-nine tabs in one row were hard to scan, so they sit in a few groups: the first row
// names the groups, and the second row lists the pages of the group the person is in. Pure, so the grouping is tested.

/** A page of a system: its path after /systems/{id} ("" is the overview) and its label. */
export type NavTab = readonly [path: string, label: string];
export type NavGroup = { id: string; label: string; tabs: readonly NavTab[] };

export const NAV_GROUPS: readonly NavGroup[] = [
  { id: "overview", label: "Overview", tabs: [["", "Overview"], ["/schedule", "Schedule"], ["/approvals", "Approvals"], ["/audit", "History"]] },
  { id: "controls", label: "Controls", tabs: [["/controls", "Controls"], ["/frameworks", "Frameworks"], ["/accreditation", "Accreditation"], ["/fedramp", "FedRAMP 2026"], ["/zero-trust", "Zero Trust"]] },
  { id: "evidence", label: "Evidence", tabs: [["/artifacts", "Artifacts"], ["/evidence", "Evidence requests"], ["/reviews", "Reviews"], ["/pentest", "Penetration tests"]] },
  { id: "risk", label: "Risk", tabs: [["/poam", "POA&M"], ["/risks", "Risks"], ["/threats", "Threats"], ["/privacy", "Privacy"], ["/supply-chain", "Supply chain"]] },
  { id: "operations", label: "Operations", tabs: [["/conmon", "ConMon"], ["/scans", "Scans"], ["/stigs", "STIGs"], ["/incidents", "Incidents"], ["/contingency", "Contingency"]] },
  { id: "assets", label: "Assets", tabs: [["/inventory", "Inventory"], ["/crypto", "Cryptography"], ["/interconnections", "Interconnections"], ["/ppsm", "PPSM"], ["/diagram", "Boundary diagram"], ["/audit-status", "A.U.D.I.T."]] },
  { id: "reports", label: "Reports", tabs: [["/reports", "Reports & export"], ["/emass", "eMASS"]] },
];

/** Every page, in group order. */
export const NAV_TABS: readonly NavTab[] = NAV_GROUPS.flatMap((g) => g.tabs);

/** The groups with the hidden pages left out, and groups left empty dropped. */
export function visibleGroups(hidden: readonly string[]): NavGroup[] {
  return NAV_GROUPS.map((g) => ({ ...g, tabs: g.tabs.filter(([t]) => !hidden.includes(t)) })).filter((g) => g.tabs.length > 0);
}

/** Whether `pathname` is the page `tab` of the system at `base` (or a page under it). */
export function onTab(pathname: string, base: string, tab: string): boolean {
  if (tab === "") return pathname === base || pathname === `${base}/`;
  const href = base + tab;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The group holding the page shown, or null on an RMF step's page. */
export function activeGroup(groups: readonly NavGroup[], pathname: string, base: string): NavGroup | null {
  return groups.find((g) => g.tabs.some(([t]) => onTab(pathname, base, t))) ?? null;
}

/**
 * Pages that don't apply to this system. PPSM (DoDI 8551.01) and eMASS are DoD's: they are hidden for a system whose
 * registration and supported agency say it is not a DoD system, unless it already holds PPSM entries or an eMASS system ID. A system not
 * registered yet keeps them, since nothing says they don't apply.
 */
export function notApplicable(s: { registered: boolean; dod: boolean; ppsmEntries: number; emassId: number | null }): string[] {
  if (!s.registered || s.dod) return [];
  return [...(s.ppsmEntries ? [] : ["/ppsm"]), ...(s.emassId ? [] : ["/emass"])];
}
