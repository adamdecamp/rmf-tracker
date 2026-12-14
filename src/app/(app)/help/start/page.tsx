import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { linkIndex } from "@/lib/help";
import { resolveLink } from "@/lib/help-core";
import { guidesFor, stepHref, type Guide } from "@/lib/help-guides-core";
import { GuideSteps } from "@/components/GuideSteps";

export const metadata = { title: "First-week guide" };

export default async function FirstWeek() {
  const u = await requireUser();
  // The person's live systems by role, first registered first, to point each step at one of theirs.
  const held = await q.all<{ role: string; system_id: number }>(
    "SELECT e.role, MIN(e.system_id) AS system_id FROM effective_roles e JOIN systems s ON s.id = e.system_id WHERE e.user_id = ? AND s.disposed_at IS NULL GROUP BY e.role", u.id);
  const sysFor = (g: Guide) => held.find((h) => g.roles.includes(h.role))?.system_id ?? anySystem(held);
  const { mine, other } = guidesFor(held.map((h) => h.role), !!u.is_admin);
  const index = linkIndex();
  const help = (anchor: string) => { const r = resolveLink(`#${anchor}`, "readme", index); return r.kind === "help" && r.href !== "/help/readme" ? r.href : null; };
  const card = (g: Guide) => (
    <section key={g.id} className="card" aria-labelledby={`g-${g.id}`}>
      <h2 id={`g-${g.id}`}>{g.title}</h2>
      <p className="small">{g.intro}</p>
      <GuideSteps id={g.id} steps={g.steps.map((s) => ({ title: s.title, text: s.text, href: s.href.startsWith("/admin/") && !u.is_admin ? null : stepHref(s.href, sysFor(g)), help: help(s.anchor) }))} />
    </section>
  );
  return (
    <>
      <div className="head"><div><h1>First-week guide</h1><div className="sub"><Link href="/help">Help</Link> · What to do first in each role. Ticks are kept in this browser only.</div></div></div>
      {mine.length ? mine.map(card) : <p className="small mut">You don&apos;t hold a role on any system yet. Ask your ISSM or system owner, or use Request access. The guides for every role are below.</p>}
      {other.length > 0 && (
        <details className="card">
          <summary>Guides for other roles</summary>
          {other.map(card)}
        </details>
      )}
    </>
  );
}

/** Any system the person holds a role on, when they hold none in the guide's own roles. */
function anySystem(held: { system_id: number }[]) { return held[0]?.system_id ?? null; }
