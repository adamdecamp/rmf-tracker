import Link from "next/link";
import { notFound } from "next/navigation";
import { loadSystem } from "@/lib/page";
import { sspVersion, sspVersions, readSnapshot } from "@/lib/ssp171";
import { diffSnapshots } from "@/lib/ssp171-core";

export const metadata = { title: "Compare plan versions" };

/** What changed between two published versions of a system's SP 800-171 plan. */
export default async function SspCompare({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const sp = await searchParams;
  const b = sspVersion(Number(sp.b));
  if (!b || b.system_id !== sys.id) notFound();
  const older = sspVersions(sys.id, b.rev).filter((v) => v.id !== b.id && (v.published_on < b.published_on || (v.published_on === b.published_on && v.id < b.id)));
  const a = sp.a ? sspVersion(Number(sp.a)) : older[0];
  const base = `/systems/${sys.id}/frameworks/ssp`;
  if (!a || a.system_id !== sys.id || a.rev !== b.rev) return <div className="card"><p className="small"><Link href={`${base}?rev=${b.rev}`}>System security plan</Link> ›</p><p>There is no earlier published version of this plan to compare version {b.version} with.</p></div>;
  const sa = readSnapshot(a), sb = readSnapshot(b);
  const changes = sa.snap && sb.snap ? diffSnapshots(sa.snap as never, sb.snap as never) : [];
  return (
    <>
      <div className="card">
        <div className="small"><Link href={`${base}?rev=${b.rev}`}>System security plan</Link> ›</div>
        <h2 style={{ margin: "2px 0" }}>Version {a.version} ({a.published_on}) to version {b.version} ({b.published_on})</h2>
        <p className="small mut" style={{ margin: "4px 0" }}>{changes.length} change{changes.length === 1 ? "" : "s"}. <Link href={`${base}/print?v=${a.id}`}>Print {a.version}</Link> · <Link href={`${base}/print?v=${b.id}`}>Print {b.version}</Link>
          {(!sa.intact || !sb.intact) && <span style={{ color: "var(--bad)" }}> A version no longer matches its recorded SHA-256.</span>}
          {(!sa.snap || !sb.snap) && <span style={{ color: "var(--bad)" }}> A version&apos;s content was removed, so it can&apos;t be compared.</span>}</p>
      </div>
      {changes.length > 0 && (
        <div className="card tight">
          <table className="small">
            <thead><tr><th scope="col">Where</th><th scope="col">What</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
            <tbody>{changes.map((c, i) => (
              <tr key={i}><td className="mono nowrap">{c.where}</td><td className="nowrap">{c.field}</td><td style={{ whiteSpace: "pre-wrap" }}>{c.before || <span className="mut">(empty)</span>}</td><td style={{ whiteSpace: "pre-wrap" }}>{c.after || <span className="mut">(empty)</span>}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}
