import { mktStatus, mktAutoState } from "@/lib/fedramp-mkt";
import { networkMode } from "@/lib/network";
import { marketplaceAction } from "@/app/actions";
import { Back, Hidden } from "@/components/ui";

/** FedRAMP Marketplace data: the certification status of cloud service offerings, for checking systems' cloud providers. */
export function MarketplaceSettings({ back }: { back: string }) {
  const st = mktStatus();
  const online = networkMode() === "connected";
  return (
    <div className="card" id="marketplace">
      <h2>FedRAMP Marketplace data</h2>
      <p className="small">Load the Marketplace&apos;s <span className="mono">data.json</span> from FedRAMP&apos;s marketplace-fedramp-gov-data repository. Each system&apos;s cloud providers with a FedRAMP package ID are then checked against it (Implement → Cloud provider inheritance): whether the offering is FedRAMP Authorized and at what impact level. FedRAMP labels this file its legacy certification data.</p>
      <p className="small">{st.n ? <>{st.n} offerings loaded{st.lastChange ? `, Marketplace data of ${st.lastChange.slice(0, 10)}` : ""}; imported {st.imported?.slice(0, 16)} UTC from {st.source}.</> : <span className="mut">No Marketplace data loaded.</span>}</p>
      <form action={marketplaceAction} className="row">
        <Back to={`${back}#marketplace`} /><Hidden name="op" value="upload" />
        <input type="file" name="file" aria-label="FedRAMP Marketplace data.json" accept=".json" required className="auto" />
        <button className="auto">Import data.json</button>
      </form>
      <div className="actions" style={{ marginTop: 8 }}>
        {online && <form action={marketplaceAction}><Back to={`${back}#marketplace`} /><Hidden name="op" value="download" /><button className="sm">Download the latest from GitHub</button></form>}
        {st.n > 0 && <form action={marketplaceAction}><Back to={`${back}#marketplace`} /><Hidden name="op" value="clear" /><button className="sm danger">Clear data</button></form>}
      </div>
      {online && (() => { const au = mktAutoState(); return (
        <form action={marketplaceAction} style={{ marginTop: 8 }}>
          <Back to={`${back}#marketplace`} /><Hidden name="op" value="auto" />
          <label className="chk"><input type="checkbox" name="mkt_auto" defaultChecked={au.enabled} /> Download it daily (raw.githubusercontent.com must be on the outbound allow list)</label>
          <button className="sm">Save</button>
          {au.result && <p className="small mut" style={{ marginTop: 4 }}>Last scheduled download: {au.result}</p>}
        </form>
      ); })()}
      {!online && <p className="small mut">Air-gapped: download data.json from github.com/FedRAMP/marketplace-fedramp-gov-data on a connected machine and import it here.</p>}
    </div>
  );
}
