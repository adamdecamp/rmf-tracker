import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { getControl, statementText, renderProse, type Param, type Objective, type Method } from "@/lib/catalog";
import { ztForControl } from "@/lib/zt";
import { revName } from "@/lib/rev";
import { Chip } from "@/components/ui";

export async function generateMetadata({ params }: { params: Promise<{ cid: string }> }) { const cid = decodeURIComponent((await params).cid); return { title: getControl(cid)?.label ?? cid.toUpperCase() }; }

export default async function CatalogControl({ params }: { params: Promise<{ cid: string }> }) {
  await requireUser();
  const { cid } = await params;
  const c = getControl(decodeURIComponent(cid));
  if (!c) notFound();
  const ps: Param[] = JSON.parse(c.params);
  const objs: Objective[] = JSON.parse(c.objectives);
  const methods: Method[] = JSON.parse(c.methods);
  const related: string[] = JSON.parse(c.related);
  const enh = all<{ id: string; label: string; title: string; withdrawn: number }>("SELECT id, label, title, withdrawn FROM controls WHERE parent_id = ? ORDER BY sort_id", c.id);
  const zt = c.rev === "rev5" ? ztForControl(c.id) : null;
  const bases = [["Low", c.base_low], ["Moderate", c.base_moderate], ["High", c.base_high], ["Privacy", c.base_privacy]].filter(([, v]) => v).map(([k]) => k as string);
  return (
    <>
      <p className="small"><Link href={`/catalog?rev=${c.rev}&family=${c.family_id}`}>← {c.family_id.toUpperCase()} family</Link></p>
      <div className="head"><div><h1><span className="mono">{c.label}</span> {c.title}</h1>
        <div className="sub actions"><span>{revName(c.rev)}</span>{bases.map((b) => <Chip key={b} v={b} tone="info" />)}{c.withdrawn ? <Chip v={`Withdrawn${c.withdrawn_to ? ` → ${c.withdrawn_to}` : ""}`} tone="bad" /> : null}{c.parent_id && <Link href={`/catalog/${c.parent_id}`}>Base control</Link>}</div></div></div>
      <div className="grid g-21">
        <div>
          <div className="card"><h2>Statement</h2><div className="stmt">{statementText(JSON.parse(c.statement), ps) || "—"}</div></div>
          {c.guidance && <div className="card"><h2>Discussion</h2><p style={{ whiteSpace: "pre-wrap" }}>{renderProse(c.guidance, ps)}</p></div>}
          {objs.length > 0 && <div className="card"><h2>Assessment objectives</h2><table className="small"><thead className="sr-only"><tr><th scope="col">Objective</th><th scope="col">Determination statement</th></tr></thead><tbody>{objs.filter((o) => o.prose).map((o) => <tr key={o.id}><td className="mono nowrap" style={{ paddingLeft: 10 + o.depth * 14 }}>{o.label}</td><td>{renderProse(o.prose, ps)}</td></tr>)}</tbody></table></div>}
          {methods.length > 0 && <div className="card"><h2>Assessment methods</h2>{methods.map((m) => <details key={m.method}><summary>{m.method}</summary><p className="small" style={{ whiteSpace: "pre-wrap" }}>{m.objects}</p></details>)}</div>}
        </div>
        <div>
          {ps.length > 0 && <div className="card"><h2>Parameters</h2>{ps.map((p) => <div key={p.id} className="small" style={{ marginBottom: 6 }}><span className="mono">{p.id}</span> — {p.choices ? `Selection: ${p.choices.join("; ")}` : p.label}</div>)}</div>}
          {enh.length > 0 && <div className="card"><h2>Enhancements</h2>{enh.map((e) => <div key={e.id} className={e.withdrawn ? "small dim" : "small"}><Link href={`/catalog/${e.id}`}><span className="mono">{e.label}</span> {e.title}</Link></div>)}</div>}
          {related.length > 0 && <div className="card"><h2>Related</h2><div className="small">{related.map((r) => <Link key={r} href={`/catalog/${r}`} className="mono" style={{ marginRight: 8 }}>{r.replace(/^r4_/, "").toUpperCase()}</Link>)}</div></div>}
          {zt?.info && <div className="card"><h2>Zero Trust</h2><p className="small">{zt.info.pillars.join(", ")}</p>{zt.acts.map((a) => <div key={a.id} className="small"><span className="mono">{a.id}</span> {a.name} <Chip v={a.level} /></div>)}</div>}
        </div>
      </div>
    </>
  );
}
