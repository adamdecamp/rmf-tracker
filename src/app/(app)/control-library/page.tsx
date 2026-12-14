import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { libControls, awaitingReview } from "@/lib/profiles";
import { openCounts } from "@/lib/lib-findings";
import { libControlAction } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, KeyedSelect } from "@/components/ui";
import { PeopleList, PersonPicker } from "@/components/PersonPicker";

export const metadata = { title: "Control library" };

export default async function ControlLibrary({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const list = libControls(), allWaiting = awaitingReview(), openF = openCounts(u);
  const origins = [...new Set(allWaiting.map((m) => m.origin))].sort(), eds = [...new Map(allWaiting.map((m) => [m.profile_id, `${m.profile} ${m.edition}`])).entries()];
  const fo = origins.includes(sp.origin) ? sp.origin : "", fp = eds.some(([id]) => id === Number(sp.rp)) ? Number(sp.rp) : 0;
  const waiting = allWaiting.filter((m) => (!fo || m.origin === fo) && (!fp || m.profile_id === fp));
  const users = all<{ id: number; display_name: string; username: string }>("SELECT id, display_name, username FROM users WHERE active = 1 ORDER BY display_name");
  const back = `/control-library${fo || fp ? `?${new URLSearchParams({ ...(fo ? { origin: fo } : {}), ...(fp ? { rp: String(fp) } : {}) })}` : ""}`;
  return (
    <>
      <div className="head"><div><h1>Control library</h1><div className="sub">Your organization's internal controls, written once and mapped to the requirements of each <Link href="/frameworks/profiles">framework profile</Link> they address. <Link href="/control-library/matrix">Coverage matrix</Link> · <Link href="/control-library/suggestions">Mapping suggestions</Link> · <Link href="/evidence-library">Evidence library</Link></div></div></div>
      <Flash sp={sp} />
      {allWaiting.length > 0 && (
        <div className="card">
          <h2>Mappings awaiting review <span className="small mut" style={{ fontWeight: 400 }}>{waiting.length}{waiting.length !== allWaiting.length ? ` of ${allWaiting.length}` : ""}</span></h2>
          {(origins.length > 1 || eds.length > 1) && (
            <form method="get" className="row" style={{ gap: 8 }}>
              <label className="f">Origin<KeyedSelect name="origin" defaultValue={fo}><option value="">Any</option>{origins.map((o) => <option key={o}>{o}</option>)}</KeyedSelect></label>
              <label className="f">Profile edition<KeyedSelect name="rp" defaultValue={String(fp || "")}><option value="">Any</option>{eds.map(([id, t]) => <option key={id} value={id}>{t}</option>)}</KeyedSelect></label>
              <button className="sm auto">Filter</button>
            </form>
          )}
          <p className="small mut" style={{ marginTop: 0 }}>A mapping counts toward coverage only after someone other than its author accepts it.</p>
          <form action={libControlAction}>
            <Back to={back} /><Hidden name="op" value="bulk-review" />
            <ul className="small" style={{ paddingLeft: 0, listStyle: "none" }}>{waiting.slice(0, 200).map((m) => (
              <li key={m.id} style={{ marginBottom: 4 }}><label className="chk">{!!u.is_admin && <input type="checkbox" name="ids" value={m.id} disabled={m.created_by === u.id} />} <span><Link href={`/control-library/${m.control_id}`}>{m.control_ref}</Link> → {m.profile} {m.edition} <b className="mono">{m.req_ref}</b> ({m.relation}, {m.confidence} confidence, {m.origin.toLowerCase()}) proposed by {m.creator ?? "?"}{m.created_by === u.id ? " (yours: someone else reviews it)" : ""}{m.limitations ? <span className="mut"> · limits: {m.limitations.slice(0, 100)}</span> : null}</span></label></li>
            ))}</ul>
            {waiting.length > 200 && <p className="small mut">Showing the oldest 200.</p>}
            {!!u.is_admin && <div className="row" style={{ gap: 8 }}><label className="f">Note (needed to reject)<input name="note" maxLength={2000} /></label><button className="sm" name="review" value="Accepted">Accept selected</button><button className="sm" name="review" value="Rejected">Reject selected</button></div>}
          </form>
        </div>
      )}
      <div className="card tight"><div className="tw"><table>
        <thead><tr><th scope="col">Control</th><th scope="col">Owner</th><th scope="col" className="num">Mappings</th><th scope="col" className="num">Open findings</th><th scope="col">Status</th></tr></thead>
        <tbody>{list.length === 0 ? <tr><td colSpan={5} className="small mut">No library controls yet.</td></tr> : list.map((c) => (
          <tr key={c.id} className={c.status === "Retired" ? "dim" : undefined}><td><Link href={`/control-library/${c.id}`}><b className="mono">{c.ref}</b> {c.title}</Link></td><td className="small">{c.owner ?? <span className="mut">None</span>}</td><td className="num">{c.mappings}</td><td className="num">{openF.get(c.id) ? <Link href={`/integrations/findings?control=${c.id}`}>{openF.get(c.id)}</Link> : 0}</td><td><Chip v={c.status} tone={c.status === "Active" ? "ok" : ""} /></td></tr>
        ))}</tbody>
      </table></div></div>
      {!!u.is_admin && (
        <div className="card">
          <h2>Import from a sheet</h2>
          <p className="small mut" style={{ marginTop: 0 }}>Controls: columns Control ID and Title, with Statement and Owner (a username). Mappings: Control ID, Profile (family key), Edition, Requirement, Relationship (Full, Partial or Supporting), Rationale, Limitations (unless Full) and Confidence; the <a href="/api/control-library/mappings/csv">mappings export</a> has these columns. Any problem stops the whole file. Imported mappings start awaiting review and count only once someone else accepts them.</p>
          <form action={libControlAction} className="row" style={{ gap: 8 }}><Back to={back} /><Hidden name="op" value="import-controls" />
            <label className="f">Controls file<input type="file" name="file" required accept=".csv,.tsv,.txt,.xlsx" /></label><label className="chk"><input type="checkbox" name="check_only" defaultChecked /> <span>Check only</span></label><button className="sm auto">Import controls</button></form>
          <form action={libControlAction} className="row" style={{ gap: 8 }}><Back to={back} /><Hidden name="op" value="import-mappings" />
            <label className="f">Mappings file<input type="file" name="file" required accept=".csv,.tsv,.txt,.xlsx" /></label><label className="chk"><input type="checkbox" name="check_only" defaultChecked /> <span>Check only</span></label><button className="sm auto">Import mappings</button></form>
        </div>
      )}
      {!!u.is_admin && (
        <form action={libControlAction} className="card">
          <Back to={back} /><Hidden name="op" value="save" />
          <h2>Add a control</h2>
          <div className="grid g3" style={{ gap: 10 }}>
            <Field label="Control ID" hint="Your own numbering, such as AC-ORG-01"><input name="ref" required maxLength={40} /></Field>
            <Field label="Title"><input name="title" required maxLength={300} /></Field>
            <PeopleList id="owners" people={users} /><Field label="Owner"><PersonPicker name="owner_id" people={users} list="owners" empty="None" /></Field>
          </div>
          <Field label="Control statement" hint="What the organization does"><textarea name="statement" rows={3} maxLength={8000} /></Field>
          <button className="pri">Add control</button>
        </form>
      )}
    </>
  );
}
