import { kevStatus, kevAutoState } from "@/lib/kev";
import { networkMode } from "@/lib/network";
import { kevAction } from "@/app/actions";
import { Back, Hidden } from "@/components/ui";

/** CISA Known Exploited Vulnerabilities catalog (BOD 22-01). */
export function KevSettings({ back }: { back: string }) {
  const st = kevStatus();
  const online = networkMode() === "connected";
  return (
    <div className="card" id="kev">
      <h2>CISA Known Exploited Vulnerabilities</h2>
      <p className="small">Load CISA&apos;s KEV catalog (the JSON feed or CSV). Scan findings whose CVEs are in it are marked, and fall due on the KEV due date when that is earlier than their CAT window or IAVM date, following BOD 22-01. Overdue KEVs are flagged on the Scans tab, the ConMon report and the portfolio.</p>
      <p className="small">{st.n ? <>{st.n} entries loaded, catalog {st.version}{st.released ? ` released ${st.released}` : ""}; imported {st.imported?.slice(0, 16)} UTC from {st.source}.</> : <span className="mut">No catalog loaded.</span>}</p>
      <form action={kevAction} className="row">
        <Back to={`${back}#kev`} /><Hidden name="op" value="upload" />
        <input type="file" name="file" aria-label="CISA KEV catalog (.json or .csv)" accept=".json,.csv" required className="auto" />
        <button className="auto">Import catalog</button>
      </form>
      <div className="actions" style={{ marginTop: 8 }}>
        {online && <form action={kevAction}><Back to={`${back}#kev`} /><Hidden name="op" value="download" /><button className="sm">Download the latest from CISA</button></form>}
        {st.n > 0 && <form action={kevAction}><Back to={`${back}#kev`} /><Hidden name="op" value="clear" /><button className="sm danger">Clear catalog</button></form>}
      </div>
      {online && (() => { const au = kevAutoState(); return (
        <form action={kevAction} style={{ marginTop: 8 }}>
          <Back to={`${back}#kev`} /><Hidden name="op" value="auto" />
          <label className="chk"><input type="checkbox" name="kev_auto" defaultChecked={au.enabled} /> Download it from CISA daily (www.cisa.gov must be on the outbound allow list)</label>
          <button className="sm">Save</button>
          {au.result && <p className="small mut" style={{ marginTop: 4 }}>Last scheduled download: {au.result}</p>}
        </form>
      ); })()}
      {!online && <p className="small mut">Air-gapped: download known_exploited_vulnerabilities.json from cisa.gov on a connected machine and import it here.</p>}
    </div>
  );
}
