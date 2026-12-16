import { requireUser, sessionNotice } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { networkMode } from "@/lib/network";
import { ensureReady } from "@/lib/systems";
import { inboxCount } from "@/lib/inbox";
import { logoutAction, dismissLoginNotice } from "@/app/actions";
import { NavLink } from "@/components/NavLink";
import { HelpNav } from "@/components/HelpNav";
import { NavGroup } from "@/components/NavGroup";
import { MenuToggle } from "@/components/MenuToggle";
import { printMarkCss } from "@/lib/print-core";
import { IdleWatcher } from "@/components/IdleWatcher";
import { FormFeedback } from "@/components/FormFeedback";
import { LocalTimes } from "@/components/LocalTimes";
import { robGateOn, robStatus } from "@/lib/access";
import { RobGate } from "@/components/RobGate";
import { enabledModules, pathOff } from "@/lib/modules";
import { activePrograms } from "@/lib/accred";
import { canViewPosture } from "@/lib/posture-report";

import mark from "@/assets/ramp-mark-white.png";
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  ensureReady();
  const inbox = inboxCount(u).total;
  const mods = enabledModules(), navOn = (href: string) => !pathOff(href, mods, "nav");
  const mode = networkMode();
  const banner = getSetting("classification_banner");
  const notice = await sessionNotice();
  const rb = robGateOn() ? robStatus(u.id) : null;
  // A folding group over its links, left out when none of them is shown (every module in the group turned off).
  type L = [string, string] | false;
  const group = (id: string, title: string, links: L[], open = false) => {
    const on = links.filter((l): l is [string, string] => !!l);
    return on.length > 0 && <NavGroup id={id} title={title} open={open} paths={on.map(([h]) => h)}>{on.map(([h, t]) => <NavLink key={h} href={h}>{t}</NavLink>)}</NavGroup>;
  };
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
            <NavLink href="/inbox">Inbox {inbox > 0 && <span className="count">{inbox}</span>}</NavLink>
            <NavLink href="/systems">Systems</NavLink>
            {group("oversight", "Oversight", [
              ["/portfolio", "Portfolio report"], ["/reports", "Reports"], ["/conmon", "Continuous monitoring"], ["/metrics", "Security metrics"], ["/poam", "POA&M (all systems)"], ["/reviews", "Recurring reviews"],
              navOn("/compliance") && ["/compliance", "Frameworks (all systems)"],
              activePrograms().length > 0 && ["/accreditation", "Accreditation"],
              canViewPosture(u) && ["/posture-reports", "Reported posture"],
              navOn("/integrations") && ["/integrations", "Integrations"],
            ], true)}
            {group("secops", "Security operations", [
              navOn("/incidents") && ["/incidents", "Incidents"], navOn("/pentest") && ["/pentest", "Penetration tests"], navOn("/threats") && ["/threats", "Threat modeling"],
              navOn("/contingency") && ["/contingency", "Contingency plans"], navOn("/scans") && ["/scans", "Vulnerability scans"], navOn("/stigs") && ["/stigs", "STIG checklists"],
              navOn("/ppsm") && ["/ppsm", "Ports and protocols (PPSM)"], navOn("/directives") && ["/directives", "Security directives"],
            ])}
            {group("assets", "Assets", [
              navOn("/inventory") && ["/inventory", "Inventory"], navOn("/packages") && ["/packages", "Software packages"], navOn("/supply-chain") && ["/supply-chain", "Supply chain"],
              navOn("/crypto") && ["/crypto", "Cryptography"], navOn("/certificates") && ["/certificates", "PKI certificates"],
            ])}
            {group("people", "Physical and personnel", [navOn("/facilities") && ["/facilities", "Facilities"], navOn("/privacy") && ["/privacy", "Privacy (PTA and PIA)"]])}
            {group("reference", "Reference", [
              ["/organization", "Organization (Prepare)"], ["/catalog", "800-53 catalog"],
              navOn("/frameworks") && ["/frameworks", "800-171 and CMMC"], navOn("/frameworks/profiles") && ["/frameworks/profiles", "Framework profiles"],
              navOn("/control-library") && ["/control-library", "Control library"], navOn("/evidence-library") && ["/evidence-library", "Evidence library"],
              navOn("/zero-trust") && ["/zero-trust", "Zero Trust reference"],
            ])}
            {!!u.is_admin && group("admin", "Administration", [
              ["/admin/users", "Users"], navOn("/admin/personnel") && ["/admin/personnel", "Personnel security"], navOn("/admin/training") && ["/admin/training", "Training"], ["/admin/settings", "Settings & data"], ["/admin/audit", "Audit log"], ["/admin/audit/review", "Audit review"], ["/admin/ramp-package", "Authorizing RAMP"], ["/admin/collaboration", "Collaboration tools"],
            ])}
            <div className="help-nav"><HelpNav /></div>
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
