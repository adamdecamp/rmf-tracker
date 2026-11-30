import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { handlingSettings } from "@/lib/handling";
import { sweepResult } from "@/lib/spill";
import { listBackups } from "@/lib/backup";
import { integSpillSearchAction, integSpillRedactAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi } from "@/components/ui";
import { IntegNav } from "@/components/IntegNav";

export const metadata = { title: "Spillage search and cleanup" };

export default async function Spillage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  if (!u.is_admin) notFound();
  const sp = await searchParams;
  const h = handlingSettings();
  const r = /^[0-9a-f]{24}$/.test(sp.r ?? "") ? sweepResult(u, sp.r) : null;
  const backups = listBackups();
  const redactable = r ? r.places.filter((p) => p.redactable).reduce((a, p) => a + p.total, 0) : 0;
  const reportOnly = r ? r.places.filter((p) => !p.redactable).reduce((a, p) => a + p.total, 0) : 0;
  return (
    <>
      <IntegNav on="" sub="Spillage response (IR-9): find where spilled text was stored, and remove it" />
      <Flash sp={sp} />
      <p className="small"><Link href="/integrations">← Integrations</Link></p>
      <div className="card">
        <h2>Search stored data</h2>
        <p className="small mut" style={{ marginTop: 0 }}>
          Searches what imports and people have stored: security tool observations, findings, assets and run records, scan and STIG results, POA&amp;M items, incidents and comments,
          plus artifact titles and the audit log (reported only). The results list record links and which terms matched, by their position in the list, never the matching text.
          Matching follows the import screen: whole terms, case-sensitive, JSON escapes decoded.
        </p>
        <div className="grid g2">
          <form action={integSpillSearchAction}>
            <Back to="/integrations/spillage" /><Hidden name="mode" value="configured" />
            <p className="small">The {h.indicators.length} spillage indicator{h.indicators.length === 1 ? "" : "s"} set under <Link href="/integrations">Handling boundary</Link>.</p>
            <button className="pri sm" disabled={!h.indicators.length}>Search for the indicators</button>
          </form>
          <form action={integSpillSearchAction}>
            <Back to="/integrations/spillage" /><Hidden name="mode" value="custom" />
            <label className="f">Or search for these terms (one per line; kept in server memory for 15 minutes, never saved or logged)<textarea name="terms" rows={3} required autoComplete="off" spellCheck={false} /></label>
            <button className="sm">Search for these terms</button>
          </form>
        </div>
      </div>

      {sp.r && !r && <div className="note">That search has expired or belongs to someone else. Search again.</div>}
      {r && <>
        <div className="grid g4">
          <Kpi l="Matching records" v={<span style={{ color: r.total ? "var(--bad)" : undefined }}>{r.total}</span>} h={`${r.terms} term(s), ${r.mode === "configured" ? "the configured indicators" : "given for this search"} · ${r.at.slice(0, 16).replace("T", " ")} UTC`} />
          <Kpi l="Can be redacted here" v={redactable} h="Text is overwritten; the records stay" />
          <Kpi l="Report only" v={<span style={{ color: reportOnly ? "var(--warn)" : undefined }}>{reportOnly}</span>} h="Identities, artifact files and the audit log" />
          <Kpi l="Backups" v={backups.length} h={backups.length ? `Newest ${backups[0].created?.slice(0, 10) ?? "undated"}; made before any cleanup, so they may hold the data` : "None in the backup folder"} />
        </div>
        <section className="card tight" aria-labelledby="h-res">
          <h2 id="h-res" style={{ padding: "10px 12px 0" }}>Where it was found</h2>
          <table>
            <thead><tr><th scope="col">Place</th><th scope="col" className="num">Records</th><th scope="col">Action</th><th scope="col">Records (first 50)</th></tr></thead>
            <tbody>{r.places.filter((p) => p.total || p.error).map((p) => (
              <tr key={p.key}>
                <td>{p.label}{p.note && <div className="small mut">{p.note}</div>}{p.error && <div className="small" style={{ color: "var(--bad)" }}>Not searched: {p.error}</div>}</td>
                <td className="num">{p.total}</td>
                <td>{p.redactable ? <Chip v="Redact" tone="warn" /> : <Chip v="Report only" />}</td>
                <td className="small">{p.matches.slice(0, 50).map((m, i) => <span key={m.id}>{i ? ", " : ""}{m.link ? <Link href={m.link}>#{m.id}</Link> : `#${m.id}`} <span className="mut">(term{m.hits.length > 1 ? "s" : ""} {m.hits.join(", ")})</span></span>)}{p.total > 50 && <span className="mut"> and {p.total - 50} more</span>}</td>
              </tr>
            ))}</tbody>
          </table>
          {!r.total && <div className="empty">No stored record matches. Artifact files, backups and copies outside this instance were not searched.</div>}
        </section>
        {redactable > 0 && (
          <form action={integSpillRedactAction} className="card" style={{ borderColor: "var(--bad)" }}>
            <Back to="/integrations/spillage" /><Hidden name="sweep" value={r.id} />
            <h2>Redact the matched text</h2>
            <p className="small">
              Overwrites the text of the {redactable} record{redactable === 1 ? "" : "s"} in the places marked Redact with &ldquo;[removed: spillage cleanup]&rdquo;, or blanks it, keeping each record so links and history still work.
              The search is repeated first, so only what still matches is changed. SQLite&apos;s secure delete is on while rewriting, so the old text is overwritten rather than left in free space, and the database log is truncated afterwards.
            </p>
            <p className="small"><b>Not covered:</b> the report-only places above, artifact files, {backups.length ? `the ${backups.length} backup${backups.length === 1 ? "" : "s"} already made, ` : ""}copies sent elsewhere (such as eMASS or email), and remnants at the storage layer. Handle those through your spillage procedure.</p>
            <label className="f" style={{ maxWidth: 320 }}>Type REDACT to confirm. This cannot be undone.<input name="confirm" required autoComplete="off" pattern="REDACT" /></label>
            <button className="danger sm">Redact {redactable} record{redactable === 1 ? "" : "s"}</button>
          </form>
        )}
      </>}
    </>
  );
}
