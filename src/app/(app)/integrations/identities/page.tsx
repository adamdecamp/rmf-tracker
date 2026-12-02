import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { identities } from "@/lib/integ";
import { Kpi, KeyedSelect } from "@/components/ui";
import { IntegNav, ageText } from "@/components/IntegNav";

export const metadata = { title: "Integration identities" };

export default async function Identities({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 100), env = (sp.env ?? "").slice(0, 60);
  const rows = identities(u, { q: q || undefined, env: env || undefined });
  const envs = all<{ environment: string }>("SELECT DISTINCT environment FROM integ_identities ORDER BY environment").map((r) => r.environment);
  return (
    <>
      <IntegNav on="/identities" />
      <p className="small mut" style={{ marginTop: 0 }}>Accounts that sources named in alerts and other records (for example Defender alerts, and the user fields of CEF and LEEF events), kept apart per environment. An account is not matched to a person or a directory entry. {u.is_admin ? "" : "You see an account only through findings on systems you can see, and only those findings are counted."}</p>
      <div className="grid g4">
        <Kpi l="Identities" v={rows.length} h={rows.length === 1000 ? "First 1,000; narrow the search" : "Matching the filters"} />
        <Kpi l="With open findings" v={rows.filter((r) => r.open > 0).length} h="Open or pending verification" />
        <Kpi l="Across systems" v={rows.filter((r) => (r.systems ?? "").includes(",")).length} h="Named in findings on more than one system" />
        <Kpi l="Environments" v={envs.length} />
      </div>
      <form method="get" className="card row noprint">
        <label className="f">Account, domain or UPN<input name="q" defaultValue={q} /></label>
        {envs.length > 1 && <label className="f">Environment<KeyedSelect name="env" defaultValue={env}><option value="">Any</option>{envs.map((e) => <option key={e}>{e}</option>)}</KeyedSelect></label>}
        <button className="auto" style={{ marginBottom: 10 }}>Filter</button>
        <a className="btn sm" style={{ marginBottom: 10 }} href={`/api/integrations/identities/csv?${new URLSearchParams({ ...(q ? { q } : {}), ...(env ? { env } : {}) })}`}>Download CSV</a>
      </form>
      <div className="card tight"><div className="tw"><table>
        <thead><tr><th scope="col">Account</th><th scope="col">Environment</th><th scope="col">Findings</th><th scope="col">Systems</th><th scope="col">Sources</th><th scope="col">Last seen</th></tr></thead>
        <tbody>{rows.length === 0 ? <tr><td colSpan={6} className="small mut">No identities{q || env ? " match" : " yet"}.</td></tr> : rows.map((r) => (
          <tr key={r.id}>
            <td><b className="mono">{r.domain ? `${r.domain}\\${r.account}` : r.account}</b>{r.upn && <div className="small mut">{r.upn}</div>}</td>
            <td className="small">{r.environment}</td>
            <td className="small">{r.findings ? <Link href={`/integrations/findings?identity=${r.id}&status=all`}>{r.open} open of {r.findings}</Link> : <span className="mut">None</span>}</td>
            <td className="small">{r.systems ?? <span className="mut">—</span>}</td>
            <td className="small">{r.sources ?? <span className="mut">—</span>}</td>
            <td className="small nowrap">{ageText(r.last_seen)}</td>
          </tr>))}</tbody>
      </table></div></div>
    </>
  );
}
