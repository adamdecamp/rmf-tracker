import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, hasRole } from "@/lib/auth";
import { all, get } from "@/lib/db";
import { connector, runsFor, configOf } from "@/lib/integ";
import { impl, IMPLS, summarizePreview, FILE_ACCESS, watchedStatus } from "@/lib/integ-connectors";
import { syslogStatus } from "@/lib/syslog-rx";
import { parseCursor } from "@/lib/syslog-rx-core";
import { CATALOG, STATUS_LABEL } from "@/lib/integ-catalog-core";
import { EDITOR_ROLES } from "@/lib/rmf";
import { integConnectorAction, integImportAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, fmtDate, KeyedSelect } from "@/components/ui";
import { IntegNav, ageText, SEV_TONE } from "@/components/IntegNav";

export const metadata = { title: "Connector" };
type Preview = ReturnType<typeof summarizePreview>;

export default async function ConnectorPage({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const c = connector(Number((await params).cid));
  if (!c) notFound();
  const canRun = !!u.is_admin || (!!c.system_id && hasRole(u, c.system_id, [...EDITOR_ROLES, "SCA"]));
  if (!u.is_admin && !(c.system_id && hasRole(u, c.system_id, ["AO", "AODR", "SO", "ISSM", "ISSO", "SCA", "CCP", "PO", "VIEW"]))) notFound();
  const im = impl(c.impl), cfg = configOf(c), runs = runsFor(c.id);
  const product = CATALOG.find((p) => p.key === c.product);
  const back = `/integrations/connectors/${c.id}`;
  const systems = all<{ id: number; name: string }>("SELECT id, name FROM systems WHERE disposed_at IS NULL ORDER BY name");
  const pv = sp.preview ? get<{ messages: string; file_name: string | null }>("SELECT messages, file_name FROM integ_runs WHERE id = ? AND connector_id = ? AND kind = 'preview'", Number(sp.preview), c.id) : null;
  const preview: Preview | null = pv ? (() => { try { return JSON.parse((JSON.parse(pv.messages) as string[])[0]) as Preview; } catch { return null; } })() : null;
  const F = ({ op, label, pri }: { op: string; label: string; pri?: boolean }) => <form action={integConnectorAction} style={{ display: "inline" }}><Back to={back} /><Hidden name="connector_id" value={c.id} /><Hidden name="op" value={op} /><button className={`sm${pri ? " pri" : ""}`}>{label}</button></form>;
  return (
    <>
      <IntegNav on="" sub={`Connector: ${c.name}`} />
      <Flash sp={sp} />
      <p className="small"><Link href="/integrations">← All connectors</Link></p>
      <div className="grid g-21">
        <div>
          <div className="card">
            <h2>{c.name} {!c.enabled && <Chip v="Disabled" />}</h2>
            <p className="small" style={{ marginTop: 0 }}>{im?.label ?? c.impl} · product {product?.name ?? c.product} · environment <b>{c.environment}</b>{c.marking && <> · marking <b>{c.marking}</b></>} · system {systems.find((s) => s.id === c.system_id)?.name ?? "not set"}</p>
            <p className="small">Last success: {ageText(c.last_success_at)} · last attempt: {ageText(c.last_attempt_at)}{c.schedule_minutes ? ` · syncs every ${c.schedule_minutes} min` : ""}</p>
            {c.last_error && <p className="small" style={{ color: "var(--bad)" }}><b>Last error:</b> {c.last_error}</p>}
            {product && <div className="small mut">{product.paths.map((p) => <div key={p.method}><b>{p.method}:</b> {STATUS_LABEL[p.status]}{p.note ? `. ${p.note}` : ""}</div>)}</div>}
            {canRun && (
              <div className="actions" style={{ marginTop: 10 }}>
                {im?.kind === "api" && <><F op="test" label="Test connection" /><F op="preview" label="Preview sample (stores nothing)" /><F op="sync" label="Sync now" pri /></>}
                {(c.impl === "acas_app" || c.impl === "stig_app" || c.impl === "syslog_spool") && <F op="sync" label="Sync now" pri />}
                {im?.kind === "file" && cfg.watchDir && !!u.is_admin && <F op="sync" label="Check the watched folder now" />}
                {!!u.is_admin && <F op={c.enabled ? "disable" : "enable"} label={c.enabled ? "Disable" : "Enable"} />}
              </div>
            )}
            {im?.kind === "file" && cfg.watchDir && (() => { const w = watchedStatus(c); return w && (
              <p className="small" style={{ marginTop: 10 }}><b>Watched folder:</b> <span className="mono">{w.dir}</span>{c.schedule_minutes ? `, checked every ${c.schedule_minutes} min` : ", checked by hand only"}. {w.problem ? <span style={{ color: "var(--bad)" }}>{w.problem}</span> : <>{w.candidates} file(s) ready (each imported once: files already imported are recognized by SHA-256 when the folder is checked){w.skipped?.settling ? `, ${w.skipped.settling} still being written` : ""}{w.skipped?.tooBig ? `, ${w.skipped.tooBig} over 300 MB` : ""}{w.skipped?.other ? `, ${w.skipped.other} of another type` : ""}. Files are read, never moved or deleted.</>}</p>); })()}
            {c.impl === "syslog_spool" && (() => { const s = syslogStatus(), cur = parseCursor(c.cursor); return (
              <div className="small" style={{ marginTop: 10 }}>
                <b>Syslog receiver:</b> {s.on ? <>listening on {s.stats.listening.join(", ") || "(starting)"}{s.cfg?.allow.length ? `, senders ${s.cfg.allow.join(", ")}` : ", loopback only"}. Since {s.stats.started_at?.slice(0, 16)}: {s.stats.received} received, {s.stats.kept} CEF or LEEF kept, {s.stats.dropped_other} other dropped{s.stats.dropped_cap ? `, ${s.stats.dropped_cap} over the daily cap` : ""}{s.stats.refused_senders ? `, ${s.stats.refused_senders} from refused senders (last ${s.stats.last_refused})` : ""}.</> : <>off. Set RMF_SYSLOG_IN_UDP_PORT or RMF_SYSLOG_IN_TCP_PORT on the server and restart (see docs/INTEGRATIONS.md).</>}
                {s.stats.error && <div style={{ color: "var(--bad)" }}>{s.stats.error}</div>}
                <div className="mut">Spool: {s.spool.length ? s.spool.map((f) => `${f.file} (${Math.round(f.bytes / 1024)} KB)`).join(", ") : "empty"}. Imported up to {cur ? `${cur.file} byte ${cur.offset}` : "nothing yet"}. Plain syslog is neither authenticated nor encrypted: on a network, receive with a TLS relay and forward to this receiver on loopback.</div>
              </div>); })()}
            {(() => { const acc = im?.access ?? (im?.kind === "file" ? FILE_ACCESS : null); return acc && (
              <details className="small" style={{ marginTop: 8 }}><summary>Access it needs, and every call it makes</summary>
                <p style={{ margin: "4px 0" }}>{acc.permissions}</p>
                {acc.calls.length > 0 && <ul style={{ margin: 0, paddingLeft: 18 }}>{acc.calls.map((x) => <li key={x} className="mono">{x}</li>)}</ul>}
              </details>); })()}
            {im?.kind === "api" && <p className="small mut">This connector only reads. It sends GET requests (and POST where the vendor&apos;s search API requires it) and never calls response actions or changes the source system.</p>}
          </div>

          {preview && (
            <section className="card" id="preview" aria-labelledby="h-prev">
              <h2 id="h-prev">Preview <Chip v="Nothing stored" tone="info" /></h2>
              {preview.map((p, i) => (
                <div key={i} style={{ marginBottom: 10 }}>
                  <p className="small"><b>{p.label}</b> ({p.product}): {p.assets} asset(s), {Object.entries(p.byType).map(([k, v]) => `${v} ${k}`).join(", ") || "no findings"}.{p.warnings.length > 0 && <span style={{ color: "var(--warn)" }}> {p.warnings.join(" ")}</span>}</p>
                  <table className="small"><thead><tr><th scope="col">Type</th><th scope="col">Title</th><th scope="col">Asset</th><th scope="col">Severity (source → normalized)</th><th scope="col">Open</th><th scope="col">IDs</th></tr></thead><tbody>{p.sample.map((s, j) => (
                    <tr key={j}><td>{s.type}</td><td>{s.title}</td><td>{s.asset ?? "—"}</td><td>{s.severityOrig ?? "unknown"} → {s.severity ? <Chip v={s.severity} tone={SEV_TONE[s.severity]} /> : "unknown"}</td><td>{s.open == null ? "unknown" : s.open ? "yes" : "no"}</td><td className="mono">{[...s.cves, s.stigRule].filter(Boolean).join(" ")}</td></tr>
                  ))}</tbody></table>
                </div>
              ))}
            </section>
          )}

          {im?.kind === "file" && canRun && (
            <form action={integImportAction} className="card" encType="multipart/form-data">
              <Back to={back} /><Hidden name="connector_id" value={c.id} />
              <h2>Import files</h2>
              <p className="small mut" style={{ marginTop: 0 }}>{im.label}. Accepts {im.accept}. Importing the same files again is skipped unless you tick the box; re-checked findings that are no longer reported become &ldquo;not detected&rdquo; and wait for verification.</p>
              <input type="file" name="file" multiple required accept={im.accept} aria-label={`Files to import (${im.accept})`} style={{ marginBottom: 6 }} />
              <label className="chk"><input type="checkbox" name="force" /> Import again even if these exact files were imported before</label>
              <div className="actions"><button className="sm" name="mode" value="preview">Preview (stores nothing)</button><button className="pri sm" name="mode" value="import">Import</button></div>
            </form>
          )}

          <section className="card tight" aria-labelledby="h-runs">
            <h2 id="h-runs" style={{ padding: "10px 12px 0" }}>Runs</h2>
            <table className="small">
              <thead><tr><th scope="col">Started</th><th scope="col">Kind</th><th scope="col">Status</th><th scope="col">Counts</th><th scope="col">Messages</th></tr></thead>
              <tbody>{runs.map((r) => {
                const counts = JSON.parse(r.counts) as Record<string, number>, msgs = JSON.parse(r.messages) as string[];
                return (
                  <tr key={r.id}>
                    <td className="nowrap">{r.started_at.slice(0, 16)}<div className="mut">{r.who ?? "scheduler"}</div></td>
                    <td>{r.kind}{r.file_name && <div className="mut">{r.file_name}</div>}{r.format && <div className="mut">Format: {r.format}</div>}</td>
                    <td><Chip v={r.status} tone={r.status === "ok" ? "ok" : r.status === "failed" ? "bad" : r.status === "partial" ? "warn" : ""} /></td>
                    <td>{Object.entries(counts).filter(([, v]) => v).map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`).join(" · ") || "—"}</td>
                    <td style={{ maxWidth: 360 }}>{r.kind === "preview" ? <Link href={`${back}?preview=${r.id}#preview`}>View preview</Link> : msgs.slice(0, 3).join(" ")}</td>
                  </tr>
                );
              })}</tbody>
            </table>
            {!runs.length && <div className="empty">No runs yet.</div>}
          </section>
        </div>

        <div>
          {!!u.is_admin && im && (
            <form action={integConnectorAction} className="card">
              <Back to={back} /><Hidden name="connector_id" value={c.id} /><Hidden name="op" value="update" /><Hidden name="impl" value={c.impl} /><Hidden name="product" value={c.product} />
              <h2>Settings</h2>
              <label className="f">Name<input name="name" defaultValue={c.name} /></label>
              <label className="f">System<KeyedSelect name="system_id" defaultValue={c.system_id ?? ""}><option value="">None (administrators only)</option>{systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</KeyedSelect></label>
              <div className="row">
                <label className="f">Environment<input name="environment" defaultValue={c.environment} /></label>
                <label className="f">Marking<input name="marking" defaultValue={c.marking} /></label>
              </div>
              {im.kind === "file" && <label className="f">Watched folder (optional)<input name="watch_dir" defaultValue={cfg.watchDir ?? ""} placeholder="Full path under RMF_IMPORT_ROOT" maxLength={500} /></label>}
              {im.kind === "file" && <label className="f">Check the watched folder every (minutes)<input type="number" name="schedule_minutes" min={15} defaultValue={c.schedule_minutes ?? ""} placeholder="Manual only" /></label>}
              {(im.kind === "api" || im.kind === "internal") && <label className="f">Sync every (minutes)<input type="number" name="schedule_minutes" min={15} defaultValue={c.schedule_minutes ?? ""} placeholder="Manual only" /></label>}
              {(im.fields ?? []).map((f) => (
                <label key={f.key} className="f">{f.label}{f.required ? " *" : ""}
                  {f.options ? <KeyedSelect name={`cfg_${f.key}`} defaultValue={cfg[f.key] ?? ""}>{!f.required && <option value="">Default</option>}{f.options.map((o) => <option key={o}>{o}</option>)}</KeyedSelect>
                    : <input name={`cfg_${f.key}`} defaultValue={cfg[f.key] ?? ""} placeholder={f.secret ? "RMF_INTEG_..." : undefined} autoComplete="off" />}
                  {f.help && <span className="hint">{f.help}</span>}
                </label>
              ))}
              {im.fields?.some((f) => f.secret) && <p className="small mut">Secrets are never stored here: enter the name of a server environment variable that starts with RMF_INTEG_ and holds the value.</p>}
              <button className="pri sm">Save settings</button>
            </form>
          )}
          {!!u.is_admin && <form action={integConnectorAction} className="card"><Back to={back} /><Hidden name="connector_id" value={c.id} /><Hidden name="op" value="delete" /><h2>Delete connector</h2><p className="small mut" style={{ marginTop: 0 }}>Observations it delivered stay as evidence on their findings.</p><button className="sm danger">Delete connector</button></form>}
          <div className="card"><h2>Formats</h2><p className="small mut" style={{ marginTop: 0 }}>Other connector types: {IMPLS.filter((i) => i.kind !== "internal").map((i) => i.label).join("; ")}. See <Link href="/integrations/catalog">Catalog and status</Link>.</p><p className="small mut">Created {fmtDate(c.created_at)}.</p></div>
        </div>
      </div>
    </>
  );
}
