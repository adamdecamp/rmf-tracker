import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { certsAcross, certFilterOf, certMatches, CERT_FILTERS, EXPIRY_WARN_DAYS } from "@/lib/certs";
import { Chip, Kpi } from "@/components/ui";

import { systemIdsUnder } from "@/lib/orgs";
import { UnitFilter } from "@/components/UnitFilter";
export const metadata = { title: "PKI certificates (all systems)" };
export const dynamic = "force-dynamic";

const STATE_TONE: Record<string, string> = { OK: "ok", Expiring: "warn", Expired: "bad", Attention: "warn" };

export default async function Certificates({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const show = certFilterOf(sp.show);
  const unit = Number(sp.unit) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const mine = sp.mine === "1";
  const every = certsAcross(u).filter((x) => !under || under.has(x.s.id));
  const all = every.filter((x) => !mine || x.c.owner_id === u.id);
  // Filter links and the CSV keep the unit.
  const qs = (show: string) => { const p = new URLSearchParams(); if (show !== "attention") p.set("show", show); if (unit) p.set("unit", String(unit)); if (mine) p.set("mine", "1"); const s = p.toString(); return s ? `?${s}` : ""; };
  const rows = all.filter((x) => certMatches(x.k, show, x.c));
  const back = "/certificates";
  return (
    <>
      <div className="head"><div><h1>PKI certificates</h1><div className="sub">Certificates in use on every system you can see, soonest expiry first (SC-12, SC-17). Each system keeps its own list under its cryptographic inventory.</div></div></div>
      <UnitFilter unit={unit} keep={show === "attention" ? {} : { show }} />
      <div className="grid g4">
        <Kpi l="In use" v={all.length} />
        <Kpi l="Expired" v={all.filter((x) => x.k.state === "Expired").length} />
        <Kpi l={`Expiring within ${EXPIRY_WARN_DAYS} days`} v={all.filter((x) => x.k.state === "Expiring").length} />
        <Kpi l="Need attention" v={all.filter((x) => x.k.tone !== "ok").length} h="Expired, expiring, weak keys or issuer questions" />
      </div>
      <div className="card">
        <nav className="actions" aria-label="Show certificates" style={{ marginBottom: 8 }}>
          {CERT_FILTERS.map(([k, label]) => (
            <Link key={k} className={`btn sm ${k === show ? "pri" : ""}`} aria-current={k === show ? "page" : undefined} href={`${back}${qs(k)}`}>{label} ({all.filter((x) => certMatches(x.k, k, x.c)).length})</Link>
          ))}
          <a className="btn sm" href={`/api/certificates/csv?show=${show}${unit ? `&unit=${unit}` : ""}${mine ? "&mine=1" : ""}`}>Download CSV</a>
          <Link className={`btn sm ${mine ? "pri" : ""}`} aria-current={mine ? "true" : undefined} href={`${back}${(() => { const p = new URLSearchParams(); if (show !== "attention") p.set("show", show); if (unit) p.set("unit", String(unit)); if (!mine) p.set("mine", "1"); const s = p.toString(); return s ? `?${s}` : ""; })()}`}>Owned by me ({every.filter((x) => x.c.owner_id === u.id && certMatches(x.k, show, x.c)).length})</Link>
        </nav>
        {rows.length === 0 ? <p className="small mut">No certificates match.</p> : (
          <div className="tx"><table>
            <thead><tr><th scope="col">System</th><th scope="col">Where used</th><th scope="col">Subject and issuer</th><th scope="col">Expires</th><th scope="col">Status</th></tr></thead>
            <tbody>{rows.map(({ s, c, k }) => (
              <tr key={`${s.id}-${c.id}`}>
                <td><Link href={`/systems/${s.id}/crypto/certificates`}>{s.acronym || s.name}</Link></td>
                <td>{c.name}<div className="small mut">{[c.use, c.owner_name && `owner ${c.owner_name}`].filter(Boolean).join(" · ")}</div></td>
                <td className="small"><div className="mono" style={{ wordBreak: "break-all" }}>{c.subject || "Subject not recorded"}</div><div className="mut">Issued by {c.issuer_type || "?"}</div></td>
                <td>{c.not_after ?? <span className="mut">Not recorded</span>}{k.daysLeft !== null && <div className="small mut">{k.daysLeft < 0 ? `${-k.daysLeft} days ago` : `in ${k.daysLeft} days`}</div>}</td>
                <td><Chip v={k.state} tone={STATE_TONE[k.state]} />{(k.problems.length > 0 || k.warnings.length > 0) && <ul className="small" style={{ paddingLeft: 16, margin: "4px 0 0" }}>{[...k.problems, ...k.warnings].map((x, i) => <li key={i}>{x}</li>)}</ul>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
