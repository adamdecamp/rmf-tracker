import { syslogConfig, syslogState, syslogBacklog, syslogCursor, FACILITIES, DEFAULT_PORT } from "@/lib/syslog";
import { saveSyslogSettings, syslogTestMessage, syslogSendNow } from "@/app/actions";
import { Back, Chip, KeyedSelect } from "@/components/ui";

export function SyslogSettings({ back }: { back: string }) {
  const c = syslogConfig();
  const st = syslogState();
  const backlog = c.enabled ? syslogBacklog() : 0;
  return (
    <div className="card" id="syslog">
      <h2>Audit forwarding (syslog / SIEM)</h2>
      <p className="small">Sends every audit entry, in order, to a central syslog server or SIEM such as Splunk, Elastic, ArcSight or a Graylog collector (AU-4(1), AU-6(4), AU-9(2)). Entries go out within a second or so of being written. If the server cannot be reached, nothing is skipped: the backlog is sent once it is back, the outage is written to the audit log, and administrators with an email address are told by email if mail is set up (AU-5).</p>
      {c.enabled && (
        <p className="small">
          Status: {!st ? <Chip v="Waiting" tone="warn" /> : st.ok ? <Chip v="Delivering" tone="ok" /> : <Chip v="Failing" tone="bad" />}{" "}
          {st && <>{st.ok ? `Last delivery ${st.at.slice(0, 19).replace("T", " ")} UTC: ${st.message}` : <>Failing since {st.failingSince?.slice(0, 19).replace("T", " ")} UTC: <span className="mono">{st.message}</span>{st.alerted ? " Administrators were emailed." : ""}</>}{" "}</>}
          Sent through entry {syslogCursor()}; {backlog} waiting.
        </p>
      )}
      <form action={saveSyslogSettings}>
        <Back to={back} />
        <label className="chk"><input type="checkbox" name="syslog_enabled" defaultChecked={c.enabled} /> <span>Forward the audit log</span></label>
        <div className="grid g3" style={{ gap: 10 }}>
          <label className="f">Syslog server<input name="syslog_host" defaultValue={c.host} placeholder="siem.example.mil" /></label>
          <label className="f">Transport<KeyedSelect name="syslog_transport" defaultValue={c.transport}>
            <option value="tls">TLS (RFC 5425), recommended</option><option value="tcp">TCP (RFC 6587)</option><option value="udp">UDP (RFC 5426), no delivery confirmation</option>
          </KeyedSelect></label>
          <label className="f">Port<input name="syslog_port" type="number" min={1} max={65535} defaultValue={c.host ? c.port : ""} placeholder={`${DEFAULT_PORT.tls} for TLS, ${DEFAULT_PORT.tcp} for TCP/UDP`} /></label>
          <label className="f">Format<KeyedSelect name="syslog_format" defaultValue={c.format}>
            <option value="rfc5424">RFC 5424 with structured data</option><option value="cef">CEF (ArcSight Common Event Format)</option>
          </KeyedSelect></label>
          <label className="f">Facility<KeyedSelect name="syslog_facility" defaultValue={c.facility}>{FACILITIES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</KeyedSelect></label>
        </div>
        <label className="f">CA certificate for TLS (PEM, optional)<textarea name="syslog_ca" rows={3} defaultValue={c.ca} placeholder="Blank trusts the server's operating system CA store. Paste the DoD root or your collector's CA here otherwise." className="mono small" /></label>
        <label className="chk"><input type="checkbox" name="syslog_send_existing" /> <span>When the destination changes, also send the entries already in the log (otherwise forwarding starts from now)</span></label>
        <p className="small mut">The server&apos;s certificate is always verified, with TLS 1.2 or later. For mutual TLS, set RMF_SYSLOG_CERT and RMF_SYSLOG_KEY (file paths, and RMF_SYSLOG_KEY_PASSPHRASE if the key is encrypted) in the server environment{c.clientCert ? <>: <Chip v="Client certificate set" tone="ok" /></> : "."} In air-gapped mode the collector must be on the local network; no other outbound access is opened.</p>
        <button className="sm">Save forwarding settings</button>
      </form>
      {c.host && (
        <div className="actions" style={{ marginTop: 10 }}>
          <form action={syslogTestMessage}><Back to={back} /><button className="sm">Send a test message</button></form>
          {c.enabled && backlog > 0 && <form action={syslogSendNow}><Back to={back} /><button className="sm">Send the {backlog} waiting now</button></form>}
        </div>
      )}
    </div>
  );
}
