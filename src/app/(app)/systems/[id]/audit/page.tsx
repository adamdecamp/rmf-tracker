import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";

export const metadata = { title: "History" };

export default async function History({ params }: { params: Promise<{ id: string }> }) {
  const { sys } = await loadSystem(params);
  const rows = all<{ id: number; at: string; username: string; action: string; entity: string | null; entity_id: string | null; details: string | null }>("SELECT * FROM audit_log WHERE system_id = ? ORDER BY id DESC LIMIT 1000", sys.id);
  return (
    <div className="card tight">
      <h2>Change history (AU-2, AU-3)</h2>
      <div className="tw"><table>
        <thead><tr><th scope="col">When (UTC)</th><th scope="col">User</th><th scope="col">Action</th><th scope="col">Object</th><th scope="col">Details</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}><td className="small nowrap">{r.at}</td><td>{r.username}</td><td>{r.action}</td><td className="small mono">{r.entity}{r.entity_id ? ` ${r.entity_id}` : ""}</td><td className="small mono" style={{ maxWidth: 420, overflowWrap: "anywhere" }}>{r.details}</td></tr>)}</tbody>
      </table></div>
    </div>
  );
}
