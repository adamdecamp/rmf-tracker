import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { facilitiesAcross, classifiedWithoutFacility, facilityFilterOf, facilityMatches, facilityCsvRow, FACILITY_FILTERS } from "@/lib/facility";
import { Chip, Kpi } from "@/components/ui";

import { systemIdsUnder } from "@/lib/orgs";
import { UnitFilter } from "@/components/UnitFilter";
export const metadata = { title: "Facilities (all systems)" };
export const dynamic = "force-dynamic";

export default async function Facilities({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const show = facilityFilterOf(sp.show);
  const today = new Date().toISOString().slice(0, 10);
  const unit = Number(sp.unit) || null;
  const under = unit ? systemIdsUnder(unit) : null;
  const mine = sp.mine === "1";
  const all = facilitiesAcross(u).filter((x) => (!under || under.has(x.s.id)) && (!mine || x.f.owner_id === u.id));
  // Filter links and the CSV keep the unit.
  const qs = (show: string) => { const p = new URLSearchParams(); if (show !== "attention") p.set("show", show); if (unit) p.set("unit", String(unit)); if (mine) p.set("mine", "1"); const s = p.toString(); return s ? `?${s}` : ""; };
  const rows = all.filter((x) => facilityMatches(x.f, x.k, show, today));
  const back = "/facilities";
  const missing = classifiedWithoutFacility(u);
  return (
    <>
      <div className="head"><div><h1>Facilities</h1><div className="sub">Facilities in use on every system you can see, with their approval for classified processing, soonest review first (PE-2, PE-3). Each system keeps its own list under its inventory.</div></div></div>
      <UnitFilter unit={unit} keep={show === "attention" ? {} : { show }} />
      <div className="grid g4">
        <Kpi l="In use" v={all.length} />
        <Kpi l="Not approved" v={all.filter((x) => x.k.tone === "bad").length} h="For a classified system: not approved at its level, or review past due" />
        <Kpi l="Review due within 90 days" v={all.filter((x) => facilityMatches(x.f, x.k, "review", today)).length} />
        <Kpi l="Systems" v={new Set(all.map((x) => x.s.id)).size} />
      </div>
      {missing.length > 0 && (
        <div className="card">
          <h2>Classified systems with no facility recorded <span className="small mut" style={{ fontWeight: 400 }}>{missing.length}</span></h2>
          <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>{missing.map((s) => <li key={s.id}><Link href={`/systems/${s.id}/inventory/facilities`}>{s.name}</Link> ({s.classification})</li>)}</ul>
        </div>
      )}
      <div className="card">
        <nav className="actions" aria-label="Show facilities" style={{ marginBottom: 8 }}>
          {FACILITY_FILTERS.map(([k, label]) => (
            <Link key={k} className={`btn sm ${k === show ? "pri" : ""}`} aria-current={k === show ? "page" : undefined} href={`${back}${qs(k)}`}>{label} ({all.filter((x) => facilityMatches(x.f, x.k, k, today)).length})</Link>
          ))}
          <a className="btn sm" href={`/api/facilities/csv?show=${show}${unit ? `&unit=${unit}` : ""}${mine ? "&mine=1" : ""}`}>Download CSV</a>
          <Link className={`btn sm ${mine ? "pri" : ""}`} aria-pressed={mine} href={`${back}${(() => { const p = new URLSearchParams(); if (show !== "attention") p.set("show", show); if (unit) p.set("unit", String(unit)); if (!mine) p.set("mine", "1"); const s = p.toString(); return s ? `?${s}` : ""; })()}`}>Owned by me ({facilitiesAcross(u).filter((x) => x.f.owner_id === u.id && (!under || under.has(x.s.id)) && facilityMatches(x.f, x.k, show, today)).length})</Link>
        </nav>
        {rows.length === 0 ? <p className="small mut">No facilities match.</p> : (
          <div className="tx"><table>
            <thead><tr><th scope="col">System</th><th scope="col">Facility</th><th scope="col">Approved for</th><th scope="col">Review due</th><th scope="col">Status</th></tr></thead>
            <tbody>{rows.map(({ s, f, k }) => (
              <tr key={`${s.id}-${f.id}`}>
                <td><Link href={`/systems/${s.id}/inventory/facilities`}>{s.acronym || s.name}</Link><div className="small mut">{s.classification || "Classification not set"}</div></td>
                <td>{f.name}<div className="small mut">{[f.location, f.kind, f.owner_name && `owner ${f.owner_name}`].filter(Boolean).join(" · ")}</div></td>
                <td>{f.approved_level || <span className="mut">Not recorded</span>}{f.approval_ref && <div className="small mut">{f.approval_ref}</div>}</td>
                <td>{f.review_due ?? <span className="mut">None</span>}</td>
                <td><Chip v={facilityCsvRow(f, k)[9]} tone={k.tone} />{(k.problems.length > 0 || k.warnings.length > 0) && <ul className="small" style={{ paddingLeft: 16, margin: "4px 0 0" }}>{[...k.problems, ...k.warnings].map((x, i) => <li key={i}>{x}</li>)}</ul>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
