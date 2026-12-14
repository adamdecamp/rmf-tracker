import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { allTopics, docTopics, helpPageFor } from "@/lib/help";
import { DOCS, search } from "@/lib/help-core";

export const metadata = { title: "Help" };

export default async function Help({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  // "Help for this page" links here with the page's path.
  if (sp.for) {
    const to = helpPageFor(String(sp.for).slice(0, 300));
    if (to) redirect(to);
  }
  const q = (sp.q ?? "").slice(0, 200).trim();
  const hits = q ? search(allTopics(), q) : [];
  const readme = docTopics("readme");
  const others = DOCS.filter((d) => d.key !== "readme").map((d) => ({ d, n: docTopics(d.key).length })).filter((x) => x.n);
  return (
    <>
      <div className="head"><div><h1>Help</h1><div className="sub">The RAMP manual, on this server, with no outside connection needed</div></div></div>
      {sp.for && <p className="small mut" role="status">That page has no help topic of its own. Search below, or browse the manual.</p>}
      <form method="get" className="card actions" role="search" aria-label="Search the manual">
        <label className="sr-only" htmlFor="help-q">Search help</label>
        <input id="help-q" name="q" defaultValue={q} placeholder="For example: POA&M milestones, calendar, eMASS, baseline" style={{ flex: 1 }} />
        <button className="pri">Search help</button>
      </form>
      {q && (
        <section className="card" aria-labelledby="help-hits">
          <h2 id="help-hits">{hits.length ? `${hits.length} topic${hits.length === 1 ? "" : "s"} for “${q}”` : `No topics for “${q}”`}</h2>
          {!hits.length && <p className="small mut">Every word has to appear in the topic; try fewer words.</p>}
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{hits.map((h) => (
            <li key={`${h.doc}/${h.id}`} style={{ padding: "6px 0", borderBottom: "1px solid var(--line2)" }}>
              <Link href={`/help/${h.doc}/${h.id}`}><b>{h.title}</b></Link>{h.doc !== "readme" && <span className="small mut"> · {DOCS.find((d) => d.key === h.doc)?.title}</span>}
              <div className="small mut">{h.snippet}</div>
            </li>
          ))}</ul>
        </section>
      )}
      <div className="grid g2">
        <section className="card" aria-labelledby="help-start">
          <h2 id="help-start">New to RAMP?</h2>
          <p className="small">The first-week guide lists what to do first in your role, with the page for each step.</p>
          <Link className="btn pri" href="/help/start">First-week guide</Link>
        </section>
        <section className="card" aria-labelledby="help-docs">
          <h2 id="help-docs">More documents</h2>
          <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>{others.map(({ d, n }) => <li key={d.key}><Link href={`/help/${d.key}`}>{d.title}</Link> <span className="mut">({n} topics)</span></li>)}</ul>
        </section>
      </div>
      <section className="card" aria-labelledby="help-manual">
        <h2 id="help-manual">The manual</h2>
        {!readme.length && <p className="small mut">The manual (README.md) isn&apos;t in this installation&apos;s folder.</p>}
        <ul className="small" style={{ columns: "18em", paddingLeft: 18, margin: 0 }}>{readme.map((t) => <li key={t.id}><Link href={`/help/readme/${t.id}`}>{t.title}</Link></li>)}</ul>
      </section>
    </>
  );
}
