import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { libControls, awaitingReview } from "@/lib/profiles";
import { libControlAction } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, KeyedSelect } from "@/components/ui";
import { MappingReview } from "@/components/MappingReview";

export const metadata = { title: "Control library" };

export default async function ControlLibrary({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const list = libControls(), waiting = awaitingReview();
  const users = all<{ id: number; display_name: string }>("SELECT id, display_name FROM users WHERE active = 1 ORDER BY display_name");
  const back = "/control-library";
  return (
    <>
      <div className="head"><div><h1>Control library</h1><div className="sub">Your organization's internal controls, written once and mapped to the requirements of each <Link href="/frameworks/profiles">framework profile</Link> they address. <Link href="/control-library/matrix">Coverage matrix</Link> · <Link href="/evidence-library">Evidence library</Link></div></div></div>
      <Flash sp={sp} />
      {waiting.length > 0 && (
        <div className="card">
          <h2>Mappings awaiting review <span className="small mut" style={{ fontWeight: 400 }}>{waiting.length}</span></h2>
          <p className="small mut" style={{ marginTop: 0 }}>A mapping counts toward coverage only after someone other than its author accepts it.</p>
          <ul className="small" style={{ paddingLeft: 18 }}>{waiting.slice(0, 50).map((m) => (
            <li key={m.id}><Link href={`/control-library/${m.control_id}`}>{m.control_ref}</Link> → {m.profile} {m.edition} <b className="mono">{m.req_ref}</b> ({m.relation}, {m.confidence} confidence) proposed by {m.creator ?? "?"}{u.is_admin && <MappingReview id={m.id} back={back} label={`${m.control_ref} to ${m.req_ref}`} />}</li>
          ))}</ul>
        </div>
      )}
      <div className="card tight"><div className="tw"><table>
        <thead><tr><th scope="col">Control</th><th scope="col">Owner</th><th scope="col" className="num">Mappings</th><th scope="col">Status</th></tr></thead>
        <tbody>{list.length === 0 ? <tr><td colSpan={4} className="small mut">No library controls yet.</td></tr> : list.map((c) => (
          <tr key={c.id} className={c.status === "Retired" ? "dim" : undefined}><td><Link href={`/control-library/${c.id}`}><b className="mono">{c.ref}</b> {c.title}</Link></td><td className="small">{c.owner ?? <span className="mut">None</span>}</td><td className="num">{c.mappings}</td><td><Chip v={c.status} tone={c.status === "Active" ? "ok" : ""} /></td></tr>
        ))}</tbody>
      </table></div></div>
      {u.is_admin && (
        <form action={libControlAction} className="card">
          <Back to={back} /><Hidden name="op" value="save" />
          <h2>Add a control</h2>
          <div className="grid g3" style={{ gap: 10 }}>
            <Field label="Control ID" hint="Your own numbering, such as AC-ORG-01"><input name="ref" required maxLength={40} /></Field>
            <Field label="Title"><input name="title" required maxLength={300} /></Field>
            <Field label="Owner"><KeyedSelect name="owner_id" defaultValue=""><option value="">None</option>{users.map((x) => <option key={x.id} value={x.id}>{x.display_name}</option>)}</KeyedSelect></Field>
          </div>
          <Field label="Control statement" hint="What the organization does"><textarea name="statement" rows={3} maxLength={8000} /></Field>
          <button className="pri">Add control</button>
        </form>
      )}
    </>
  );
}
