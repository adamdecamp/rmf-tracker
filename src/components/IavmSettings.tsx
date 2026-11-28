import { iavmStatus } from "@/lib/iavm";
import { importIavmNotices } from "@/app/actions";
import { Back, Hidden } from "@/components/ui";

export function IavmSettings({ back }: { back: string }) {
  const st = iavmStatus();
  return (
    <div className="card">
      <h2>IAVM notices</h2>
      <p className="small">Load the DISA IAVM notice list (IAVA, IAVB, IAVT) exported from your IAVM source, as CSV or Excel with an IAV number column and a compliance date column. Scan findings that cite a notice then fall due on its compliance date when that is earlier than the CAT remediation window, so the list never loosens local policy. It appears on each system&apos;s Scans tab, in SI-2 results, in POA&amp;M items created from scans, and in the scan CSV export.</p>
      <p className="small">{st.n ? <>{st.n} notice(s) loaded{st.latest ? `, newest released ${st.latest}` : ""}; last import {st.imported?.slice(0, 16)} UTC from {st.source}.</> : <span className="mut">No notices loaded: due dates come from the CAT windows.</span>}</p>
      <form action={importIavmNotices} className="row">
        <Back to={back} />
        <input type="file" name="file" aria-label="IAVM notice list (.csv or .xlsx)" accept=".csv,.tsv,.txt,.xlsx" required className="auto" />
        <button className="auto">Import notices</button>
      </form>
      {st.n > 0 && <form action={importIavmNotices} style={{ marginTop: 8 }}><Back to={back} /><Hidden name="op" value="clear" /><button className="sm danger">Clear all notices</button></form>}
    </div>
  );
}
