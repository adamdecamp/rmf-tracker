import Link from "next/link";
import { enabledTargets, spList, linksFor, type DriveItem } from "@/lib/collab";
import { networkMode } from "@/lib/network";
import type { User } from "@/lib/auth";
import { errorMessage } from "@/lib/guards-core";
import { importFromSharePoint, copyArtifactToSharePoint } from "@/app/actions";
import { CATEGORIES } from "@/lib/artifact-core";
import { Back, Hidden, Select, fmtDate } from "@/components/ui";

/**
 * Import evidence from a SharePoint or OneDrive folder an administrator connected. The folder is read only when someone
 * opens it here (`target`), never on every page view. Each imported file passes the same handling screen as an upload.
 */
export async function SharePointImport({ u, systemId, back, target, sub }: { u: User; systemId: number; back: string; target: number; sub: string }) {
  if (networkMode() !== "connected") return null;
  const list = await enabledTargets("sharepoint");
  if (!list.length) return null;
  const t = list.find((x) => x.id === target) ?? null;
  let items: DriveItem[] = [], err = "", more = false;
  if (t) { try { const r = await spList(u, systemId, t.id, sub); items = r.items; more = r.more; } catch (e) { err = errorMessage(e); } }
  const up = sub.split("/").slice(0, -1).join("/");
  const open = (id: number, p: string) => `${back}?spt=${id}${p ? `&spp=${encodeURIComponent(p)}` : ""}#sharepoint`;
  const here = t ? open(t.id, sub) : `${back}#sharepoint`;
  return (
    <div className="card" id="sharepoint">
      <h2>Import from SharePoint or OneDrive</h2>
      <p className="small">{list.map((x) => <span key={x.id}>{x.id === t?.id ? <b>{x.name}</b> : <Link href={open(x.id, "")}>{x.name}</Link>}{" "}</span>)}</p>
      {t && (
        <>
          <p className="small mut">{t.config.siteUrl}{t.config.folder ? ` › ${t.config.folder}` : ""}{sub ? ` › ${sub}` : ""}{sub && <> · <Link href={open(t.id, up)}>Up one folder</Link></>}</p>
          {err ? <p className="small" style={{ color: "var(--bad)" }}>{err}</p> : (
            <div className="tw"><table className="small">
              <thead><tr><th scope="col">Name</th><th scope="col">Modified</th><th scope="col" className="num">Size</th><th scope="col"><span className="sr-only">Import</span></th></tr></thead>
              <tbody>{items.map((it) => (
                <tr key={it.id}>
                  <td>{it.folder ? <Link href={open(t.id, [sub, it.name].filter(Boolean).join("/"))}>{it.name}/</Link> : it.name}</td>
                  <td>{it.modified ? fmtDate(it.modified) : ""}{it.by && <div className="mut">{it.by}</div>}</td>
                  <td className="num">{it.folder ? "" : `${Math.max(1, Math.round(it.size / 1024))} KB`}</td>
                  <td>{!it.folder && (
                    <form action={importFromSharePoint} className="actions">
                      <Back to={here} /><Hidden name="system_id" value={systemId} /><Hidden name="target_id" value={t.id} /><Hidden name="item_id" value={it.id} />
                      <label><span className="sr-only">Category for {it.name}</span><Select name="category" required value="Evidence" options={CATEGORIES} /></label>
                      <input name="control_id" placeholder="AC-2" aria-label={`Related control for ${it.name}`} style={{ width: 80 }} />
                      <button className="sm" aria-label={`Import ${it.name}`}>Import</button>
                    </form>
                  )}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          {!err && !items.length && <p className="small mut">This folder is empty.</p>}
          {more && <p className="small mut">Showing the first 1,000 entries. Open a sub-folder to see the rest.</p>}
        </>
      )}
    </div>
  );
}

/** Store a copy of one artifact in each SharePoint connection that allows it. */
export async function SharePointCopy({ systemId, artifactId, back }: { systemId: number; artifactId: number; back: string }) {
  if (networkMode() !== "connected") return null;
  const list = (await enabledTargets("sharepoint")).filter((t) => t.config.allowUpload === "1");
  const links = await linksFor("artifact", artifactId);
  if (!list.length && !links.length) return null;
  return (
    <div className="small" style={{ marginTop: 8 }}>
      {links.map((l) => <div key={l.id}>{l.ext_status} ({l.target}): {l.ext_url ? <a href={l.ext_url} target="_blank" rel="noreferrer noopener">{l.ext_key}</a> : l.ext_key}</div>)}
      {list.filter((t) => !links.some((l) => l.target_id === t.id)).map((t) => (
        <form key={t.id} action={copyArtifactToSharePoint} style={{ display: "inline-block", marginRight: 6 }}>
          <Back to={back} /><Hidden name="system_id" value={systemId} /><Hidden name="target_id" value={t.id} /><Hidden name="artifact_id" value={artifactId} />
          <button className="sm">Store a copy in {t.name}</button>
        </form>
      ))}
    </div>
  );
}
