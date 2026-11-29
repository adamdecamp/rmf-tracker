import Link from "next/link";
import { requireUser, visibleSystemIds } from "@/lib/auth";
import { all, getSetting } from "@/lib/db";
import { connectors, coverage, COVERAGE_KINDS } from "@/lib/integ";
import { IMPLS, impl } from "@/lib/integ-connectors";
import { CATALOG } from "@/lib/integ-catalog-core";
import { networkMode } from "@/lib/network";
import { integConnectorAction, integSettingsAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi } from "@/components/ui";
import { IntegNav, ageText } from "@/components/IntegNav";

export const metadata = { title: "Integrations" };

/** Health from the last attempt and last success: failing, stale (scheduled but late), never run, or healthy. */
function health(c: { enabled: number; last_attempt_at: string | null; last_success_at: string | null; last_error: string | null; schedule_minutes: number | null }) {
  if (!c.enabled) return { label: "Disabled", tone: "" };
  if (!c.last_attempt_at) return { label: "Never run", tone: "warn" };
  if (c.last_error && (!c.last_success_at || c.last_attempt_at > c.last_success_at)) return { label: "Failing", tone: "bad" };
  if (c.last_error) return { label: "Partial", tone: "warn" };
  if (c.schedule_minutes && c.last_success_at && Date.now() - Date.parse(c.last_success_at.replace(" ", "T") + "Z") > c.schedule_minutes * 3 * 60000) return { label: "Stale", tone: "warn" };
  return { label: "Healthy", tone: "ok" };
}

export default async function Integrations({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const vis = visibleSystemIds(u);
  const list = connectors().filter((c) => u.is_admin || (c.system_id && vis !== "all" && vis.includes(c.system_id)));
  const cov = coverage(u);
  const hs = list.map((c) => ({ c, h: health(c) }));
  const systems = all<{ id: number; name: string }>("SELECT id, name FROM systems WHERE disposed_at IS NULL ORDER BY name");
  const counts = all<{ connector_id: number; n: number }>("SELECT connector_id, COUNT(*) AS n FROM integ_obs GROUP BY connector_id");
  return (
    <>
      <IntegNav on="" />
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Connectors" v={list.length} h={`${hs.filter((x) => x.h.label === "Healthy").length} healthy · ${list.filter((c) => !c.enabled).length} disabled`} />
        <Kpi l="Failing or partial" v={<span style={{ color: hs.some((x) => x.h.tone === "bad") ? "var(--bad)" : undefined }}>{hs.filter((x) => x.h.label === "Failing" || x.h.label === "Partial").length}</span>} h="See the last error on each connector" />
        <Kpi l="Stale or never run" v={hs.filter((x) => x.h.label === "Stale" || x.h.label === "Never run").length} h="Scheduled syncs more than three intervals late" />
        <Kpi l="Network mode" v={networkMode() === "connected" ? "Connected" : "Air-gapped"} h={networkMode() === "connected" ? "API connectors may run (allow-listed hosts only)" : "API connectors are off; file imports work"} />
      </div>

      <section className="card tight" aria-labelledby="h-conn">
        <h2 id="h-conn" style={{ padding: "10px 12px 0" }}>Connectors</h2>
        <table>
          <thead><tr><th>Connector</th><th>Type</th><th>System</th><th>Last success</th><th>Status</th><th className="num">Observations</th></tr></thead>
          <tbody>{hs.map(({ c, h }) => (
            <tr key={c.id}>
              <td><Link href={`/integrations/connectors/${c.id}`}><b>{c.name}</b></Link><div className="small mut">{CATALOG.find((p) => p.key === c.product)?.name ?? c.product} · {c.environment}{c.marking ? ` · ${c.marking}` : ""}</div></td>
              <td className="small">{impl(c.impl)?.kind === "api" ? "API" : impl(c.impl)?.kind === "file" ? "File import" : "Built in"}{c.schedule_minutes ? <div className="mut">every {c.schedule_minutes} min</div> : null}</td>
              <td className="small">{systems.find((s) => s.id === c.system_id)?.name ?? <span className="mut">Not set</span>}</td>
              <td className="small nowrap">{ageText(c.last_success_at)}</td>
              <td><Chip v={h.label} tone={h.tone} />{c.last_error && <div className="small" style={{ color: "var(--bad)", maxWidth: 320 }}>{c.last_error}</div>}</td>
              <td className="num small">{counts.find((x) => x.connector_id === c.id)?.n ?? 0}</td>
            </tr>
          ))}</tbody>
        </table>
        {!list.length && <div className="empty">No connectors yet.{u.is_admin ? " Add one below." : " An administrator adds them."}</div>}
      </section>

      <section className="card tight" aria-labelledby="h-cov">
        <h2 id="h-cov" style={{ padding: "10px 12px 0" }}>Coverage by system</h2>
        <p className="small mut" style={{ padding: "0 12px", margin: 0 }}>Which kinds of data each system has received, and when. &ldquo;Missing&rdquo; means no connector has delivered that kind of data for the system: the gap is in coverage, not a clean result.</p>
        <table>
          <thead><tr><th>System</th><th className="num">Assets</th>{COVERAGE_KINDS.map((k) => <th key={k.key}>{k.label}</th>)}</tr></thead>
          <tbody>{cov.map((s) => (
            <tr key={s.id}><td><Link href={`/integrations/findings?system=${s.id}`}>{s.acronym || s.name}</Link></td><td className="num">{s.assets}</td>
              {s.kinds.map((k) => <td key={k.key} className="small nowrap">{k.last ? <><Chip v="Received" tone="ok" /> <span className="mut">{ageText(k.last)}</span></> : <Chip v="Missing" tone="warn" />}</td>)}</tr>
          ))}</tbody>
        </table>
      </section>

      {u.is_admin && (
        <div className="grid g2">
          <form action={integConnectorAction} className="card">
            <Back to="/integrations" /><Hidden name="op" value="create" />
            <h2>Add a connector</h2>
            <label className="f">Type<select name="impl" required defaultValue="">{[<option key="" value="" disabled>Choose…</option>, ...IMPLS.filter((i) => i.key !== "analyst").map((i) => <option key={i.key} value={i.key}>{i.kind === "api" ? "API: " : i.kind === "file" ? "File: " : "Built in: "}{i.label}</option>)]}</select></label>
            <label className="f">Product<select name="product" defaultValue=""><option value="">Same as the type</option>{CATALOG.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select></label>
            <div className="row">
              <label className="f">Name<input name="name" placeholder="e.g. ACAS repository 1" /></label>
              <label className="f">System<select name="system_id" defaultValue=""><option value="">None (administrators only)</option>{systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            </div>
            <div className="row">
              <label className="f">Environment or enclave<input name="environment" defaultValue="default" /></label>
              <label className="f">Handling marking<input name="marking" defaultValue={getSetting("classification_banner") ?? ""} placeholder="e.g. CUI" /></label>
              <label className="f">Sync every (minutes, API)<input type="number" name="schedule_minutes" min={15} placeholder="Manual" /></label>
            </div>
            <p className="small mut">Assets are matched only within the same environment, so separate enclaves never merge. API settings are entered on the connector after it is created.</p>
            <button className="pri sm">Create connector</button>
          </form>
          <form action={integSettingsAction} className="card">
            <Back to="/integrations" />
            <h2>Retention</h2>
            <p className="small mut" style={{ marginTop: 0 }}>Normalized observations and findings are kept. The raw source record stored with each observation is cleared after this many days; packet captures, memory and disk images are never stored here, only referenced.</p>
            <label className="f">Keep raw source records (days)<input type="number" name="raw_days" min={30} max={3650} defaultValue={Number(getSetting("integ_raw_days")) || 365} /></label>
            <button className="sm">Save</button>
          </form>
        </div>
      )}
    </>
  );
}
