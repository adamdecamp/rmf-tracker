import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { all, getSetting } from "@/lib/db";
import { visibleConnectors, coverage, COVERAGE_KINDS } from "@/lib/integ";
import { IMPLS, impl } from "@/lib/integ-connectors";
import { CATALOG } from "@/lib/integ-catalog-core";
import { networkMode } from "@/lib/network";
import { integConnectorAction, integSettingsAction, integHandlingAction, integMaintenanceAction } from "@/app/actions";
import { handlingSettings, markingProblem } from "@/lib/handling";
import { Back, Chip, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";
import { IntegNav, ageText } from "@/components/IntegNav";
import { connectorHealth as health } from "@/lib/integ-reminder-core";
import { tiFeeds } from "@/lib/ti";
import { syslogStatus } from "@/lib/syslog-rx";

export const metadata = { title: "Integrations" };

export default async function Integrations({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const list = visibleConnectors(u);
  const cov = coverage(u);
  const hs = list.map((c) => ({ c, h: health(c) }));
  const systems = all<{ id: number; name: string }>("SELECT id, name FROM systems WHERE disposed_at IS NULL ORDER BY name");
  const counts = all<{ connector_id: number; n: number }>("SELECT connector_id, COUNT(*) AS n FROM integ_obs GROUP BY connector_id");
  const hb = handlingSettings();
  const feeds = tiFeeds().map((f) => ({ f, h: health({ ...f, schedule_minutes: f.schedule_hours ? f.schedule_hours * 60 : null }) })), rx = syslogStatus();
  return (
    <>
      <IntegNav on="" />
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Connectors" v={list.length} h={`${hs.filter((x) => x.h.label === "Healthy").length} healthy · ${list.filter((c) => !c.enabled).length} disabled`} />
        <Kpi l="Failing or partial" v={<span style={{ color: hs.some((x) => x.h.tone === "bad") ? "var(--bad)" : undefined }}>{hs.filter((x) => x.h.label === "Failing" || x.h.label === "Partial").length}</span>} h="See the last error on each connector" />
        <Kpi l="Stale or never run" v={hs.filter((x) => x.h.label === "Stale" || x.h.label === "Never run").length} h="Scheduled syncs more than three intervals late" />
        <Kpi l="Network mode" v={networkMode() === "connected" ? "Connected" : "Air-gapped"} h={`${networkMode() === "connected" ? "API connectors may run (allow-listed hosts only)" : "API connectors are off; file imports work"} · ${hb.markings.length ? `${hb.markings.length} authorized marking(s)` : "markings not enforced"}, ${hb.indicators.length} spillage indicator(s)`} />
      </div>

      <section className="card tight" aria-labelledby="h-conn">
        <h2 id="h-conn" style={{ padding: "10px 12px 0" }}>Connectors</h2>
        <table>
          <thead><tr><th scope="col">Connector</th><th scope="col">Type</th><th scope="col">System</th><th scope="col">Last success</th><th scope="col">Status</th><th scope="col" className="num">Observations</th></tr></thead>
          <tbody>{hs.map(({ c, h }) => (
            <tr key={c.id}>
              <td><Link href={`/integrations/connectors/${c.id}`}><b>{c.name}</b></Link><div className="small mut">{CATALOG.find((p) => p.key === c.product)?.name ?? c.product} · {c.environment}{c.marking ? ` · ${c.marking}` : ""}</div></td>
              <td className="small">{impl(c.impl)?.kind === "api" ? "API" : impl(c.impl)?.kind === "file" ? "File import" : "Built in"}{c.schedule_minutes ? <div className="mut">every {c.schedule_minutes} min</div> : null}</td>
              <td className="small">{systems.find((s) => s.id === c.system_id)?.name ?? <span className="mut">Not set</span>}</td>
              <td className="small nowrap">{ageText(c.last_success_at)}</td>
              <td><Chip v={h.label} tone={h.tone} />{c.impl !== "analyst" && markingProblem(c.marking, hb.markings) && <div className="small" style={{ color: "var(--bad)", maxWidth: 320 }}>Blocked: marking {c.marking ? `"${c.marking}" ` : ""}not authorized here</div>}{c.last_error && <div className="small" style={{ color: "var(--bad)", maxWidth: 320 }}>{c.last_error}</div>}</td>
              <td className="num small">{counts.find((x) => x.connector_id === c.id)?.n ?? 0}</td>
            </tr>
          ))}</tbody>
        </table>
        {!list.length && <div className="empty">No connectors yet.{u.is_admin ? " Add one below." : " An administrator adds them."}</div>}
      </section>

      {(feeds.length > 0 || rx.on || rx.stats.error) && (
        <section className="card tight" aria-labelledby="h-feeds">
          <h2 id="h-feeds" style={{ padding: "10px 12px 0" }}>Threat intelligence feeds and the syslog receiver</h2>
          <table>
            <thead><tr><th scope="col">Source</th><th scope="col">Last success</th><th scope="col">Status</th><th scope="col">Detail</th></tr></thead>
            <tbody>
              {feeds.map(({ f, h }) => (
                <tr key={`f${f.id}`}><td><Link href="/integrations/threat-intel"><b>{f.name}</b></Link><div className="small mut">TAXII 2.1{f.schedule_hours ? ` · every ${f.schedule_hours} h` : " · manual"}</div></td>
                  <td className="small nowrap">{ageText(f.last_success_at)}</td><td><Chip v={h.label} tone={h.tone} /></td>
                  <td className="small">{f.last_error ? <span style={{ color: "var(--bad)" }}>{f.last_error}</span> : <span className="mut">{f.objects} object(s) held</span>}</td></tr>))}
              {(rx.on || rx.stats.error) && (
                <tr><td><b>Syslog receiver</b><div className="small mut">{rx.stats.listening.join(", ") || "not listening"}</div></td>
                  <td className="small nowrap">{rx.stats.last_at ? ageText(rx.stats.last_at) : "Nothing received"}</td>
                  <td><Chip v={rx.stats.error ? "Failing" : rx.on ? "Listening" : "Off"} tone={rx.stats.error ? "bad" : rx.on ? "ok" : ""} /></td>
                  <td className="small">{rx.stats.error ? <span style={{ color: "var(--bad)" }}>{rx.stats.error}</span> : <span className="mut">{rx.stats.kept} kept, {rx.stats.dropped_other} other dropped{rx.stats.dropped_cap ? `, ${rx.stats.dropped_cap} over the daily cap` : ""}{rx.stats.refused_senders ? `, ${rx.stats.refused_senders} refused` : ""} since the server started. A Syslog receiver spool connector imports them.</span>}</td></tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      <section className="card tight" aria-labelledby="h-cov">
        <h2 id="h-cov" style={{ padding: "10px 12px 0" }}>Coverage by system</h2>
        <p className="small mut" style={{ padding: "0 12px", margin: 0 }}>Which kinds of data each system has received, and when. &ldquo;Missing&rdquo; means no connector has delivered that kind of data for the system: the gap is in coverage, not a clean result.</p>
        <table>
          <thead><tr><th scope="col">System</th><th scope="col" className="num">Assets</th>{COVERAGE_KINDS.map((k) => <th scope="col" key={k.key}>{k.label}</th>)}</tr></thead>
          <tbody>{cov.map((s) => (
            <tr key={s.id}><td><Link href={`/integrations/findings?system=${s.id}`}>{s.acronym || s.name}</Link></td><td className="num">{s.assets}</td>
              {s.kinds.map((k) => <td key={k.key} className="small nowrap">{k.last ? <><Chip v="Received" tone="ok" /> <span className="mut">{ageText(k.last)}</span></> : <Chip v="Missing" tone="warn" />}</td>)}</tr>
          ))}</tbody>
        </table>
      </section>

      {!!u.is_admin && (
        <div className="grid g2">
          <form action={integConnectorAction} className="card">
            <Back to="/integrations" /><Hidden name="op" value="create" />
            <h2>Add a connector</h2>
            <label className="f">Type<KeyedSelect name="impl" required defaultValue="">{[<option key="" value="" disabled>Choose…</option>, ...IMPLS.filter((i) => i.key !== "analyst").map((i) => <option key={i.key} value={i.key}>{i.kind === "api" ? "API: " : i.kind === "file" ? "File: " : "Built in: "}{i.label}</option>)]}</KeyedSelect></label>
            <label className="f">Product<KeyedSelect name="product" defaultValue=""><option value="">Same as the type</option>{CATALOG.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</KeyedSelect></label>
            <div className="row">
              <label className="f">Name<input name="name" placeholder="e.g. ACAS repository 1" /></label>
              <label className="f">System<KeyedSelect name="system_id" defaultValue=""><option value="">None (administrators only)</option>{systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</KeyedSelect></label>
            </div>
            <div className="row">
              <label className="f">Environment or enclave<input name="environment" defaultValue="default" /></label>
              <label className="f">Handling marking<input name="marking" defaultValue={getSetting("classification_banner") ?? ""} placeholder="e.g. CUI" /></label>
              <label className="f">Sync every (minutes, API)<input type="number" name="schedule_minutes" min={15} placeholder="Manual" /></label>
            </div>
            <p className="small mut">Assets are matched only within the same environment, so separate enclaves never merge. API settings are entered on the connector after it is created.</p>
            <button className="pri sm">Create connector</button>
          </form>
          <form action={integHandlingAction} className="card" style={{ gridColumn: "1 / -1" }}>
            <Back to="/integrations" />
            <h2>Handling boundary (AC-4, AC-16, IR-9)</h2>
            <p className="small mut" style={{ marginTop: 0 }}>
              Keeps data this instance is not authorized to hold from being stored. With authorized markings listed, every connector, analyst entry and evidence reference needs one of them,
              and a STIG checklist whose own marking or STIG classification is not listed is refused. Spillage indicators are screened, case-sensitively and as whole terms, in every upload
              (after decompression; Scans and STIGs tabs and the API included), every API sync and preview, and every analyst entry.
              A match stores nothing, turns off a scheduled API connector, is audited without content, and emails administrators and the system&apos;s ISSM and ISSO.
            </p>
            <div className="row">
              <label className="f">Authorized markings (one per line; blank: not enforced)<textarea name="markings" rows={4} defaultValue={hb.markings.join("\n")} placeholder={"UNCLASSIFIED\nCUI"} /></label>
              <label className="f">Spillage indicators (one per line)<textarea name="indicators" rows={4} defaultValue={hb.indicators.join("\n")} placeholder={"SECRET//\nTOP SECRET"} /></label>
            </div>
            <p className="small mut">
              List every marking the instance may hold, lower ones included: checklists mark their STIGs UNCLASSIFIED, and older ones may say UNCLASSIFIED//FOR OFFICIAL USE ONLY.
              {hb.markings.length > 0 && !hb.markings.some((m) => /^UNCLASSIFIED$/i.test(m.trim())) && <b style={{ color: "var(--warn)" }}> UNCLASSIFIED is not listed, so checklists whose STIGs are marked UNCLASSIFIED (nearly all) will be refused.</b>}
              {" "}Indicator terms are never written to the audit log or to notices; matches are reported by their position in this list.
            </p>
            <div className="actions"><button className="sm">Save handling boundary</button><Link className="btn sm" href="/integrations/spillage">Search stored data for spillage</Link></div>
          </form>
          <form action={integSettingsAction} className="card">
            <Back to="/integrations" />
            <h2>Retention</h2>
            <p className="small mut" style={{ marginTop: 0 }}>Normalized observations and findings are kept. The raw source record stored with each observation is cleared after this many days; packet captures, memory and disk images are never stored here, only referenced.</p>
            <label className="f">Keep raw source records (days)<input type="number" name="raw_days" min={30} max={3650} defaultValue={Number(getSetting("integ_raw_days")) || 365} /></label>
            <p className="small mut">Settled findings (closed and verified, false positive, not a finding) unchanged for longer than the history period are removed with their observations, unless a POA&amp;M item, an incident or a library control refers to them; connector run logs too, keeping each connector&apos;s latest. Open, pending and excepted findings are never removed. Blank keeps everything. The audit log records each removal.</p>
            <label className="f">Keep integration history (days)<input type="number" name="history_days" min={90} max={3650} defaultValue={getSetting("integ_history_days") ?? ""} placeholder="Keep everything" /></label>
            <label className="chk"><input type="checkbox" name="check_only" /> <span>Check only: count what would be removed</span></label>
            <button className="sm">Save</button>
          </form>
          <form action={integMaintenanceAction} className="card">
            <Back to="/integrations" />
            <h2>Daily maintenance</h2>
            <p className="small mut" style={{ marginTop: 0 }}>
              Once a day the scheduler lapses exceptions past their expiry (the findings open again, and owners and the system&apos;s ISSM and ISSO are emailed)
              and re-scores overdue findings, since days past due count toward risk. Last run: {getSetting("integ_daily_last") || "never"}.
            </p>
            <button className="sm">Run it now</button>
          </form>
        </div>
      )}
    </>
  );
}
