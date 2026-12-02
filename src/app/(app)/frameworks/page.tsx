import { requireModule } from "@/lib/modules";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { bundle, reqs } from "@/lib/frameworks";
import { SET_NAMES, type SetId } from "@/lib/frameworks-core";
import { Chip } from "@/components/ui";
import { ReqBody } from "@/components/FwReq";

export const metadata = { title: "800-171 and CMMC" };

const SETS: SetId[] = ["l1", "l2", "l3", "r2", "r3"];
const ABOUT: Record<SetId, string> = {
  l1: "The 15 requirements of FAR 52.204-21(b)(1)(i)-(xv) for Federal contract information (32 CFR 170.14(c)(2)). Each is assessed with the SP 800-171A objectives of the SP 800-171 R2 requirement it maps to (32 CFR 170.15(c)(1), Table 2), reading FCI for CUI. Every requirement must be MET; POA&Ms are not permitted. Self-assessed annually.",
  l2: "Identical to the 110 requirements of NIST SP 800-171 R2 (32 CFR 170.14(c)(3)), assessed with the 320 objectives of SP 800-171A (June 2018). Scored from 110 down to -203 (32 CFR 170.24(c)(2)). Conditional status needs a score of at least 88 with only POA&M-eligible gaps, closed out within 180 days (32 CFR 170.21). Self or C3PAO assessment every three years.",
  l3: "24 selected NIST SP 800-172 (Feb 2021) requirements with DoD-defined parameters (32 CFR 170.14(c)(4), Table 1), one point each. Assessed by DCMA DIBCAC with SP 800-172A; a Final Level 2 (C3PAO) with a score of 110 is a prerequisite (32 CFR 170.18). The assessment objectives of SP 800-172A are not bundled here.",
  r2: "NIST SP 800-171 Rev 2 (February 2020, with updates as of January 28, 2021): 110 basic and derived requirements in 14 families, with the SP 800-171A (June 2018) objectives and examine, interview and test methods.",
  r3: "NIST SP 800-171 Rev 3 with the SP 800-171A Rev 3 objectives: 97 requirements in 17 families (33 withdrawn), organization-defined parameters, and the SP 800-53 Rev 5 controls each requirement is drawn from.",
};

export default async function Frameworks({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  requireModule("frameworks");
  const sp = await searchParams;
  const set: SetId = SETS.includes(sp.set as SetId) ? (sp.set as SetId) : "l2";
  const b = bundle();
  const list = reqs(set, true);
  const fams = [...new Map(list.map((r) => [r.family, r.familyTitle])).entries()];
  const q = (sp.q ?? "").trim().toLowerCase();
  const fam = q ? null : sp.family && fams.some(([f]) => f === sp.family) ? sp.family : null;
  const shown = list.filter((r) => (!fam || r.family === fam) && (!q || `${r.id} ${r.title} ${r.text} ${r.objectives.map((o) => o.text).join(" ")}`.toLowerCase().includes(q)));
  const link = (o: Record<string, string>) => `/frameworks?${new URLSearchParams({ set, ...o })}`;
  const l2 = set === "l2" ? reqs("l2") : [];
  return (
    <>
      <div className="head">
        <div><h1>NIST SP 800-171 and CMMC</h1><div className="sub">Requirements, assessment objectives and CMMC scoring from the official sources listed below, bundled for offline use.</div></div>
      </div>
      <nav className="actions" aria-label="Framework" style={{ marginBottom: 12 }}>
        {SETS.map((x) => <Link key={x} className={`btn sm ${x === set ? "pri" : ""}`} href={`/frameworks?set=${x}`} aria-current={x === set ? "page" : undefined}>{SET_NAMES[x]}</Link>)}
      </nav>
      <div className="card">
        <h2>{SET_NAMES[set]}</h2>
        <p style={{ margin: 0 }}>{ABOUT[set]}</p>
        {set === "r3" && <p className="small" style={{ margin: "8px 0 0" }}><Link href="/frameworks/odp">Organization values for the Rev 3 parameters</Link>: record them once, and each system&apos;s plan can start from them.</p>}
        {set === "l2" && (
          <p className="small mut" style={{ margin: "8px 0 0" }}>
            Point values (32 CFR 170.24(c)(2)(i)(B)): {l2.filter((r) => r.points === 5 && !r.partial).length} requirements at 5, {l2.filter((r) => r.points === 3).length} at 3,
            {" "}{l2.filter((r) => r.points === 1).length} at 1, {l2.filter((r) => r.partial).length} at 3 or 5 depending on how they are implemented, and the SSP requirement with none.
            {" "}{l2.filter((r) => r.poam).length} may be on a POA&amp;M, plus SC.L2-3.13.11 when encryption is employed but not FIPS-validated.
          </p>
        )}
        <p className="small" style={{ margin: "8px 0 0" }}>To record which of these a system must meet, and to assess it, open the system and choose <b>Frameworks</b>.</p>
      </div>
      <form className="card row" method="get">
        <input type="hidden" name="set" value={set} />
        <label className="f" style={{ flex: 3 }}>Search {SET_NAMES[set]}<input name="q" defaultValue={sp.q} placeholder="Identifier, title, requirement or objective text" /></label>
        <button className="auto" style={{ marginBottom: 10 }}>Search</button>
      </form>
      <div className="grid" style={{ gridTemplateColumns: "240px 1fr" }}>
        <nav className="card" style={{ padding: 8 }} aria-label="Families">
          <Link href={link({})} style={{ display: "block", padding: "4px 8px", borderRadius: 6, fontWeight: !fam && !q ? 700 : 400, background: !fam && !q ? "var(--pri-soft)" : undefined }}>All ({list.filter((r) => !r.withdrawn).length})</Link>
          {fams.map(([f, t]) => <Link key={f} href={link({ family: f })} style={{ display: "block", padding: "4px 8px", borderRadius: 6, fontWeight: f === fam ? 700 : 400, background: f === fam ? "var(--pri-soft)" : undefined }}><span className="mono">{set === "l1" || set === "l2" || set === "l3" ? b.r2.families.find((x) => x.id === f)?.dd ?? f : f}</span> {t}</Link>)}
        </nav>
        <div className="card">
          {q && <p className="small mut" style={{ marginTop: 0 }}>{shown.length} match{shown.length === 1 ? "" : "es"} for “{sp.q}”.</p>}
          {shown.map((r) => r.withdrawn ? (
            <div key={r.id} className="small mut" style={{ padding: "4px 0" }}><span className="mono">{r.id}</span> withdrawn: {r.withdrawn.how.toLowerCase()} {r.withdrawn.to.join(", ") || "—"}</div>
          ) : (
            <details key={r.id}>
              <summary><span className="mono">{r.id}</span> {r.title ? <>{r.title} <span className="mut" style={{ fontWeight: 400 }}>· {r.text.slice(0, 110)}{r.text.length > 110 ? "…" : ""}</span></> : <span style={{ fontWeight: 400 }}>{r.text.slice(0, 160)}{r.text.length > 160 ? "…" : ""}</span>}
                {" "}{r.points != null && set === "l2" && <Chip v={r.ssp ? "SSP" : r.partial ? "3 or 5 pts" : `${r.points} pt${r.points === 1 ? "" : "s"}`} tone={r.points >= 5 ? "bad" : r.points >= 3 ? "warn" : "info"} />}
                {" "}{(set === "l2" || set === "l3") && r.excluded && <Chip v="No POA&M" tone="bad" />}
              </summary>
              <ReqBody r={r} set={set} />
            </details>
          ))}
          {!shown.length && <div className="empty">Nothing matches.</div>}
        </div>
      </div>
      <div className="card">
        <h2>Sources</h2>
        <p className="small mut" style={{ marginTop: 0 }}>Built {b.built} with <span className="mono">scripts/build-frameworks.mjs</span>, which checks the counts each source states (requirements, objectives, the 32 CFR 170.24 point lists and the 170.21 POA&amp;M rules) before writing the bundle.</p>
        <table>
          <thead><tr><th scope="col">Source</th><th scope="col">Retrieved</th><th scope="col">SHA-256</th></tr></thead>
          <tbody>{b.sources.map((x) => (
            <tr key={x.key}>
              <td><b>{x.title}</b>{x.version && <span className="small mut"> · version {x.version}</span>}<div className="small mono" style={{ wordBreak: "break-all" }}>{x.url}</div>{x.note && <div className="small mut">{x.note}</div>}</td>
              <td className="nowrap">{x.retrieved}</td><td className="small mono" style={{ wordBreak: "break-all" }}>{x.sha256}</td>
            </tr>
          ))}</tbody>
        </table>
        <p className="small mut">{b.cmmc.far_clause}. 32 CFR Part 170 and FAR 52.204-21 as published in the eCFR on the dates shown in their links.</p>
      </div>
    </>
  );
}
