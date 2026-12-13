import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { likePattern } from "@/lib/search-core";
import { families, catalogMetas } from "@/lib/catalog";
import { REVS, type Rev } from "@/lib/rev";

import { KeyedSelect } from "@/components/ui";
export const metadata = { title: "SP 800-53 catalog" };

export default async function Catalog({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  const rev: Rev = sp.rev === "rev4" ? "rev4" : "rev5";
  const metas = catalogMetas();
  const meta = metas.find((m) => m.rev === rev);
  const fams = families(rev);
  const fam = sp.family ?? fams[0]?.id ?? "ac";
  const q = (sp.q ?? "").trim().toLowerCase();
  const base = sp.base ?? "";
  const where = ["rev = ?"], args: string[] = [rev];
  if (q) { where.push("(lower(label) LIKE ? ESCAPE '\\' OR lower(title) LIKE ? ESCAPE '\\' OR lower(statement) LIKE ? ESCAPE '\\')"); const p = likePattern(q); args.push(p, p, p); } else { where.push("family_id = ?"); args.push(fam); }
  if (["low", "moderate", "high", "privacy"].includes(base)) where.push(`base_${base} = 1`);
  const rows = all<{ id: string; label: string; title: string; parent_id: string | null; withdrawn: number; withdrawn_to: string | null; base_low: number; base_moderate: number; base_high: number; base_privacy: number }>(
    `SELECT id, label, title, parent_id, withdrawn, withdrawn_to, base_low, base_moderate, base_high, base_privacy FROM controls WHERE ${where.join(" AND ")} ORDER BY family_id, sort_id LIMIT 600`, ...args);
  const link = (o: Record<string, string>) => `/catalog?${new URLSearchParams({ rev, ...(base ? { base } : {}), ...o })}`;
  return (
    <>
      <div className="head">
        <div><h1>NIST SP 800-53 catalog</h1><div className="sub">{meta ? `${meta.title} · version ${meta.version} · ${meta.source}` : "Not loaded"} · <Link href={`/catalog/parameters?rev=${rev}`}>Organization values for the parameters</Link> · <Link href={`/catalog/statements?rev=${rev}`}>Standard implementation statements</Link> · <Link href="/catalog/baselines">Compare baselines</Link></div></div>
        <div className="actions">{REVS.map((r) => <Link key={r.id} className={`btn sm ${rev === r.id ? "pri" : ""}`} href={`/catalog?rev=${r.id}`}>{r.name}</Link>)}</div>
      </div>
      <form className="card row" method="get">
        <input type="hidden" name="rev" value={rev} />
        <label className="f" style={{ flex: 3 }}>Search all families<input name="q" defaultValue={sp.q} placeholder="ID, title or text" /></label>
        <label className="f">Baseline<KeyedSelect name="base" defaultValue={base}><option value="">Any</option><option value="low">Low</option><option value="moderate">Moderate</option><option value="high">High</option>{rev === "rev5" && <option value="privacy">Privacy</option>}</KeyedSelect></label>
        <input type="hidden" name="family" value={fam} />
        <button className="auto" style={{ marginBottom: 10 }}>Search</button>
      </form>
      <div className="grid" style={{ gridTemplateColumns: "220px 1fr" }}>
        <div className="card" style={{ padding: 8 }}>{fams.map((f) => <div key={f.id}><Link href={link({ family: f.id })} style={{ display: "block", padding: "4px 8px", borderRadius: 6, fontWeight: !q && f.id === fam ? 700 : 400, background: !q && f.id === fam ? "var(--pri-soft)" : undefined }}><span className="mono">{f.id.toUpperCase()}</span> {f.title}</Link></div>)}</div>
        <div className="card tight">
          <table>
            <thead><tr><th scope="col">Control</th><th scope="col">L</th><th scope="col">M</th><th scope="col">H</th>{rev === "rev5" && <th scope="col">P</th>}</tr></thead>
            <tbody>{rows.map((c) => (
              <tr key={c.id} className={c.withdrawn ? "dim" : undefined}>
                <td style={{ paddingLeft: c.parent_id ? 28 : 10 }}><Link href={`/catalog/${c.id}`}><b className="mono">{c.label}</b> {c.title}</Link>{c.withdrawn ? <span className="small mut"> — withdrawn{c.withdrawn_to ? `, see ${c.withdrawn_to}` : ""}</span> : null}</td>
                <td>{c.base_low ? "●" : ""}</td><td>{c.base_moderate ? "●" : ""}</td><td>{c.base_high ? "●" : ""}</td>{rev === "rev5" && <td>{c.base_privacy ? "●" : ""}</td>}
              </tr>
            ))}</tbody>
          </table>
          {!rows.length && <div className="empty">No controls match.</div>}
        </div>
      </div>
    </>
  );
}
