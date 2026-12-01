import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { systemControls } from "@/lib/systems";
import { registration } from "@/lib/registration";
import { fr26, FR26_SOURCE, frParamFill } from "@/lib/fedramp26";
import { fillFrParamsAction } from "@/app/actions";
import { EDITOR_ROLES } from "@/lib/rmf";
import { frProfile, frRules, frKsis, ksiCoverage, type FrRule } from "@/lib/fedramp26-core";
import { bareId } from "@/lib/rev";
import { Back, Chip, Flash, Hidden, Kpi } from "@/components/ui";

export const metadata = { title: "FedRAMP 2026" };

const FORCE_TONE: Record<string, string> = { MUST: "bad", "MUST NOT": "bad", SHOULD: "warn", "SHOULD NOT": "warn", MAY: "" };
const AFFECTS = ["Providers", "Agencies", "Assessors", "FedRAMP"] as const;

export default async function FedRAMP2026({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/fedramp`;
  const d = fr26();
  const reg = registration(sys.id);
  const prof = frProfile(reg.fr_type, reg.fr_path, reg.fr_class);
  const who = (AFFECTS as readonly string[]).includes(sp.affects) ? sp.affects : sp.affects === "all" ? "all" : "Providers";
  const force = ["MUST", "SHOULD", "MAY"].includes(sp.force) ? sp.force : "";
  const all = prof ? frRules(d, prof) : [];
  const rules = all.filter((r) => (who === "all" || r.affects.includes(who)) && (!force || r.force.startsWith(force)));
  const byProc = rules.reduce<Map<string, FrRule[]>>((m, r) => m.set(r.process, [...(m.get(r.process) ?? []), r]), new Map());
  const included = new Set(systemControls(sys.id).filter((r) => r.included).map((r) => r.control_id));
  // KSI mappings use Rev. 5 IDs; a Rev. 4 system's controls carry the revision prefix.
  const ksis = ksiCoverage(frKsis(d, prof?.cls ?? null), new Set([...included].map(bareId)));
  const q = (o: Record<string, string>) => `${back}?${new URLSearchParams({ affects: who, ...(force ? { force } : {}), ...o })}`;
  const fill = frParamFill(sys.id);
  const count = (f: string) => all.filter((r) => r.affects.includes("Providers") && r.force.startsWith(f)).length;
  return (
    <>
      <Flash sp={sp} />
      <div className="card">
        <h2>FedRAMP Consolidated Rules for 2026</h2>
        <p className="small">Release <a href={FR26_SOURCE.releaseUrl} target="_blank" rel="noreferrer">{d.info.version}</a> (updated {d.info.last_updated}), bundled unchanged from FedRAMP&apos;s rules repository and checked against its schema. Rules are listed with their force, status and effective dates as published; RAMP doesn&apos;t judge whether they are met.</p>
        {prof ? <p className="small"><b>Certification profile:</b> <Chip v={prof.type} tone="info" /> <Chip v={`${prof.path} path`} tone="info" /> <Chip v={`Class ${prof.cls}`} tone="info" /></p>
          : <div className="note">Record the system&apos;s FedRAMP certification type, path and class in its <Link href={`/systems/${sys.id}/prepare`}>registration profile</Link> to list the rules that apply. The rules don&apos;t map classes to impact levels, so RAMP doesn&apos;t infer one.</div>}
      </div>
      <div className="card row" style={{ alignItems: "center" }}>
        <p className="small" style={{ margin: 0, flex: 1 }}><b>Parameter values.</b> {sys.control_rev === "rev4" ? "FedRAMP 2026 gives values by Rev. 5 parameter IDs, so they don't apply to this Rev. 4 system."
          : <>FedRAMP 2026 gives values for {fill.available} parameter(s){prof ? ` (with Class ${prof.cls}'s own)` : ""}. {fill.total ? `${fill.total} blank parameter(s) in ${fill.controls.length} of this system's selected controls can be filled from them; values already set stay.` : "Every one of them in this system's selected controls already has a value, or the controls aren't selected."}</>}</p>
        {can(EDITOR_ROLES) && fill.total > 0 && <form action={fillFrParamsAction}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button className="auto">Fill {fill.total} blank parameter{fill.total === 1 ? "" : "s"}</button></form>}
      </div>
      {prof && <>
        <div className="grid g4">
          <Kpi l="Rules for providers" v={all.filter((r) => r.affects.includes("Providers")).length} h={`${all.length} for all parties`} />
          <Kpi l="MUST / MUST NOT" v={count("MUST")} />
          <Kpi l="SHOULD / SHOULD NOT" v={count("SHOULD")} />
          <Kpi l="MAY" v={count("MAY")} />
        </div>
        <div className="card">
          <h2>Process rules (FRR) <a className="btn sm" style={{ float: "right" }} href={`/api/systems/${sys.id}/export/fedramp-rules.csv`}>CSV</a></h2>
          <div className="actions small" style={{ marginBottom: 8 }}>
            <span>Affects:</span>{[...AFFECTS, "all"].map((a) => <Link key={a} className={`btn sm ${who === a ? "pri" : ""}`} href={q({ affects: a })}>{a === "all" ? "Anyone" : a}</Link>)}
            <span style={{ marginLeft: 12 }}>Force:</span>{["", "MUST", "SHOULD", "MAY"].map((f) => <Link key={f || "any"} className={`btn sm ${force === f ? "pri" : ""}`} href={`${back}?${new URLSearchParams({ affects: who, ...(f ? { force: f } : {}) })}`}>{f || "Any"}</Link>)}
          </div>
          {!rules.length && <p className="small mut">No rules match.</p>}
          {[...byProc.entries()].map(([proc, rs]) => {
            const e = rs[0].effective;
            return (
              <details key={proc} style={{ marginBottom: 8 }}>
                <summary><b>{rs[0].processName}</b> <span className="mono small">{proc}</span> <span className="small mut">· {rs.length} rule(s){rs[0].processStatus && rs[0].processStatus !== "stable" ? ` · ${rs[0].processStatus}` : ""}{e ? ` · ${e.is}${e.obtain ? `, obtain by ${e.obtain}` : ""}${e.maintain ? `, maintain from ${e.maintain}` : ""}${e.grace ? `, grace to ${e.grace}${e.graceUntilNextAssessment ? " or the next assessment" : ""}` : ""}` : ""}</span></summary>
                {e?.status && <p className="small mut" style={{ margin: "4px 0" }}>{e.status}</p>}
                <div className="tw"><table className="small">
                  <thead><tr><th scope="col">Rule</th><th scope="col">Force</th><th scope="col">Statement</th><th scope="col">Timeframe</th><th scope="col">Affects</th></tr></thead>
                  <tbody>{rs.map((r) => (
                    <tr key={r.path}><th scope="row" className="mono" style={{ whiteSpace: "nowrap", fontWeight: 400 }} title={r.path}>{r.id}<div className="mut" style={{ fontFamily: "inherit" }}>{r.name}</div></th>
                      <td><Chip v={r.force} tone={FORCE_TONE[r.force] ?? ""} /></td><td style={{ maxWidth: 560 }}>{r.statement}{r.controls.length > 0 && <div className="mut">Controls: {r.controls.join(", ")}</div>}</td>
                      <td>{r.timeframe}</td><td>{r.affects.join(", ")}</td></tr>))}</tbody>
                </table></div>
              </details>
            );
          })}
        </div>
      </>}
      <div className="card">
        <h2>Key Security Indicators (KSI)</h2>
        <p className="small">{prof?.type === "20x" ? "These apply to 20x certifications: FRC-CSX-MAS has providers apply all KSIs within the minimum assessment scope, and SDR-CSX-KSI has the Security Decision Record summarize each applicable one."
          : "KSIs are addressed by 20x certifications (rules FRC-CSX-MAS and SDR-CSX-KSI); for this system they are shown for reference."}{" "}The controls count shows how many of each indicator&apos;s mapped controls are selected on this system. A mapping signals where to look; it doesn&apos;t show the indicator is met.</p>
        <div className="tw"><table className="small">
          <thead><tr><th scope="col">Indicator</th><th scope="col">Statement{prof ? ` (Class ${prof.cls})` : ""}</th><th scope="col" className="num">Mapped controls selected</th><th scope="col">Not selected</th></tr></thead>
          <tbody>{ksis.map((k) => (
            <tr key={k.id}><th scope="row" className="mono" style={{ whiteSpace: "nowrap", fontWeight: 400 }} title={k.path}>{k.id}<div className="mut" style={{ fontFamily: "inherit" }}>{k.name}</div></th>
              <td style={{ maxWidth: 520 }}>{k.statement ?? <span className="mut">{prof ? `The release gives no statement for Class ${prof.cls}.` : "Varies by class; record the system's class to see it."}</span>}</td>
              <td className="num">{k.onSystem.length} of {k.controls.length}</td><td className="mono">{k.missing.join(", ")}</td></tr>))}</tbody>
        </table></div>
      </div>
    </>
  );
}
