import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { libControls, profiles, profileCoverage } from "@/lib/profiles";
import { matrix } from "@/lib/lib-evidence";

export const metadata = { title: "Coverage matrix" };

export default async function Matrix() {
  await requireUser();
  const controls = libControls().filter((c) => c.status === "Active"), profs = profiles().filter((p) => p.status === "Active");
  const cell = matrix(all<{ control_id: number; profile_id: number; relation: string; review: string }>("SELECT control_id, profile_id, relation, review FROM lib_mappings"));
  return (
    <>
      <div className="head"><div><h1>Cross-framework coverage matrix</h1><div className="sub">How each active <Link href="/control-library">library control</Link> maps into each active <Link href="/frameworks/profiles">profile edition</Link>. Accepted mappings by strongest relationship; those awaiting review are counted apart and are not coverage. <a href="/api/control-library/matrix/csv">Download CSV</a></div></div></div>
      {controls.length === 0 || profs.length === 0 ? <div className="card"><p className="small mut" style={{ margin: 0 }}>The matrix needs at least one active library control and one active profile edition.</p></div> : (
        <div className="card tight"><div className="tw"><table className="small">
          <thead><tr><th scope="col">Control</th>{profs.map((p) => <th scope="col" key={p.id}><Link href={`/frameworks/profiles/${p.id}`}>{p.title}</Link><div className="mut" style={{ fontWeight: 400 }}>{p.edition}</div></th>)}</tr></thead>
          <tbody>{controls.map((c) => (
            <tr key={c.id}><th scope="row"><Link href={`/control-library/${c.id}`}><span className="mono">{c.ref}</span> {c.title}</Link></th>
              {profs.map((p) => { const x = cell(c.id, p.id); return <td key={p.id}>{x ? <>{[x.full && `${x.full} full`, x.partial && `${x.partial} partial`, x.supporting && `${x.supporting} supporting`].filter(Boolean).join(", ") || <span className="mut">none accepted</span>}{x.awaiting > 0 && <div className="mut">{x.awaiting} awaiting review</div>}</> : <span className="mut">—</span>}</td>; })}</tr>
          ))}</tbody>
          <tfoot><tr><th scope="row">Edition coverage</th>{profs.map((p) => { const cv = profileCoverage(p.id); return <td key={p.id}>{cv.full} full and {cv.partial} partial of {cv.total} requirements</td>; })}</tr></tfoot>
        </table></div></div>
      )}
      <p className="small mut">Mapping coverage shows which controls address which requirements. It is technical and control coverage, not an assessment result: see each edition's assessments for results.</p>
    </>
  );
}
