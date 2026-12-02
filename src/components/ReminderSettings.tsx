import { reminderSettings, smtpConfig, smtpPasswordSet, previewDigests, reminderLog, FREQUENCIES } from "@/lib/reminders";
import { networkMode } from "@/lib/network";
import { saveReminderSettings, testReminderEmail, runRemindersNow } from "@/app/actions";
import { Back, Chip, KeyedSelect } from "@/components/ui";

const LOG_TONE: Record<string, string> = { Sent: "ok", Failed: "bad", "Nothing due": "" };

export function ReminderSettings({ back, adminEmail }: { back: string; adminEmail: string | null }) {
  const r = reminderSettings();
  const smtp = smtpConfig();
  const digests = previewDigests();
  const log = reminderLog(15);
  const ready = !!smtp.host && !!smtp.from;
  return (
    <div className="card">
      <h2>Email reminders</h2>
      <p className="small">Sends each user one digest of what needs attention on the systems where they hold a role: authorizations near or past expiry, POA&amp;M items due or late, approvals waiting at their stage, PIA reviews, interconnection agreements that are missing, expiring or overdue for review, and security tool items: failing or stale connectors, known exploited vulnerabilities due or past due, new CAT I findings, high or critical alerts left untriaged, and hosts missing from the inventory. Users without an email address, or who turned reminders off on their account page, get nothing.</p>
      {networkMode() === "airgapped" && <p className="small mut">Air-gapped mode: the server connects only to the mail relay set here, which should be inside the enclave.</p>}
      <form action={saveReminderSettings}>
        <Back to={back} />
        <div className="grid g3" style={{ gap: 10 }}>
          <label className="f">SMTP server<input name="smtp_host" defaultValue={smtp.host} placeholder="smtp.example.mil" /></label>
          <label className="f">Port<input name="smtp_port" type="number" min={1} max={65535} defaultValue={smtp.port} /></label>
          <label className="f">Security<KeyedSelect name="smtp_security" defaultValue={smtp.security}><option value="starttls">STARTTLS (usually 587 or 25)</option><option value="tls">TLS (usually 465)</option><option value="none">None (local relay only)</option></KeyedSelect></label>
          <label className="f">From address<input name="smtp_from" defaultValue={smtp.from} placeholder="ramp@example.mil" /></label>
          <label className="f">Username (optional)<input name="smtp_user" defaultValue={smtp.user ?? ""} autoComplete="off" /></label>
          <div className="small" style={{ paddingTop: 20 }}>Password: {smtpPasswordSet() ? <Chip v="Set from RMF_SMTP_PASSWORD" tone="ok" /> : <span className="mut">set the RMF_SMTP_PASSWORD environment variable if the relay needs one. It is never stored in the database.</span>}</div>
        </div>
        <label className="chk"><input type="checkbox" name="smtp_verify" defaultChecked={smtp.verifyTls !== false} /> Verify the server&apos;s TLS certificate (add DoD roots with NODE_EXTRA_CA_CERTS)</label>
        <div className="grid g3" style={{ gap: 10 }}>
          <label className="f">Send digests<KeyedSelect name="reminders_frequency" defaultValue={r.frequency}>{FREQUENCIES.map((f) => <option key={f} value={f}>{f === "Weekly" ? "Weekly (Mondays)" : f}</option>)}</KeyedSelect></label>
          <label className="f">After this hour (server time)<input name="reminders_hour" type="number" min={0} max={23} defaultValue={r.hour} /></label>
          <label className="f">Link address for emails<input name="app_base_url" defaultValue={r.baseUrl} placeholder="https://rmf.example.mil" /></label>
          <label className="f">Warn about ATO expiry this many days ahead<input name="reminders_ato_days" type="number" min={1} max={730} defaultValue={r.atoLeadDays} /></label>
          <label className="f">Warn about POA&amp;M due dates this many days ahead<input name="reminders_poam_days" type="number" min={0} max={180} defaultValue={r.poamLeadDays} /></label>
          <div className="small mut" style={{ paddingTop: 20 }}>Last scheduled run: {r.lastRun || "never"}</div>
        </div>
        <button className="pri">Save reminder settings</button>
      </form>

      <div className="grid g2" style={{ marginTop: 14 }}>
        <div>
          <h3>Test and send</h3>
          <form action={testReminderEmail} className="row">
            <Back to={back} />
            <input name="to" type="email" aria-label="Send a test email to" defaultValue={adminEmail ?? ""} placeholder="you@example.mil" />
            <button className="auto" disabled={!ready}>Send test email</button>
          </form>
          <form action={runRemindersNow} style={{ marginTop: 8 }}>
            <Back to={back} />
            <button disabled={!ready || !digests.length}>Send reminders now ({digests.length} user{digests.length === 1 ? "" : "s"})</button>
          </form>
          {!ready && <p className="small mut">Set the SMTP server and From address to send.</p>}
        </div>
        <div>
          <h3>Who would get a digest now</h3>
          {digests.length ? (
            <table className="small"><thead className="sr-only"><tr><th scope="col">User</th><th scope="col">Email</th><th scope="col">Items</th></tr></thead><tbody>{digests.map((d) => (
              <tr key={d.user_id}><td>{d.name}</td><td className="mut">{d.email}</td><td title={d.items.map((i) => `${i.system}: [${i.urgency}] ${i.title}`).join("\n")}>{d.items.length} item(s){d.items.some((i) => i.urgency === "Overdue") && <> · <span style={{ color: "var(--bad)" }}>{d.items.filter((i) => i.urgency === "Overdue").length} overdue</span></>}</td></tr>
            ))}</tbody></table>
          ) : <p className="small mut">No one: nothing is due, or no user with a role has an email address.</p>}
        </div>
      </div>

      {log.length > 0 && (
        <>
          <h3>Recent sends</h3>
          <table className="small"><thead><tr><th scope="col">When (UTC)</th><th scope="col">Trigger</th><th scope="col">To</th><th scope="col" className="num">Items</th><th scope="col">Result</th></tr></thead>
            <tbody>{log.map((l) => <tr key={l.id}><td className="nowrap">{l.run_at}</td><td>{l.trigger}</td><td>{l.email ?? "—"}</td><td className="num">{l.items}</td><td><Chip v={l.status} tone={LOG_TONE[l.status]} />{l.error && <div className="mut">{l.error}</div>}</td></tr>)}</tbody></table>
        </>
      )}
    </div>
  );
}
