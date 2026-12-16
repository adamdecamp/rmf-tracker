import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { bareId } from "@/lib/rev";
import { artifactsFor, artifactById, versions, summary, stateOf, CATEGORIES, DEFAULT_REVIEW_MONTHS, type State } from "@/lib/artifacts";
import { uploadArtifact, deleteArtifact, artifactAction } from "@/app/actions";
import { artifactHolds } from "@/lib/frameworks";
import { Back, Chip, Flash, Hidden, Kpi, Select, fmtDate, KeyedSelect } from "@/components/ui";

import { controlLinker } from "@/lib/page";
import { requireUser } from "@/lib/auth";
import { SharePointImport, SharePointCopy } from "@/components/SharePointPanel";
export const metadata = { title: "Artifacts" };

const TONE: Record<State, string> = { Current: "ok", "Review due soon": "warn", "Review overdue": "bad", "No review date": "", Superseded: "" };
const FILTERS: [string, string][] = [["", "Current versions"], ["overdue", "Past review date"], ["soon", "Review due within 30 days"], ["undated", "No review date"], ["history", "All versions, with history"]];
const defaults = Object.entries(DEFAULT_REVIEW_MONTHS).map(([k]) => k).join(", ");

export default async function Artifacts({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can, edit } = await loadSystem(params);
  const ctlFor = controlLinker(sys.id);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/artifacts`;
  const today = new Date().toISOString().slice(0, 10);
  const filter = FILTERS.some(([k]) => k === sp.state) ? sp.state : "";
  const all = artifactsFor(sys.id, true);
  const holds = artifactHolds(sys.id, today);
  const sum = summary(all, today);
  const rows = (filter === "history" ? all : all.filter((a) => !a.superseded_at)).filter((a) => {
    const st = stateOf(a, today);
    return filter === "overdue" ? st === "Review overdue" : filter === "soon" ? st === "Review due soon" : filter === "undated" ? st === "No review date" : true;
  });
  const cur = sp.a ? artifactById(sys.id, Number(sp.a)) : null;
  const vers = cur ? versions(sys.id, cur.id) : [];
  const canEdit = edit || can(["SCA"]);
  const here = cur ? `${back}?a=${cur.id}#manage` : back;
  const F = ({ op, children }: { op: string; children: React.ReactNode }) => <form action={artifactAction}><Back to={here} /><Hidden name="system_id" value={sys.id} /><Hidden name="artifact_id" value={cur!.id} /><Hidden name="op" value={op} />{children}</form>;
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Artifacts" v={sum.total} h={`${sum.versions} earlier version(s) kept`} />
        <Kpi l="Past review date" v={<span style={{ color: sum.overdue ? "var(--bad)" : undefined }}>{sum.overdue}</span>} h="Plans, diagrams and evidence to re-check" />
        <Kpi l="Review due within 30 days" v={sum.soon} h={`${sum.current} current`} />
        <Kpi l="No review date" v={sum.undated} h="Set one where the artifact can go stale" />
      </div>

      {cur && (
        <div className="card" id="manage">
          <h2>{cur.title} <Chip v={stateOf(cur, today)} tone={TONE[stateOf(cur, today)]} /></h2>
          <p className="small mut" style={{ marginTop: 0 }}>
            {cur.category} · {cur.filename} · uploaded {fmtDate(cur.uploaded_at)}{cur.who && ` by ${cur.who}`}{cur.reviewed_at && <> · last reviewed {fmtDate(cur.reviewed_at)}{cur.reviewer && ` by ${cur.reviewer}`}</>}
            {" "}<a href={`/api/artifacts/${cur.id}`}>Download</a> · <Link href={back}>Close</Link>
          </p>
          {canEdit && !cur.superseded_at && (
            <div className="grid g3">
              <F op="edit">
                <h3 className="small" style={{ marginTop: 0 }}>Details</h3>
                <label className="f">Title<input name="title" required defaultValue={cur.title} /></label>
                <label className="f">Category<Select name="category" required value={cur.category} options={CATEGORIES} /></label>
                <label className="f">Related control<input name="control_id" defaultValue={cur.control_id ? bareId(cur.control_id).toUpperCase() : ""} placeholder="AC-2" /></label>
                <label className="f">Review by<input type="date" name="expires_at" defaultValue={cur.expires_at ?? ""} min={today} /></label>
                <button className="sm">Save details</button>
              </F>
              <F op="review">
                <h3 className="small" style={{ marginTop: 0 }}>Record a review</h3>
                <p className="small mut">Confirms the artifact is still accurate and moves the review date on.</p>
                <label className="f">Review again in (months)<input type="number" name="months" min={1} max={60} placeholder={String(DEFAULT_REVIEW_MONTHS[cur.category] ?? 12)} /></label>
                <button className="sm pri">Mark reviewed</button>
              </F>
              <form action={artifactAction} encType="multipart/form-data">
                <Back to={here} /><Hidden name="system_id" value={sys.id} /><Hidden name="artifact_id" value={cur.id} /><Hidden name="op" value="version" />
                <h3 className="small" style={{ marginTop: 0 }}>Upload a new version</h3>
                <p className="small mut">Replaces this file; the old one is kept as history with its hash, and links carry over.</p>
                <label className="f">File<input type="file" name="file" required /></label>
                <label className="f">Title (optional)<input name="title" placeholder={cur.title} /></label>
                <label className="f">Review by (optional)<input type="date" name="expires_at" min={today} /></label>
                <button className="sm">Upload version</button>
              </form>
            </div>
          )}
          {canEdit && !cur.superseded_at && <SharePointCopy systemId={sys.id} artifactId={cur.id} back={here} />}
          {cur.superseded_at && <p className="small">This version was replaced on {fmtDate(cur.superseded_at)}.</p>}
          {vers.length > 1 && (
            <>
              <h3 className="small">Versions</h3>
              <table className="small"><thead><tr><th scope="col">Version</th><th scope="col">File</th><th scope="col">Uploaded</th><th scope="col">SHA-256</th></tr></thead><tbody>{vers.map((v, i) => (
                <tr key={v.id} className={v.superseded_at ? "dim" : undefined}><td>{vers.length - i}{!v.superseded_at && " (current)"}</td><td><a href={`/api/artifacts/${v.id}`}>{v.filename}</a></td><td>{fmtDate(v.uploaded_at)}{v.who && ` · ${v.who}`}</td><td className="mono" title={v.sha256}>{v.sha256.slice(0, 12)}…</td></tr>
              ))}</tbody></table>
            </>
          )}
        </div>
      )}

      {canEdit && (
        <form action={uploadArtifact} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <h2>Upload artifacts</h2>
          <div className="row">
            <label className="f" style={{ flex: 2 }}>Files<input type="file" name="file" multiple required /></label>
            <label className="f" style={{ flex: 2 }}>Title (optional, single file)<input name="title" /></label>
            <label className="f">Category<Select name="category" required value="Evidence" options={CATEGORIES} /></label>
            <label className="f">Related control<input name="control_id" placeholder="AC-2" /></label>
            <label className="f">Review by<input type="date" name="expires_at" min={today} /></label>
            <button className="auto" style={{ marginBottom: 10 }}>Upload</button>
          </div>
          <p className="small mut">Stored on this server under the data directory with a SHA-256 hash. 50 MB per file; Office, PDF, images, text, CSV/JSON/XML, ZIP, .nessus and STIG .ckl/.cklb. Without a review date, these categories get one a year out: {defaults}.</p>
        </form>
      )}
      {canEdit && <SharePointImport u={await requireUser()} systemId={sys.id} back={back} target={Number(sp.spt) || 0} sub={String(sp.spp ?? "")} />}
      <div className="card tight">
        <div className="actions" style={{ padding: "12px 12px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>{rows.length} artifact(s)</h2>
          <form method="get" className="actions"><KeyedSelect name="state" aria-label="Show" defaultValue={filter}>{FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</KeyedSelect><button className="sm">Show</button></form>
        </div>
        <div className="tw"><table>
          <thead><tr><th scope="col">Title</th><th scope="col">Category</th><th scope="col">Linked to</th><th scope="col">Size</th><th scope="col">Uploaded</th><th scope="col">Review</th><th scope="col">SHA-256</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{rows.map((a) => { const st = stateOf(a, today); const ctl = ctlFor; return (
            <tr key={a.id} className={a.superseded_at ? "dim" : undefined}>
              <td><a href={`/api/artifacts/${a.id}`}>{a.title}</a><div className="small mut">{a.filename}{a.supersedes_id && !a.superseded_at && " · new version"}</div></td>
              <td className="small">{a.category}</td>
              <td className="small">{a.control_id && <Link href={ctl(a.control_id)} className="mono">{bareId(a.control_id).toUpperCase()}</Link>} {a.poam_id && <Link href={`/systems/${sys.id}/poam/${a.poam_id}`}>POA&amp;M #{a.poam_id}</Link>} {a.assessment_id && <Link href={`/systems/${sys.id}/assess/${a.assessment_id}`}>Assessment #{a.assessment_id}</Link>}{holds.has(a.id) && <div title={holds.get(a.id)!.why}><Chip v={holds.get(a.id)!.until ? `Kept until ${holds.get(a.id)!.until}` : "In use as evidence"} tone="info" /></div>}</td>
              <td className="small num">{(a.size / 1024).toFixed(0)} KB</td>
              <td className="small">{fmtDate(a.uploaded_at)}<div className="mut">{a.who}</div></td>
              <td className="small nowrap"><Chip v={st === "No review date" ? "—" : st} tone={TONE[st]} />{a.expires_at && !a.superseded_at && <div className="mut">{a.expires_at}</div>}</td>
              <td className="mono small" title={a.sha256}>{a.sha256.slice(0, 12)}…</td>
              <td className="nowrap">
                <Link className="btn sm" href={`${back}?a=${a.id}#manage`} aria-label={`Manage ${a.title}`}>Manage</Link>
                {can(["ISSM", "ISSO", "SO"]) && !holds.has(a.id) && <form action={deleteArtifact} style={{ display: "inline" }}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="artifact_id" value={a.id} /> <button className="sm danger" aria-label={`Delete ${a.title}`}>Delete</button></form>}
              </td>
            </tr>
          ); })}</tbody>
        </table></div>
        {!rows.length && <div className="empty">{all.length ? "No artifacts match." : "No artifacts uploaded."}</div>}
      </div>
    </>
  );
}
