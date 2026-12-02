import { all } from "@/lib/db";
import { postureViewers } from "@/lib/posture-report";
import { postureViewerAction } from "@/app/actions";
import { Back, Hidden, KeyedSelect } from "@/components/ui";

/** Who besides administrators may see reported posture, such as a CISO or authorizing official at headquarters. */
export function PostureViewers({ back }: { back: string }) {
  const viewers = postureViewers(), ids = new Set(viewers.map((v) => v.id));
  const candidates = all<{ id: number; display_name: string; username: string }>("SELECT id, display_name, username FROM users WHERE active = 1 AND is_admin = 0 ORDER BY display_name").filter((x) => !ids.has(x.id));
  const to = `${back}#viewers`;
  return (
    <section className="card" id="viewers" aria-labelledby="h-viewers">
      <h2 id="h-viewers">Who can see reported posture</h2>
      <p className="small">Administrators, and the people named here, such as the CISO or an authorizing official. Viewers see the reports, each report&apos;s page and the CSV; importing, removing reports and reporting sources stay with administrators.</p>
      {viewers.length > 0 && <ul className="small" style={{ paddingLeft: 18 }}>{viewers.map((v) => (
        <li key={v.id}>{v.display_name} <span className="mut">({v.username}{v.active ? "" : ", disabled"})</span>{" "}
          <form action={postureViewerAction} style={{ display: "inline" }}><Back to={to} /><Hidden name="op" value="remove" /><Hidden name="user_id" value={v.id} /><button className="sm" aria-label={`Stop ${v.display_name} seeing reported posture`}>Remove</button></form></li>))}</ul>}
      {candidates.length > 0 && (
        <form action={postureViewerAction} className="row" style={{ alignItems: "flex-end" }}>
          <Back to={to} /><Hidden name="op" value="add" />
          <label className="f">Person<KeyedSelect name="user_id" defaultValue=""><option value="">Choose…</option>{candidates.map((c) => <option key={c.id} value={c.id}>{c.display_name} ({c.username})</option>)}</KeyedSelect></label>
          <button className="sm" style={{ marginBottom: 10 }}>Add viewer</button>
        </form>)}
    </section>
  );
}
