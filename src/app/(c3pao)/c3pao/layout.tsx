import Link from "next/link";
import { requireAssessor, sessionNotice } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { logoutAction, dismissLoginNotice } from "@/app/actions";
import { printMarkCss } from "@/lib/print-core";
import { IdleWatcher } from "@/components/IdleWatcher";
import { FormFeedback } from "@/components/FormFeedback";
import { LocalTimes } from "@/components/LocalTimes";
import { robGateOn, robStatus } from "@/lib/access";
import { RobGate } from "@/components/RobGate";
import { assessorAssessments } from "@/lib/c3pao";

import mark from "@/assets/ramp-mark-white.png";
export const dynamic = "force-dynamic";
export const metadata = { title: { template: "%s · Assessor · RAMP", default: "Assessor · RAMP" } };

/**
 * The pages an external C3PAO or DIBCAC assessor sees: their assigned assessments and nothing else of the organization's.
 * The same session rules apply (idle lock, banner, rules of behavior).
 */
export default async function AssessorLayout({ children }: { children: React.ReactNode }) {
  const u = await requireAssessor();
  const banner = getSetting("classification_banner");
  const notice = await sessionNotice();
  const rb = robGateOn() ? robStatus(u.id) : null;
  const mine = assessorAssessments(u.id);
  return (
    <>
      <a className="skip" href="#main">Skip to main content</a>
      {banner && <div className="banner" role="region" aria-label="Classification">{banner}</div>}
      {banner && <style>{printMarkCss(banner)}</style>}
      <div className="shell">
        <aside className="side">
          <a href="/c3pao" className="brand" title="RAMP: Risk Assessment Management Platform"><span className="brand-row"><img src={mark.src} alt="" width={28} height={Math.round(28 * mark.height / mark.width)} />RAMP</span><small>{getSetting("org_name")}</small></a>
          <nav>
            <div className="sec">Your assessments</div>
            {mine.map((a) => <Link key={a.id} href={`/c3pao/${a.id}`}>{a.name}</Link>)}
            {!mine.length && <span className="small" style={{ color: "#93a3b8", padding: "0 12px" }}>None assigned now.</span>}
          </nav>
          <div className="me">
            <div><b>{u.display_name}</b></div>
            <div className="mut" style={{ color: "#93a3b8" }}>{u.username} · {u.external_org}</div>
            <div className="actions">
              <a href="/c3pao/account" style={{ color: "#cfd8e4", fontSize: 12 }}>Password</a>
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
