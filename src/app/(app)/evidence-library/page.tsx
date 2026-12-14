import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { allEvidence, stateOf, EVIDENCE_KINDS } from "@/lib/lib-evidence";
import { Chip, Flash, Kpi, KeyedSelect } from "@/components/ui";
import { EvidenceReview } from "@/components/EvidenceReview";

export const metadata = { title: "Evidence library" };
const STATES = ["Current", "Stale", "Awaiting review", "Rejected", "No date"] as const;

export default async function EvidenceLibrary({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const all = allEvidence(u).map((e) => ({ e, st: stateOf(e) }));
  const kind = (EVIDENCE_KINDS as readonly string[]).includes(sp.kind) ? sp.kind : "", state = (STATES as readonly string[]).includes(sp.state) ? sp.state : "";
  const shown = all.filter((x) => (!kind || x.e.kind === kind) && (!state || x.st === state));
  const count = (s: string) => all.filter((x) => x.st === s).length;
  return (
    <>
      <div className="head"><div><h1>Evidence library</h1><div className="sub">Evidence held against <Link href="/control-library">library controls</Link>, with where it came from, when it was collected, and whether it is current.</div></div></div>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Current" v={count("Current")} h="Accepted and within its valid-until date" />
        <Kpi l="Stale" v={count("Stale")} h="Past its valid-until date" />
        <Kpi l="Awaiting review" v={count("Awaiting review")} h="Not used until accepted" />
        <Kpi l="Without a collection date" v={count("No date")} />
      </div>
      <form method="get" className="card row" style={{ gap: 8 }}>
        <label className="f">Kind<KeyedSelect name="kind" defaultValue={kind}><option value="">All</option>{EVIDENCE_KINDS.map((k) => <option key={k}>{k}</option>)}</KeyedSelect></label>
        <label className="f">State<KeyedSelect name="state" defaultValue={state}><option value="">All</option>{STATES.map((k) => <option key={k}>{k}</option>)}</KeyedSelect></label>
        <button className="sm auto">Filter</button>
        <a className="btn sm" href={`/api/evidence-library/csv?${new URLSearchParams({ ...(kind ? { kind } : {}), ...(state ? { state } : {}) })}`}>Download CSV</a>
      </form>
      <div className="card tight"><div className="tw"><table>
        <thead><tr><th scope="col">Evidence</th><th scope="col">Control</th><th scope="col">Collected and valid</th><th scope="col">State</th></tr></thead>
        <tbody>{shown.length === 0 ? <tr><td colSpan={4} className="small mut">No evidence matches.</td></tr> : shown.map(({ e, st }) => (
          <tr key={e.id}>
            <td>{e.title}<div className="small mut">{e.kind}{e.source_product ? ` · from ${e.source_product}` : ""}{e.system ? ` · ${e.system}` : ""}{e.reference ? ` · ${e.reference}` : ""}</div></td>
            <td className="small"><Link href={`/control-library/${e.control_id}`}><span className="mono">{e.control_ref}</span> {e.control_title}</Link></td>
            <td className="small">{e.collected_on ?? "no date"}{e.valid_until ? ` to ${e.valid_until}` : ""}</td>
            <td className="small"><Chip v={st} tone={st === "Current" ? "ok" : st === "Rejected" ? "" : "warn"} />{!!u.is_admin && e.review === "Awaiting review" && <EvidenceReview id={e.id} back="/evidence-library" label={e.title} />}</td>
          </tr>))}</tbody>
      </table></div></div>
    </>
  );
}
