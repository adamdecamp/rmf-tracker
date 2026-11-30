import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { assets } from "@/lib/integ";
import { Chip, Kpi, KeyedSelect } from "@/components/ui";
import { IntegNav, ageText } from "@/components/IntegNav";

export const metadata = { title: "Integration assets" };

export default async function Assets({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const rows = assets(u, { system: Number(sp.system) || undefined, q: (sp.q ?? "").slice(0, 100) || undefined, review: sp.review === "1", source: (sp.source ?? "").slice(0, 60) || undefined });
  const systems = all<{ id: number; name: string }>("SELECT id, name FROM systems WHERE disposed_at IS NULL ORDER BY name");
  const sources = all<{ product: string }>("SELECT DISTINCT product FROM integ_obs ORDER BY product").map((r) => r.product);
  return (
    <>
      <IntegNav on="/assets" />
      <div className="grid g4">
        <Kpi l="Assets" v={rows.length} h="Resolved across sources" />
        <Kpi l="Uncertain matches" v={<span style={{ color: rows.some((r) => r.review) ? "var(--warn)" : undefined }}>{rows.filter((r) => r.review).length}</span>} h="Check and correct these" />
        <Kpi l="Without a system" v={rows.filter((r) => !r.system_id).length} h="Visible to administrators only until assigned" />
        <Kpi l="With open findings" v={rows.filter((r) => r.open).length} h="Open or pending verification" />
      </div>
      <form method="get" className="card row noprint">
        <label className="f">Name, IP or OS<input name="q" defaultValue={sp.q} /></label>
        <label className="f">System<KeyedSelect name="system" defaultValue={sp.system ?? ""}><option value="">Any</option>{systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</KeyedSelect></label>
        <label className="f">Reported by<KeyedSelect name="source" defaultValue={sp.source ?? ""}><option value="">Any source</option>{sources.map((s) => <option key={s}>{s}</option>)}</KeyedSelect></label>
        <label className="chk auto"><input type="checkbox" name="review" value="1" defaultChecked={sp.review === "1"} /> Uncertain matches only</label>
        <button className="auto" style={{ marginBottom: 10 }}>Filter</button>
        <a className="btn sm" style={{ marginBottom: 10 }} href={`/api/integrations/assets/csv?${new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && ["system", "q", "review", "source"].includes(k)))}`}>Download CSV</a>
      </form>
      <div className="card tight">
        <table>
          <thead><tr><th scope="col">Asset</th><th scope="col">Addresses</th><th scope="col">OS</th><th scope="col">System / environment</th><th scope="col">Sources</th><th scope="col" className="num">Open</th><th scope="col">Last seen</th></tr></thead>
          <tbody>{rows.map((a) => (
            <tr key={a.id}>
              <td><Link href={`/integrations/assets/${a.id}`}><b>{a.name}</b></Link> <span className="small mut">{a.kind}</span>{a.review ? <div><Chip v="Check match" tone="warn" /></div> : null}</td>
              <td className="small mono">{[a.ip, a.mac].filter(Boolean).join(" · ") || "—"}</td>
              <td className="small">{a.os ?? <span className="mut">unknown</span>}</td>
              <td className="small">{a.system ?? <span className="mut">No system</span>}<div className="mut">{a.environment}</div></td>
              <td className="small">{a.sources ?? "—"}</td>
              <td className="num">{a.open}</td>
              <td className="small nowrap">{ageText(a.last_seen)}</td>
            </tr>
          ))}</tbody>
        </table>
        {!rows.length && <div className="empty">No assets yet. They appear as connectors deliver data.</div>}
      </div>
    </>
  );
}
