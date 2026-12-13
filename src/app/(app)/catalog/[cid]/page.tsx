import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { getControl, statementText, renderProse, type Param, type Objective, type Method } from "@/lib/catalog";
import { ztForControl } from "@/lib/zt";
import { revName } from "@/lib/rev";
import { orgStatement, STATEMENT_MAX, NOTE_MAX } from "@/lib/statement-copy";
import { orgStatementAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, fmtDate } from "@/components/ui";

export async function generateMetadata({ params }: { params: Promise<{ cid: string }> }) { const cid = decodeURIComponent((await params).cid); return { title: getControl(cid)?.label ?? cid.toUpperCase() }; }

export default async function CatalogControl({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const { cid } = await params;
  const sp = await searchParams;
  const c = getControl(decodeURIComponent(cid));
  if (!c) notFound();
  // The organization's standard implementation statement for this control: every user reads it, administrators set it.
  const std = orgStatement(c.id);
  const ps: Param[] = JSON.parse(c.params);
  const objs: Objective[] = JSON.parse(c.objectives);
  const methods: Method[] = JSON.parse(c.methods);
  const related: string[] = JSON.parse(c.related);
  const enh = all<{ id: string; label: string; title: string; withdrawn: number }>("SELECT id, label, title, withdrawn FROM controls WHERE parent_id = ? ORDER BY sort_id", c.id);
  const zt = c.rev === "rev5" ? ztForControl(c.id) : null;
  const bases = [["Low", c.base_low], ["Moderate", c.base_moderate], ["High", c.base_high], ["Privacy", c.base_privacy]].filter(([, v]) => v).map(([k]) => k as string);
  return (
    <>
      <Flash sp={sp} />
      <p className="small"><Link href={`/catalog?rev=${c.rev}&family=${c.family_id}`}>← {c.family_id.toUpperCase()} family</Link></p>
      <div className="head"><div><h1><span className="mono">{c.label}</span> {c.title}</h1>
        <div className="sub actions"><span>{revName(c.rev)}</span>{bases.map((b) => <Chip key={b} v={b} tone="info" />)}{c.withdrawn ? <Chip v={`Withdrawn${c.withdrawn_to ? ` → ${c.withdrawn_to}` : ""}`} tone="bad" /> : null}{c.parent_id && <Link href={`/catalog/${c.parent_id}`}>Base control</Link>}</div></div></div>
      <div className="grid g-21">
        <div>
          <div className="card"><h2>Statement</h2><div className="stmt">{statementText(JSON.parse(c.statement), ps) || "—"}</div></div>
          {c.guidance && <div className="card"><h2>Discussion</h2><p style={{ whiteSpace: "pre-wrap" }}>{renderProse(c.guidance, ps)}</p></div>}
          {objs.length > 0 && <div className="card"><h2>Assessment objectives</h2><table className="small"><thead className="sr-only"><tr><th scope="col">Objective</th><th scope="col">Determination statement</th></tr></thead><tbody>{objs.filter((o) => o.prose).map((o) => <tr key={o.id}><td className="mono nowrap" style={{ paddingLeft: 10 + o.depth * 14 }}>{o.label}</td><td>{renderProse(o.prose, ps)}</td></tr>)}</tbody></table></div>}
          {methods.length > 0 && <div className="card"><h2>Assessment methods</h2>{methods.map((m) => <details key={m.method}><summary>{m.method}</summary><p className="small" style={{ whiteSpace: "pre-wrap" }}>{m.objects}</p></details>)}</div>}
          {(std || !!u.is_admin) && (
            <div className="card" id="standard">
              <h2>Organization&apos;s standard implementation statement</h2>
              <p className="small mut" style={{ marginTop: 0 }}>Wording every system can start from when it implements this control the organization&apos;s usual way. A system copies it on its Controls tab or the control&apos;s page, marked for review, and fits it to itself. <Link href={`/catalog/statements?rev=${c.rev}`}>All standard statements</Link></p>
              {u.is_admin ? (
                <form action={orgStatementAction} key={std?.updated_at ?? "new"}>
                  <Back to={`/catalog/${c.id}#standard`} /><Hidden name="control_id" value={c.id} /><Hidden name="seen_at" value={std?.updated_at ?? ""} />
                  <label className="f">Statement<textarea name="statement" defaultValue={std?.statement ?? ""} maxLength={STATEMENT_MAX} style={{ minHeight: 160 }} placeholder="Describe how the organization implements the control: who, what, how, where, and how often." /></label>
                  <label className="f">Where it comes from or when it applies (optional)<input name="note" defaultValue={std?.note ?? ""} maxLength={NOTE_MAX} placeholder="For example: Access Control Policy v3, section 4; systems in the corporate enclave" /></label>
                  <p className="small mut" style={{ margin: "0 0 8px" }}>Everyone who can sign in can read this, and a system at any classification can copy it. Leave out anything particular to one system, and anything the lowest-classified system here could not hold. Saving it changes no system: copies already made stay as they are. Leave the statement blank and save to remove it.</p>
                  <button className="pri">Save standard statement</button>
                </form>
              ) : std && <><div className="stmt">{std.statement}</div>{std.note && <p className="small" style={{ marginBottom: 0 }}><b>Where it comes from or when it applies:</b> {std.note}</p>}</>}
              {std && <p className="small mut" style={{ margin: "8px 0 0" }}>Last changed {fmtDate(std.updated_at)}{std.updated_by ? ` by ${std.updated_by}` : ""}.</p>}
            </div>
          )}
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
