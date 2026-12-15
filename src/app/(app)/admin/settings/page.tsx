import { requireAdminPage } from "@/lib/auth";
import { ReminderSettings } from "@/components/ReminderSettings";
import { SsoSettings } from "@/components/SsoSettings";
import { LdapSettings } from "@/components/LdapSettings";
import { EmassSettings } from "@/components/EmassSettings";
import { AiSettings } from "@/components/AiSettings";
import { IavmSettings } from "@/components/IavmSettings";
import { BackupSettings } from "@/components/BackupSettings";
import { SyslogSettings } from "@/components/SyslogSettings";
import { SessionSettings } from "@/components/SessionSettings";
import { MfaSettings } from "@/components/MfaSettings";
import { BannerSettings } from "@/components/BannerSettings";
import { SodSettings } from "@/components/SodSettings";
import { IncidentSettings } from "@/components/IncidentSettings";
import { ProhibitedSettings } from "@/components/ProhibitedSettings";
import { getSetting } from "@/lib/db";
import { networkMode } from "@/lib/network";
import { outboundNeeds } from "@/lib/hosts";
import { catalogMetas } from "@/lib/catalog";
import { ztData, ztSourceIsOverride } from "@/lib/zt";
import { saveSettings, importCatalog, updateCatalogOnline, installZt, installCci } from "@/app/actions";
import { cciMap, cciIsOverride } from "@/lib/stig";
import { Back, Chip, Flash, Hidden, KeyedSelect } from "@/components/ui";
import { PkiSettings } from "@/components/PkiSettings";
import { RobSettings } from "@/components/RobSettings";
import { KevSettings } from "@/components/KevSettings";
import { MarketplaceSettings } from "@/components/MarketplaceSettings";
import { FedrampRulesSettings } from "@/components/FedrampRulesSettings";
import { ReadinessSettings } from "@/components/ReadinessSettings";
import { RemediationSettings } from "@/components/RemediationSettings";
import { ApiSettings } from "@/components/ApiSettings";
import { ModuleSettings } from "@/components/ModuleSettings";

export const metadata = { title: "Settings & data" };

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const admin = await requireAdminPage();
  const sp = await searchParams;
  const back = "/admin/settings";
  const mode = networkMode();
  const metas = catalogMetas();
  const zt = ztData();
  return (
    <>
      <div className="head"><div><h1>Settings &amp; reference data</h1></div></div>
      <Flash sp={sp} />
      <form action={saveSettings} className="card">
        <Back to={back} />
        <h2>Installation</h2>
        <div className="row">
          <label className="f">Organization name<input name="org_name" defaultValue={getSetting("org_name")} /></label>
          <label className="f">Classification / handling banner (optional)<input name="classification_banner" defaultValue={getSetting("classification_banner")} placeholder="e.g. CUI" /></label>
        </div>
        <fieldset style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "10px 14px", marginBottom: 12 }}>
          <legend className="small" style={{ fontWeight: 700 }}>Network environment</legend>
          <label className="chk"><input type="radio" name="network_mode" value="airgapped" defaultChecked={mode === "airgapped"} /> <span><b>Air-gapped / disconnected.</b> The server makes no outbound connections, except to the mail relay, single sign-on IdP, eMASS API and syslog server if those are set up. Reference data updates are imported as files.</span></label>
          <label className="chk"><input type="radio" name="network_mode" value="connected" defaultChecked={mode === "connected"} /> <span><b>Connected.</b> Administrators may pull NIST catalog updates from the allow-listed hosts below.</span></label>
          <label className="f">Allowed outbound hosts (connected mode only)<input name="allowed_hosts" defaultValue={getSetting("allowed_hosts") ?? "raw.githubusercontent.com"} /></label>
          {(() => {
            const needs = outboundNeeds();
            if (!needs.length) return null;
            const missing = needs.filter((n) => !n.allowed).length;
            return (
              <details open={missing > 0} style={{ marginTop: 4 }}>
                <summary className="small">Hosts this configuration needs: {missing ? <Chip v={`${missing} not on the list`} tone="warn" /> : <Chip v="all on the list" tone="ok" />}</summary>
                <div className="tx" style={{ marginTop: 6 }}><table className="small">
                  <thead><tr><th scope="col">Host</th><th scope="col">Needed for</th><th scope="col">On the list</th></tr></thead>
                  <tbody>{needs.map((n) => (
                    <tr key={n.host}><td className="mono">{n.host}</td><td>{n.why.join("; ")}{n.refused && <div className="mut">Refused recently.</div>}</td><td>{n.allowed ? <Chip v="Yes" tone="ok" /> : <Chip v="No" tone="warn" />}</td></tr>
                  ))}</tbody>
                </table></div>
                <p className="small mut" style={{ marginTop: 4 }}>From what&apos;s turned on, the trusted CAs&apos; and kept certificates&apos; CRL and OCSP addresses, addresses in enabled connectors&apos; settings and ServiceNow pulls, and hosts refused recently. Users&apos; own certificates may name other OCSP responders.</p>
              </details>
            );
          })()}
        </fieldset>
        <button className="pri">Save settings</button>
      </form>

      <ModuleSettings back={back} />
      <SsoSettings back={back} />
      <LdapSettings back={back} />
      <MfaSettings back={back} />
      <SessionSettings back={back} me={admin.id} />
      <BannerSettings back={back} />
      <SodSettings back={back} />
      <RobSettings back={back} />
      <ReadinessSettings back={back} />
      <RemediationSettings back={back} />
      <ApiSettings back={back} />
      <IncidentSettings back={back} />
      <ProhibitedSettings back={back} />

      <ReminderSettings back={back} adminEmail={admin.email} />

      <EmassSettings back={back} />
      <AiSettings back={back} />

      <IavmSettings back={back} />
      <KevSettings back={back} />
      <MarketplaceSettings back={back} />
      <FedrampRulesSettings back={back} />

      <BackupSettings back={back} />
      <SyslogSettings back={back} />

      <PkiSettings back={back} />

      <div className="card">
        <h2>NIST SP 800-53 catalogs</h2>
        <table className="small"><thead className="sr-only"><tr><th scope="col">Revision</th><th scope="col">Title</th><th scope="col">Version</th><th scope="col">Source</th><th scope="col">Loaded</th></tr></thead><tbody>{metas.map((m) => <tr key={m.rev}><td><Chip v={m.rev === "rev5" ? "Rev. 5" : "Rev. 4"} tone="info" /></td><td>{m.title}</td><td>v{m.version}</td><td>{m.source}</td><td>{m.loaded_at}</td></tr>)}</tbody></table>
        <div className="grid g2" style={{ marginTop: 12 }}>
          <form action={importCatalog}>
            <Back to={back} />
            <h3>Import from file (works air-gapped)</h3>
            <p className="small mut">OSCAL catalog JSON, for example <span className="mono">NIST_SP-800-53_rev5_catalog.json</span>. Existing controls are updated in place; system data is kept.</p>
            <div className="row">
              <input type="file" name="file" aria-label="NIST SP 800-53 OSCAL catalog file (.json)" accept=".json" required />
              <KeyedSelect name="rev" aria-label="Catalog revision" defaultValue="" className="auto" style={{ width: 160 }}><option value="">Detect revision</option><option value="rev5">Rev. 5</option><option value="rev4">Rev. 4</option></KeyedSelect>
              <button className="auto">Import</button>
            </div>
          </form>
          <form action={updateCatalogOnline}>
            <Back to={back} />
            <h3>Update from NIST</h3>
            {mode === "connected" ? (
              <><p className="small mut">Downloads the latest catalog from usnistgov/oscal-content on GitHub.</p>
                <div className="actions"><button name="rev" value="rev5">Update Rev. 5</button><button name="rev" value="rev4">Update Rev. 4</button></div></>
            ) : <p className="small mut">Unavailable in air-gapped mode. Import the file instead.</p>}
          </form>
        </div>
      </div>

      <div className="card">
        <h2>DISA CCI list</h2>
        <p className="small">In use: <b>{cciIsOverride() ? "uploaded list" : "bundled list"}</b> · version {cciMap().version} · {Object.keys(cciMap().items).length} CCIs. Maps STIG rules to SP 800-53 Rev. 4 and Rev. 5 controls.</p>
        <form action={installCci} className="row">
          <Back to={back} />
          <label className="f" style={{ flex: 3 }}>Install a newer U_CCI_List.xml (from the DISA CCI list ZIP)<input type="file" name="file" accept=".xml" required /></label>
          <button className="auto" style={{ marginBottom: 10 }}>Install</button>
        </form>
      </div>

      <div className="card">
        <h2>Zero Trust dataset</h2>
        <p className="small">In use: <b>{ztSourceIsOverride() ? "uploaded dataset" : "bundled dataset"}</b> · version {zt.version}, built {zt.built} · {zt.acts.length} activities · {Object.keys(zt.ctrls).length} controls · {Object.keys(zt.nss).length} CNSSI 1253 entries</p>
        <form action={installZt} className="row">
          <Back to={back} />
          <label className="f" style={{ flex: 3 }}>Replace with a ZT Control Compliance Mapper .html or its dataset .json<input type="file" name="file" accept=".html,.htm,.json" required /></label>
          <button className="auto" style={{ marginBottom: 10 }}>Install</button>
        </form>
        {ztSourceIsOverride() && <form action={installZt}><Back to={back} /><Hidden name="op" value="reset" /><button className="sm">Revert to bundled dataset</button></form>}
      </div>
    </>
  );
}
