import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { profiles } from "@/lib/profiles";
import { crosswalks, XW_RELATIONS } from "@/lib/crosswalks";
import { crosswalkAction } from "@/app/actions";
import { Back, Field, Flash, Hidden, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Crosswalks" };

export default async function CrosswalksPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const list = crosswalks(), eds = profiles(), back = "/frameworks/profiles/crosswalks";
  return (
    <>
      <div className="head"><div><h1>Crosswalks</h1><div className="sub">Requirement-to-requirement mappings between two loaded <Link href="/frameworks/profiles">profile editions</Link>, supplied by you: one you wrote, or one you are licensed to use. RAMP doesn&apos;t make them up. They carry accepted mappings across as <Link href="/control-library/suggestions">mapping suggestions</Link> (a person still proposes and someone else accepts) and show related results beside requirements on assessments of the same scope. They never set a mapping or a result. NIST&apos;s CSF 2.0 informative references are bundled separately.</div></div></div>
      <Flash sp={sp} />
      <div className="card tight"><div className="tw"><table>
        <thead><tr><th scope="col">Crosswalk</th><th scope="col">Between</th><th scope="col">Pairs</th><th scope="col">Source</th><th scope="col">Imported</th>{!!u.is_admin && <th scope="col"><span className="sr-only">Remove</span></th>}</tr></thead>
        <tbody>{list.map((x) => (
          <tr key={x.id}><td><b>{x.title}</b>{x.license_note && <div className="small mut">{x.license_note}</div>}</td>
            <td className="small"><Link href={`/frameworks/profiles/${x.from_profile_id}`}>{x.from_name}</Link> ↔ <Link href={`/frameworks/profiles/${x.to_profile_id}`}>{x.to_name}</Link></td>
            <td>{x.pairs}</td><td className="small">{x.source}</td>
            <td className="small">{x.imported_at.slice(0, 10)}{x.importer ? ` by ${x.importer}` : ""}<div className="mut mono">{x.file_sha256.slice(0, 16)}…</div></td>
            {!!u.is_admin && <td><form action={crosswalkAction}><Back to={back} /><Hidden name="op" value="delete" /><Hidden name="crosswalk_id" value={x.id} /><button className="sm" aria-label={`Remove the crosswalk ${x.title}`}>Remove</button></form></td>}</tr>))}
          {!list.length && <tr><td colSpan={6} className="small mut">No crosswalk imported yet.</td></tr>}</tbody>
      </table></div></div>
      {!!u.is_admin && eds.length >= 2 && (
        <form action={crosswalkAction} className="card" encType="multipart/form-data">
          <Back to={back} /><Hidden name="op" value="import" />
          <h2>Import a crosswalk</h2>
          <p className="small mut" style={{ marginTop: 0 }}>A CSV or Excel sheet: the first two columns are the identifiers of a requirement in each profile (one pair per row; a requirement can appear in several rows), and an optional Relationship column ({XW_RELATIONS.join(", ")}; blank is Related). A header row is optional. Every identifier must exist in its profile; nothing is imported if a row has a problem.</p>
          <div className="grid g3" style={{ gap: 10 }}>
            <Field label="Name"><input name="title" required maxLength={200} placeholder="e.g. ISO 27001:2022 to SOC 2 (our mapping)" /></Field>
            <Field label="First column: profile"><KeyedSelect name="from_profile_id" defaultValue="">{eds.map((p) => <option key={p.id} value={p.id}>{p.title} {p.edition}</option>)}</KeyedSelect></Field>
            <Field label="Second column: profile"><KeyedSelect name="to_profile_id" defaultValue={String(eds[1]?.id ?? "")}>{eds.map((p) => <option key={p.id} value={p.id}>{p.title} {p.edition}</option>)}</KeyedSelect></Field>
            <Field label="Source" hint="Who wrote it, or the publication it is from"><input name="source" required maxLength={500} /></Field>
            <Field label="License or terms"><input name="license_note" maxLength={1000} /></Field>
            <Field label="File"><input type="file" name="file" accept=".csv,.xlsx" required /></Field>
          </div>
          <label className="row small" style={{ gap: 4 }}><input type="checkbox" name="check_only" defaultChecked /> Check only</label>
          <button className="pri" style={{ marginTop: 8 }}>Import</button>
        </form>
      )}
    </>
  );
}
