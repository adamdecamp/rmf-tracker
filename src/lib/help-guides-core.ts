// First-week guides: for each role, the handful of things a new person in it does first, in order, each with the page
// to do it on and the help topic behind it. "{sys}" in a link is the person's first system in that role. Pure.

export type GuideStep = { title: string; text: string; href: string; anchor: string };
export type Guide = { id: string; title: string; roles: string[]; admin?: boolean; intro: string; steps: GuideStep[] };

export const GUIDES: Guide[] = [
  {
    id: "isso", title: "Information System Security Officer (ISSO)", roles: ["ISSO"],
    intro: "You keep a system's security record current day to day: controls, evidence, findings and POA&M items.",
    steps: [
      { title: "See what is yours", text: "My work lists the controls, POA&M items, reviews and requests you own that need attention.", href: "/my-work", anchor: "owners-and-my-work" },
      { title: "Read the system's next actions", text: "The overview says what stands between the system and its next RMF step.", href: "/systems/{sys}", anchor: "a-systems-pages" },
      { title: "Write and review implementation statements", text: "Copy a statement from another system or the organization's standard text, then review it for this system.", href: "/systems/{sys}/implement", anchor: "reusing-implementation-statements-s-4-i-1" },
      { title: "Import scans and checklists", text: "Load ACAS/Nessus scans and STIG checklists so findings and POA&M items come from the tools.", href: "/systems/{sys}/scans", anchor: "integrations" },
      { title: "Keep the POA&M moving", text: "Set milestones and owners, and close items with evidence.", href: "/systems/{sys}/poam", anchor: "poam-across-systems" },
      { title: "Put due dates in your calendar", text: "Download or subscribe to the calendar of due dates for Outlook.", href: "/my-work", anchor: "calendar-of-due-dates" },
    ],
  },
  {
    id: "issm", title: "Information System Security Manager (ISSM)", roles: ["ISSM"],
    intro: "You oversee the security of one or more systems and route their packages to the AO.",
    steps: [
      { title: "Look across your systems", text: "The portfolio report rolls up every system you can see, with what needs attention first.", href: "/portfolio", anchor: "portfolio-report" },
      { title: "Check the RMF schedule", text: "Each system's ATO timeline shows which steps are late against the termination date.", href: "/systems/{sys}/schedule", anchor: "rmf-schedule-ato-timeline" },
      { title: "Review changes since authorization", text: "See what has changed since the AO's decision, and which changes need an impact analysis.", href: "/systems/{sys}/authorize/changes", anchor: "changes-since-authorization-ca-7-cm-3-cm-4" },
      { title: "Run change control", text: "Analyze and decide change requests (CM-3, CM-4).", href: "/systems/{sys}/monitor", anchor: "change-control-cm-3-cm-4" },
      { title: "Check package readiness", text: "Before routing the package, see what is required and what is missing.", href: "/systems/{sys}/authorize", anchor: "authorization-package-readiness" },
      { title: "Send the monthly ConMon report", text: "Continuous monitoring reports go to the AO for acknowledgment.", href: "/systems/{sys}/conmon", anchor: "continuous-monitoring-reports-ca-7-pm-31" },
    ],
  },
  {
    id: "so", title: "System Owner", roles: ["SO"],
    intro: "You own the system and its risk: you appoint its people, approve changes and answer for its authorization.",
    steps: [
      { title: "Check the system's roles", text: "Make sure the ISSM, ISSO and AO are assigned, with written appointments where your organization needs them.", href: "/systems/{sys}/prepare", anchor: "written-role-appointments-p-1" },
      { title: "Finish the registration profile", text: "Classification, networks, cloud and connection approvals drive many checks.", href: "/systems/{sys}/prepare", anchor: "registration-profile-p-18" },
      { title: "Review the POA&M", text: "Look at open items, their resources and their due dates.", href: "/systems/{sys}/poam", anchor: "poam-across-systems" },
      { title: "Watch the authorization", text: "The Authorize step shows the termination date, conditions and changes since the decision.", href: "/systems/{sys}/authorize", anchor: "authorization-decision-document" },
    ],
  },
  {
    id: "sca", title: "Security Control Assessor (SCA)", roles: ["SCA"],
    intro: "You assess controls and write the findings the AO relies on.",
    steps: [
      { title: "Open the assessment", text: "The Assess step holds the plan, results per control or objective, and progress.", href: "/systems/{sys}/assess", anchor: "assessment-progress-ca-2" },
      { title: "Ask for evidence", text: "Send evidence requests to the system's people and review what comes back.", href: "/systems/{sys}/evidence", anchor: "evidence-requests-ca-2" },
      { title: "Work offline if you need to", text: "The offline workbook lets you record results without a connection and import them later.", href: "/systems/{sys}/assess", anchor: "offline-assessment-workbook" },
      { title: "Turn findings into POA&M items", text: "Findings flow to the POA&M with their severity.", href: "/systems/{sys}/assess", anchor: "assessment-findings-on-the-poam-ca-5-ca-7" },
    ],
  },
  {
    id: "ao", title: "Authorizing Official (AO or AODR)", roles: ["AO", "AODR"],
    intro: "You decide whether a system's risk is acceptable, and keep watch on it after.",
    steps: [
      { title: "See what waits for you", text: "Approvals lists packages, risk acceptances and reports waiting on your decision.", href: "/approvals", anchor: "access-requests-and-rules-of-behavior-ac-2-pl-4" },
      { title: "Read the package", text: "The Authorize step links the SSP, SAR and POA&M, and shows readiness.", href: "/systems/{sys}/authorize", anchor: "authorization-package-readiness" },
      { title: "Record the decision", text: "Decide, set the termination date and conditions; RAMP keeps a copy of what you authorized.", href: "/systems/{sys}/authorize", anchor: "authorization-decision-document" },
      { title: "Watch for changes", text: "Changes since authorization marks the kinds that commonly need an impact analysis.", href: "/systems/{sys}/authorize/changes", anchor: "changes-since-authorization-ca-7-cm-3-cm-4" },
      { title: "Acknowledge ConMon reports", text: "Monthly reports summarize the system's posture for you.", href: "/systems/{sys}/conmon", anchor: "continuous-monitoring-reports-ca-7-pm-31" },
    ],
  },
  {
    id: "admin", title: "Administrator", roles: [], admin: true,
    intro: "You run the RAMP instance: settings, accounts, modules and backups.",
    steps: [
      { title: "Review settings", text: "Banner, network mode, mail relay, sign-in and session settings.", href: "/admin/settings", anchor: "deploying-air-gapped-or-connected" },
      { title: "Add people", text: "Create accounts one by one or import a roster.", href: "/admin/users", anchor: "bulk-account-provisioning-roster-import" },
      { title: "Turn on the modules you need", text: "Hide what your organization doesn't use.", href: "/admin/settings", anchor: "modules" },
      { title: "Set up backups", text: "Schedule backups and practice a restore.", href: "/admin/settings", anchor: "backup-and-restore" },
      { title: "Register the first system", text: "The five-step registration starts a system's record.", href: "/systems/new", anchor: "running-it" },
    ],
  },
  {
    id: "viewer", title: "Read-only reviewer", roles: ["VIEW"],
    intro: "You can see systems' records without changing them.",
    steps: [
      { title: "Find a system", text: "Search finds systems, controls, POA&M items and more.", href: "/search", anchor: "search" },
      { title: "Read the reports", text: "Every printable report can also be downloaded as Word.", href: "/systems/{sys}/reports", anchor: "word-copies-of-the-reports" },
    ],
  },
];

/** The guides for a person: those for roles they hold first (and the administrator guide for an administrator), then the rest. */
export function guidesFor(roles: string[], admin: boolean): { mine: Guide[]; other: Guide[] } {
  const mineIds = new Set(GUIDES.filter((g) => (g.admin ? admin : g.roles.some((r) => roles.includes(r)))).map((g) => g.id));
  return { mine: GUIDES.filter((g) => mineIds.has(g.id)), other: GUIDES.filter((g) => !mineIds.has(g.id)) };
}

/** A step's link for a person: "{sys}" is their system in that role, or the systems list when they have none. */
export function stepHref(href: string, sysId: number | null): string {
  if (!href.includes("{sys}")) return href;
  return sysId ? href.replace("{sys}", String(sysId)) : "/systems";
}
