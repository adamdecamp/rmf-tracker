import { requireUser, sessionNotice } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { networkMode } from "@/lib/network";
import { ensureReady, myQueue } from "@/lib/systems";
import { closuresWaitingOn } from "@/lib/sod";
import { changesWaitingOn } from "@/lib/changes";
import { logoutAction, dismissLoginNotice } from "@/app/actions";
import { NavLink } from "@/components/NavLink";
import { printMarkCss } from "@/lib/print-core";
import { IdleWatcher } from "@/components/IdleWatcher";
import { evidenceWaitingOn } from "@/lib/evidence";
import { mentionsFor } from "@/lib/comments";
import { accessWaitingOn, robGateOn, robStatus } from "@/lib/access";
import { libraryWaitingOn } from "@/lib/lib-evidence";
import { assessmentsToReview } from "@/lib/profile-assess";
import { RobGate } from "@/components/RobGate";
import { myWork } from "@/lib/assign";
import { enabledModules, pathOff } from "@/lib/modules";
import { activePrograms } from "@/lib/accred";
import { canViewPosture } from "@/lib/posture-report";

import mark from "@/assets/ramp-mark-white.png";
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  ensureReady();
  const ev = evidenceWaitingOn(u);
  const queue = myQueue(u.id, !!u.is_admin).length + closuresWaitingOn(u).length + changesWaitingOn(u).length + ev.toAnswer.length + ev.toReview.length + mentionsFor(u).length + (() => { const a = accessWaitingOn(u); return a.asSupervisor.length + a.asApprover.length; })() + (() => { const l = libraryWaitingOn(u); return l.mappings.length + l.evidence.length; })() + assessmentsToReview(u).length;
  const mine = myWork(u).attention;
  const mods = enabledModules(), navOn = (href: string) => !pathOff(href, mods, "nav");
  const mode = networkMode();
  const banner = getSetting("classification_banner");
  const notice = await sessionNotice();
  const rb = robGateOn() ? robStatus(u.id) : null;
  return (
    <>
      <a className="skip" href="#main">Skip to main content</a>
      {banner && <div className="banner">{banner}</div>}
      {banner && <style>{printMarkCss(banner)}</style>}
      <div className="shell">
        <aside className="side">
          <a href="/" className="brand" title="RAMP: Risk Assessment Management Platform"><span className="brand-row"><img src={mark.src} alt="" width={28} height={Math.round(28 * mark.height / mark.width)} />RAMP</span><small>{getSetting("org_name")}</small></a>
          <span className={`mode ${mode === "airgapped" ? "air" : "con"}`} title="Network mode">{mode === "airgapped" ? "Air-gapped" : "Connected"}</span>
          <form action="/search" method="get" role="search" className="side-search">
            <label htmlFor="q-side" className="sr-only">Search</label>
            <input id="q-side" name="q" type="search" placeholder="Search…" autoComplete="off" />
          </form>
          <nav>
            <div className="sec">Work</div>
            <NavLink href="/" exact>Dashboard</NavLink>
            <NavLink href="/my-work">My work {mine > 0 && <span className="count">{mine}</span>}</NavLink>
            <NavLink href="/systems">Systems</NavLink>
            <NavLink href="/portfolio">Portfolio report</NavLink>
            <NavLink href="/poam">POA&amp;M (all systems)</NavLink>
            <NavLink href="/reviews">Recurring reviews</NavLink>
            {navOn("/compliance") && <NavLink href="/compliance">Frameworks (all systems)</NavLink>}
            {navOn("/incidents") && <NavLink href="/incidents">Incidents</NavLink>}
            {navOn("/directives") && <NavLink href="/directives">Security directives</NavLink>}
            {navOn("/stigs") && <NavLink href="/stigs">STIG checklists</NavLink>}
            {navOn("/scans") && <NavLink href="/scans">Vulnerability scans</NavLink>}
            {navOn("/ppsm") && <NavLink href="/ppsm">Ports and protocols (PPSM)</NavLink>}
            {navOn("/packages") && <NavLink href="/packages">Software packages</NavLink>}
            {navOn("/supply-chain") && <NavLink href="/supply-chain">Supply chain</NavLink>}
            {navOn("/certificates") && <NavLink href="/certificates">PKI certificates</NavLink>}
            {navOn("/crypto") && <NavLink href="/crypto">Cryptography</NavLink>}
            {navOn("/pentest") && <NavLink href="/pentest">Penetration tests</NavLink>}
            {navOn("/contingency") && <NavLink href="/contingency">Contingency plans</NavLink>}
            {navOn("/privacy") && <NavLink href="/privacy">Privacy (PTA and PIA)</NavLink>}
            {navOn("/facilities") && <NavLink href="/facilities">Facilities</NavLink>}
            <NavLink href="/metrics">Security metrics</NavLink>
            {navOn("/integrations") && <NavLink href="/integrations">Integrations</NavLink>}
            <NavLink href="/conmon">Continuous monitoring</NavLink>
            {activePrograms().length > 0 && <NavLink href="/accreditation">Accreditation</NavLink>}
            {canViewPosture(u) && <NavLink href="/posture-reports">Reported posture</NavLink>}
            <NavLink href="/approvals">Approvals {queue > 0 && <span className="count">{queue}</span>}</NavLink>
            <div className="sec">Reference</div>
            <NavLink href="/organization">Organization (Prepare)</NavLink>
            <NavLink href="/catalog">800-53 catalog</NavLink>
            {navOn("/frameworks") && <NavLink href="/frameworks">800-171 and CMMC</NavLink>}
            {navOn("/frameworks/profiles") && <NavLink href="/frameworks/profiles">Framework profiles</NavLink>}
            {navOn("/control-library") && <NavLink href="/control-library">Control library</NavLink>}
            {navOn("/evidence-library") && <NavLink href="/evidence-library">Evidence library</NavLink>}
            {navOn("/zero-trust") && <NavLink href="/zero-trust">Zero Trust reference</NavLink>}
            {!!u.is_admin && (
              <>
                <div className="sec">Administration</div>
                <NavLink href="/admin/users">Users</NavLink>
                {navOn("/admin/personnel") && <NavLink href="/admin/personnel">Personnel security</NavLink>}
                <NavLink href="/admin/settings">Settings &amp; data</NavLink>
                <NavLink href="/admin/audit">Audit log</NavLink>
              </>
            )}
          </nav>
          <div className="me">
            <div><b>{u.display_name}</b></div>
            <div className="mut" style={{ color: "#93a3b8" }}>{u.username}{u.is_admin ? " · admin" : ""}</div>
            <div className="actions">
              <a href="/account" style={{ color: "#cfd8e4", fontSize: 12 }}>Account</a>
              <form action={logoutAction}><button type="submit">Sign out</button></form>
            </div>
          </div>
        </aside>
        <main id="main" tabIndex={-1}>
          {notice && (
            <div className={`flash noprint ${notice.warn ? "err" : "ok"}`} role="status" style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
              <span><b>{notice.first ? "Welcome." : "Welcome back."}</b> {notice.text}</span>
              <form action={dismissLoginNotice}><button className="sm">Dismiss</button></form>
            </div>
          )}
          {rb && !rb.current ? <RobGate text={rb.text} version={rb.version} changed={!!rb.ackVersion} /> : children}
        </main>
      </div>
      <IdleWatcher />
    </>
  );
}
