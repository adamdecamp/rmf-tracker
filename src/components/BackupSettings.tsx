import { backupSettings, listBackups, encryption, DEFAULT_BACKUP_DIR } from "@/lib/backup";
import { FREQUENCIES } from "@/lib/reminder-core";
import { saveBackupSettings, backupNow } from "@/app/actions";
import { Back, Chip, KeyedSelect } from "@/components/ui";

export function BackupSettings({ back }: { back: string }) {
  const c = backupSettings();
  const list = listBackups(c.dir).slice(0, 10);
  const ok = c.lastResult?.startsWith("OK");
  const enc = encryption();
  return (
    <div className="card">
      <h2>Backups</h2>
      <p className="small">A backup holds a consistent snapshot of the database (taken with SQLite&apos;s VACUUM INTO, safe while the app runs), every evidence artifact, the CAC/PIV trust store and CRLs, and any installed CCI or Zero Trust datasets, with a manifest and SHA-256 sums. It contains everything in RAMP: mark and store it at the highest sensitivity of the systems inside. Restore with <span className="mono">pnpm restore &lt;backup folder, .zip or .rmfbak&gt;</span> while the server is stopped; see the README.</p>
      <p className="small">
        Encryption (CP-9(8)): {enc.on ? <><Chip v="On" tone="ok" /> Backups are sealed with AES-256-GCM under a key derived from RMF_BACKUP_PASSPHRASE (scrypt). Keep the passphrase somewhere other than the server: without it a backup cannot be restored.</>
          : enc.problem ? <><Chip v="Not usable" tone="bad" /> RMF_BACKUP_PASSPHRASE is set, but {enc.problem.toLowerCase()} Backups will fail until it is fixed.</>
          : <><Chip v="Off" tone="warn" /> Backups are not encrypted. Set RMF_BACKUP_PASSPHRASE (15 characters or more) in the server environment and restart to encrypt them.</>}
      </p>
      <div className="actions" style={{ marginBottom: 10 }}>
        <a className="btn pri" href="/api/admin/backup">Download a backup now ({enc.on ? "encrypted .rmfbak" : ".zip"})</a>
        <form action={backupNow}><Back to={back} /><button>Back up to the server folder now</button></form>
      </div>
      <form action={saveBackupSettings}>
        <Back to={back} />
        <div className="grid g3" style={{ gap: 10 }}>
          <label className="f">Server folder for backups<input name="backup_dir" defaultValue={c.dir === DEFAULT_BACKUP_DIR ? "" : c.dir} placeholder={DEFAULT_BACKUP_DIR} /></label>
          <label className="f">Scheduled backups<KeyedSelect name="backup_frequency" defaultValue={c.frequency}>{FREQUENCIES.map((f) => <option key={f} value={f}>{f === "Weekly" ? "Weekly (Mondays)" : f}</option>)}</KeyedSelect></label>
          <label className="f">After this hour (server time)<input name="backup_hour" type="number" min={0} max={23} defaultValue={c.hour} /></label>
          <label className="f">Keep the newest<input name="backup_keep" type="number" min={1} max={365} defaultValue={c.keep} /></label>
        </div>
        <p className="small mut">Blank uses {DEFAULT_BACKUP_DIR}, on the same disk as the data. Point it at another disk or a mounted share so a disk failure does not take the backups with it, and copy backups off the server regularly (CP-9).</p>
        <button className="sm">Save backup settings</button>
      </form>
      <p className="small" style={{ marginTop: 10 }}>Last result: {c.lastResult ? <><Chip v={ok ? "OK" : "Failed"} tone={ok ? "ok" : "bad"} /> {c.lastResult.replace(/^(OK|FAILED) /, "")}</> : <span className="mut">no backup run yet</span>}</p>
      {list.length > 0 && (
        <table className="small"><thead><tr><th scope="col">Backup</th><th scope="col">Created (UTC)</th><th scope="col" className="num">Files</th><th scope="col" className="num">Size</th><th scope="col">Schema</th></tr></thead>
          <tbody>{list.map((b) => <tr key={b.name}><td className="mono">{b.name}{b.encrypted && <> <Chip v="Encrypted" tone="ok" /></>}</td><td>{b.created?.slice(0, 16).replace("T", " ") ?? "?"}</td><td className="num">{b.files}</td><td className="num">{(b.bytes / 1048576).toFixed(1)} MB</td><td>{b.schema ?? "?"}</td></tr>)}</tbody></table>
      )}
    </div>
  );
}
