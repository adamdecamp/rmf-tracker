import { requireUser, sessionNotice } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { networkMode } from "@/lib/network";
import { ensureReady, myQueue } from "@/lib/systems";
import { closuresWaitingOn } from "@/lib/sod";
import { changesWaitingOn } from "@/lib/changes";
import { logoutAction, dismissLoginNotice } from "@/app/actions";
import { NavLink } from "@/components/NavLink";
import { HelpNav } from "@/components/HelpNav";
import { MenuToggle } from "@/components/MenuToggle";
import { printMarkCss } from "@/lib/print-core";
import { IdleWatcher } from "@/components/IdleWatcher";
import { FormFeedback } from "@/components/FormFeedback";
import { LocalTimes } from "@/components/LocalTimes";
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
  // A heading over its links, left out when none of them is shown (every module in the group turned off).
  const section = (title: string, links: React.ReactNode[]) => links.some(Boolean) && <><div className="sec">{title}</div>{links}</>;
  return (
    <>
      <a className="skip" href="#main">Skip to main content</a>
      {banner && <div className="banner" role="region" aria-label="Classification">{banner}</div>}
      {banner && <style>{printMarkCss(banner)}</style>}
      <div className="shell">
        <aside className="side" id="side">
          <a href="/" className="brand" title="RAMP: Risk Assessment Management Platform"><span className="brand-row"><img src={mark.src} alt="" width={28} height={Math.round(28 * mark.height / mark.width)} />RAMP</span><small>{getSetting("org_name")}</small></a>
          <MenuToggle />
          <span className={`mode ${mode === "airgapped" ? "air" : "con"}`} title="Network mode">{mode === "airgapped" ? "Air-gapped" : "Connected"}</span>
          <form action="/search" method="get" role="search" aria-label="Site search" className="side-search">
            <label htmlFor="q-side" className="sr-only">Search</label>
            <input id="q-side" name="q" type="search" placeholder="Search…" autoComplete="off" />
          </form>
          <nav id="side-nav" aria-label="Main">
            <div className="sec">Work</div>
            <NavLink href="/" exact>Dashboard</NavLink>
            <NavLink href="/my-work">My work {mine > 0 && <span className="count">{mine}</span>}</NavLink>
            <NavLink href="/approvals">Approvals {queue > 0 && <span className="count">{queue}</span>}</NavLink>
            <NavLink href="/systems">Systems</NavLink>
            <div className="sec">Oversight</div>
            <NavLink href="/portfolio">Portfolio report</NavLink>
            <NavLink href="/conmon">Continuous monitoring</NavLink>
            <NavLink href="/metrics">Security metrics</NavLink>
            <NavLink href="/poam">POA&amp;M (all systems)</NavLink>
            <NavLink href="/reviews">Recurring reviews</NavLink>
            {navOn("/compliance") && <NavLink href="/compliance">Frameworks (all systems)</NavLink>}
            {activePrograms().length > 0 && <NavLink href="/accreditation">Accreditation</NavLink>}
            {canViewPosture(u) && <NavLink href="/posture-reports">Reported posture</NavLink>}
            {navOn("/integrations") && <NavLink href="/integrations">Integrations</NavLink>}
            {section("Security operations", [
              navOn("/incidents") && <NavLink key="incidents" href="/incidents">Incidents</NavLink>,
              navOn("/pentest") && <NavLink key="pentest" href="/pentest">Penetration tests</NavLink>,
              navOn("/threats") && <NavLink key="threats" href="/threats">Threat modeling</NavLink>,
              navOn("/contingency") && <NavLink key="contingency" href="/contingency">Contingency plans</NavLink>,
              navOn("/scans") && <NavLink key="scans" href="/scans">Vulnerability scans</NavLink>,
              navOn("/stigs") && <NavLink key="stigs" href="/stigs">STIG checklists</NavLink>,
              navOn("/ppsm") && <NavLink key="ppsm" href="/ppsm">Ports and protocols (PPSM)</NavLink>,
              navOn("/directives") && <NavLink key="directives" href="/directives">Security directives</NavLink>,
            ])}
            {section("Assets", [
              navOn("/inventory") && <NavLink key="inventory" href="/inventory">Inventory</NavLink>,
              navOn("/packages") && <NavLink key="packages" href="/packages">Software packages</NavLink>,
              navOn("/supply-chain") && <NavLink key="supply" href="/supply-chain">Supply chain</NavLink>,
              navOn("/crypto") && <NavLink key="crypto" href="/crypto">Cryptography</NavLink>,
              navOn("/certificates") && <NavLink key="certificates" href="/certificates">PKI certificates</NavLink>,
            ])}
            {section("Physical and personnel", [
              navOn("/facilities") && <NavLink key="facilities" href="/facilities">Facilities</NavLink>,
              navOn("/privacy") && <NavLink key="privacy" href="/privacy">Privacy (PTA and PIA)</NavLink>,
            ])}
            <div className="sec">Reference</div>
            <NavLink href="/organization">Organization (Prepare)</NavLink>
            <NavLink href="/catalog">800-53 catalog</NavLink>
            {navOn("/frameworks") && <NavLink href="/frameworks">800-171 and CMMC</NavLink>}
            {navOn("/frameworks/profiles") && <NavLink href="/frameworks/profiles">Framework profiles</NavLink>}
            {navOn("/control-library") && <NavLink href="/control-library">Control library</NavLink>}
            {navOn("/evidence-library") && <NavLink href="/evidence-library">Evidence library</NavLink>}
            {navOn("/zero-trust") && <NavLink href="/zero-trust">Zero Trust reference</NavLink>}
            <HelpNav />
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
              <span><b>{notice.first ? "Welcome." : "Welcome back."}</b> <LocalTimes text={notice.text} /></span>
              <form action={dismissLoginNotice}><button className="sm">Dismiss</button></form>
            </div>
          )}
          {rb && !rb.current ? <RobGate text={rb.text} version={rb.version} changed={!!rb.ackVersion} /> : children}
        </main>
      </div>
      <IdleWatcher />
      <FormFeedback />
    </>
  );
}
