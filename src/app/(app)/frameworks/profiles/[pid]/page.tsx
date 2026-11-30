import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { profile, profileReqs, profileMappings, profileCoverage } from "@/lib/profiles";
import { profileAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Framework profile" };
const TONE: Record<string, string> = { Full: "ok", Partial: "warn", Supporting: "", "Awaiting review": "warn", "Not mapped": "bad" };
const SHOW = ["all", "Full", "Partial", "Supporting", "Awaiting review", "Not mapped"] as const;

export default async function ProfilePage({ params, searchParams }: { params: Promise<{ pid: string }>; searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const p = profile(Number((await params).pid));
  if (!p) notFound();
  const reqs = profileReqs(p.id), maps = profileMappings(p.id), cov = profileCoverage(p.id);
  const show = (SHOW as readonly string[]).includes(sp.show) ? sp.show : "all";
  const back = `/frameworks/profiles/${p.id}`;
  const shown = reqs.filter((r) => show === "all" || cov.state.get(r.ref) === show);
  return (
    <>
      <div className="head"><div><h1>{p.title} <span className="mut" style={{ fontWeight: 400 }}>{p.edition}</span></h1>
        <div className="sub">{p.kind} · {p.publisher || "Publisher not recorded"} · {p.content} · <Link href="/frameworks/profiles">All profiles</Link></div></div></div>
      <Flash sp={sp} />
      <div className="card">
        <p className="small" style={{ margin: 0 }}>{cov.explain}</p>
        <p className="small mut" style={{ margin: "6px 0 0" }}>Imported {p.imported_at.slice(0, 10)}{p.importer ? ` by ${p.importer}` : ""} from <span className="mono">{p.file_name || "—"}</span>{p.file_sha256 && <> (SHA-256 <span className="mono">{p.file_sha256.slice(0, 16)}…</span>)</>}.{p.source ? ` Source: ${p.source}.` : ""}{p.license_note ? ` License: ${p.license_note}` : ""}</p>
      </div>
      <div className="grid g4">
        <Kpi l="Full (accepted)" v={cov.full} h={`of ${cov.total} requirements`} />
        <Kpi l="Partial or supporting" v={cov.partial + cov.supporting} />
        <Kpi l="Awaiting review" v={cov.awaiting} h="Not counted until accepted" />
        <Kpi l="Not mapped" v={cov.unmapped} />
      </div>
      <nav className="row small" aria-label="Filter requirements" style={{ gap: 10 }}>{SHOW.map((k) => <Link key={k} className={`btn sm ${k === show ? "pri" : ""}`} aria-current={k === show ? "page" : undefined} href={k === "all" ? back : `${back}?show=${encodeURIComponent(k)}`}>{k === "all" ? "All" : k}</Link>)}</nav>
      <div className="card tight"><div className="tw"><table>
        <thead><tr><th scope="col">Requirement</th><th scope="col">Mapping</th><th scope="col">Library controls</th></tr></thead>
        <tbody>{shown.map((r) => { const ms = maps.filter((m) => m.req_ref === r.ref), st = cov.state.get(r.ref); return (
          <tr key={r.id} className={r.kind === "Domain" ? "dim" : undefined}>
            <td style={{ paddingLeft: r.parent_ref ? 24 : undefined }}><b className="mono">{r.ref}</b> {r.title}<div className="small mut">{r.kind}</div>{r.text && <div className="small">{r.text.length > 400 ? r.text.slice(0, 400) + "…" : r.text}</div>}</td>
            <td>{st ? <Chip v={st} tone={TONE[st]} /> : <span className="small mut">Not assessed (heading)</span>}</td>
            <td className="small">{ms.length ? ms.map((m) => <div key={m.id}><Link href={`/control-library/${m.control_id}`}>{m.control_ref}</Link> {m.relation} · {m.review}{m.limitations && <span className="mut"> · limits: {m.limitations.slice(0, 120)}</span>}</div>) : <span className="mut">—</span>}</td>
          </tr>); })}</tbody>
      </table></div></div>
      {u.is_admin && (
        <div className="card row" style={{ gap: 12 }}>
          <form action={profileAction} className="row" style={{ gap: 8 }}><Back to={back} /><Hidden name="op" value="status" /><Hidden name="profile_id" value={p.id} />
            <label className="f">Status<KeyedSelect name="status" defaultValue={p.status}><option>Active</option><option>Superseded</option><option>Withdrawn</option></KeyedSelect></label><button className="sm">Save status</button></form>
          <form action={profileAction}><Back to={back} /><Hidden name="op" value="delete" /><Hidden name="profile_id" value={p.id} /><button className="sm danger" aria-label={`Delete ${p.title} ${p.edition}`}>Delete this edition</button></form>
          <span className="small mut">An edition with mappings can't be deleted: mark it superseded or withdrawn so its history stays.</span>
        </div>
      )}
    </>
  );
}
