import { requireUser, visibleSystemIds } from "@/lib/auth";
import { all, getSetting } from "@/lib/db";
import { evidenceRefs } from "@/lib/integ";
import { integAnalystAction } from "@/app/actions";
import { Back, Flash, Hidden, fmtDate, KeyedSelect } from "@/components/ui";
import { IntegNav } from "@/components/IntegNav";

import { EVIDENCE_KINDS } from "@/lib/integ-core";
export const metadata = { title: "Analyst entries and evidence" };

export default async function Evidence({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const ids = visibleSystemIds(u);
  const systems = all<{ id: number; name: string }>("SELECT id, name FROM systems WHERE disposed_at IS NULL ORDER BY name").filter((s) => ids === "all" || ids.includes(s.id));
  const refs = evidenceRefs(u);
  const sysSelect = <label className="f">System<KeyedSelect name="system_id" required={!u.is_admin} defaultValue="">{[<option key="" value="">{u.is_admin ? "No system" : "Choose…"}</option>, ...systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)]}</KeyedSelect></label>;
  return (
    <>
      <IntegNav on="/evidence" sub="For forensics, malware analysis, packet analysis, authorized assessments and narrative reports: findings are entered by an analyst and large artifacts are referenced, not uploaded" />
      <Flash sp={sp} />
      <div className="grid g2">
        <form action={integAnalystAction} className="card">
          <Back to="/integrations/evidence" /><Hidden name="op" value="finding" />
          <h2>Record a finding</h2>
          <div className="row">
            <label className="f">Type<KeyedSelect name="type" defaultValue="vulnerability"><option value="vulnerability">Vulnerability</option><option value="configuration">Configuration failure</option><option value="alert">Alert</option><option value="incident">Confirmed incident</option></KeyedSelect></label>
            <label className="f">Severity<KeyedSelect name="severity" defaultValue=""><option value="">Unknown</option>{["critical", "high", "medium", "low", "info"].map((s) => <option key={s}>{s}</option>)}</KeyedSelect></label>
            {sysSelect}
          </div>
          <label className="f">Title<input name="title" required maxLength={300} /></label>
          <label className="f">Details<textarea name="description" style={{ minHeight: 70 }} /></label>
          <div className="row">
            <label className="f">Host<input name="host" placeholder="name or FQDN" /></label>
            <label className="f">IP<input name="ip" /></label>
            <label className="f">CVEs<input name="cves" placeholder="CVE-2026-1111 ..." /></label>
          </div>
          <div className="row">
            <label className="f">Tool<input name="tool" placeholder="e.g. Volatility, Autopsy, BloodHound" /></label>
            <label className="f">Reference<input name="reference" placeholder="Case number, report, evidence ID" /></label>
            <label className="f">Handling marking<input name="marking" defaultValue={getSetting("classification_banner") ?? ""} placeholder="e.g. CUI" /></label>
          </div>
          <label className="chk"><input type="checkbox" name="narrative" /> Taken from a narrative report (marked for review)</label>
          <button className="pri sm">Record finding</button>
        </form>
        <form action={integAnalystAction} className="card">
          <Back to="/integrations/evidence" /><Hidden name="op" value="evidence" />
          <h2>Reference an artifact</h2>
          <p className="small mut" style={{ marginTop: 0 }}>Packet captures, memory dumps, disk images and other large artifacts stay in your controlled evidence storage. Record where they are, their hash and their handling marking.</p>
          <div className="row">
            <label className="f">Kind<KeyedSelect name="kind" defaultValue="Packet capture">{EVIDENCE_KINDS.map((k) => <option key={k}>{k}</option>)}</KeyedSelect></label>
            {sysSelect}
          </div>
          <label className="f">Name<input name="name" required /></label>
          <label className="f">Stored at<input name="location" required placeholder="Evidence locker path, case system ID, or URI" /></label>
          <div className="row">
            <label className="f">SHA-256<input name="sha256" pattern="[0-9a-fA-F]{64}" /></label>
            <label className="f">Size (bytes)<input type="number" name="size_bytes" min={0} /></label>
            <label className="f">Marking<input name="marking" defaultValue={getSetting("classification_banner") ?? ""} /></label>
          </div>
          <label className="f">Notes<textarea name="notes" style={{ minHeight: 50 }} /></label>
          <button className="sm">Record reference</button>
        </form>
      </div>
      <section className="card tight" aria-labelledby="h-refs">
        <h2 id="h-refs" style={{ padding: "10px 12px 0" }}>Artifact references ({refs.length})</h2>
        <table className="small"><thead><tr><th scope="col">Artifact</th><th scope="col">Kind</th><th scope="col">Stored at</th><th scope="col">SHA-256</th><th scope="col">System</th><th scope="col">Recorded</th></tr></thead>
          <tbody>{refs.map((r) => <tr key={r.id}><td><b>{r.name}</b>{r.marking && <div className="mut">{r.marking}</div>}{r.notes && <div className="mut">{r.notes.slice(0, 160)}</div>}</td><td>{r.kind}</td><td className="mono">{r.location}</td><td className="mono" title={r.sha256 ?? ""}>{r.sha256 ? `${r.sha256.slice(0, 12)}…` : "—"}</td><td>{r.system ?? "—"}</td><td className="nowrap">{fmtDate(r.created_at)} · {r.who}</td></tr>)}</tbody></table>
        {!refs.length && <div className="empty">None recorded.</div>}
      </section>
    </>
  );
}
