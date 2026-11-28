import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { bareId } from "@/lib/rev";
import { uploadArtifact, deleteArtifact } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Select, fmtDate } from "@/components/ui";

export const metadata = { title: "Artifacts" };

const CATS = ["Evidence", "Policy", "Procedure", "System Security Plan", "Privacy Plan", "Contingency Plan", "Incident Response Plan", "Configuration Management Plan", "Assessment", "Scan Results", "STIG Checklist", "Network Diagram", "Data Flow Diagram", "Interconnection Agreement", "Authorization Letter", "POA&M Evidence", "Other"];

export default async function Artifacts({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can, edit } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/artifacts`;
  const rows = all<{ id: number; title: string; category: string; filename: string; size: number; sha256: string; uploaded_at: string; expires_at: string | null; control_id: string | null; poam_id: number | null; assessment_id: number | null; who: string }>(
    "SELECT a.*, u.display_name who FROM artifacts a LEFT JOIN users u ON u.id = a.uploaded_by WHERE a.system_id = ? ORDER BY a.category, a.id DESC", sys.id);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <Flash sp={sp} />
      {(edit || can(["SCA"])) && (
        <form action={uploadArtifact} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <h2>Upload artifacts</h2>
          <div className="row">
            <label className="f" style={{ flex: 2 }}>Files<input type="file" name="file" multiple required /></label>
            <label className="f" style={{ flex: 2 }}>Title (optional, single file)<input name="title" /></label>
            <label className="f">Category<Select name="category" required value="Evidence" options={CATS} /></label>
            <label className="f">Related control<input name="control_id" placeholder="AC-2" /></label>
            <label className="f">Review / expiry date<input type="date" name="expires_at" /></label>
            <button className="auto" style={{ marginBottom: 10 }}>Upload</button>
          </div>
          <p className="small mut">Stored on this server under the data directory with a SHA-256 hash. 50 MB per file; Office, PDF, images, text, CSV/JSON/XML, ZIP, .nessus and STIG .ckl/.cklb.</p>
        </form>
      )}
      <div className="card tight">
        <h2>{rows.length} artifacts</h2>
        <div className="tw"><table>
          <thead><tr><th>Title</th><th>Category</th><th>Linked to</th><th>Size</th><th>Uploaded</th><th>Review by</th><th>SHA-256</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{rows.map((a) => (
            <tr key={a.id}>
              <td><a href={`/api/artifacts/${a.id}`}>{a.title}</a><div className="small mut">{a.filename}</div></td>
              <td className="small">{a.category}</td>
              <td className="small">{a.control_id && <Link href={`/systems/${sys.id}/controls/${a.control_id}`} className="mono">{bareId(a.control_id).toUpperCase()}</Link>} {a.poam_id && <Link href={`/systems/${sys.id}/poam/${a.poam_id}`}>POA&amp;M #{a.poam_id}</Link>} {a.assessment_id && <Link href={`/systems/${sys.id}/assess/${a.assessment_id}`}>Assessment #{a.assessment_id}</Link>}</td>
              <td className="small num">{(a.size / 1024).toFixed(0)} KB</td>
              <td className="small">{fmtDate(a.uploaded_at)}<div className="mut">{a.who}</div></td>
              <td className="small">{a.expires_at ? <Chip v={a.expires_at} tone={a.expires_at < today ? "bad" : ""} /> : "—"}</td>
              <td className="mono small" title={a.sha256}>{a.sha256.slice(0, 12)}…</td>
              <td>{can(["ISSM", "ISSO", "SO"]) && <form action={deleteArtifact}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="artifact_id" value={a.id} /><button className="sm danger" aria-label={`Delete ${a.title}`}>Delete</button></form>}</td>
            </tr>
          ))}</tbody>
        </table></div>
        {!rows.length && <div className="empty">No artifacts uploaded.</div>}
      </div>
    </>
  );
}
