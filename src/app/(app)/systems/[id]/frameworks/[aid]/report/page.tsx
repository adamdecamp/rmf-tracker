import Link from "next/link";
import { notFound } from "next/navigation";
import { loadSystem } from "@/lib/page";
import { getSetting } from "@/lib/db";
import { fwAssessment, fwView } from "@/lib/frameworks";
import { scopePicture } from "@/lib/cmmc-scope";
import { summaryLine } from "@/lib/cmmc-scope-core";
import { PrintButton } from "@/components/PrintButton";

export const metadata = { title: "Assessment report" };

/** A printable record of an 800-171 or CMMC assessment: what was assessed, by whom, the result and why, and every requirement. */
export default async function FwReport({ params }: { params: Promise<{ id: string; aid: string }> }) {
  const { aid } = await params;
  const { sys } = await loadSystem(params);
  const a = fwAssessment(Number(aid));
  if (!a || a.system_id !== sys.id) notFound();
  const v = fwView(a);
  const { t, score: s, outcome: o, life } = v;
  const recorded = a.status === "Completed" ? (a.outcome === "Final" || a.outcome === "Conditional" ? `${a.outcome} ${t.status}` : a.outcome === "None" ? "No CMMC status" : o.label) : `In progress (so far: ${o.label})`;
  const sc = t.level ? scopePicture(sys.id, t.level) : null;
  const ded = new Map(s.deductions.map((d) => [d.id, d.points]));
  const fams = [...new Map(v.reqs.map((r) => [r.family, r.familyTitle])).entries()];
  const facts: [string, string][] = [
    ["Assessment", a.name], ["Assessed against", `${t.label} (${t.cite})`], ["System", `${sys.name}${sys.acronym ? ` (${sys.acronym})` : ""}`],
    ["CMMC Assessment Scope", a.scope || "Not recorded"], ...(sc ? [["Asset categories", summaryLine(sc.summary)] as [string, string]] : []),
    ["CAGE codes", a.cage_codes || "—"], ["Assessor", a.assessor || "—"], ["Assessment unique identifier", a.assessment_uid || "—"], ["System security plan", a.ssp_ref || "—"],
    ["Status", a.status], ["Assessed on", a.assessed_on ?? "—"],
    ...(t.level ? [["CMMC Status Date", a.status_date ?? "—"], ["POA&M closeout", a.closeout_on ?? (life.closeoutDue ? `due by ${life.closeoutDue}` : "—")], ["Valid until", life.validUntil ?? "—"]] as [string, string][] : []),
  ];
  return (
    <div style={{ maxWidth: 960 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}><PrintButton /><Link className="btn sm" href={`/systems/${sys.id}/frameworks/${a.id}`}>Back to the assessment</Link></div>
      <h2 className="doc-title">{t.level ? "CMMC" : "NIST SP 800-171"} Assessment Report</h2>
      <p>{getSetting("org_name")} · generated {new Date().toISOString().slice(0, 10)}</p>
      <h2>1. Assessment</h2>
      <table className="small"><tbody>{facts.map(([k, x]) => <tr key={k}><th scope="row" style={{ width: 240 }}>{k}</th><td style={{ whiteSpace: "pre-wrap" }}>{x}</td></tr>)}</tbody></table>
      <h2>2. Result: {recorded}</h2>
      <p>{s.total} requirements: {s.met} MET, {s.notMet} NOT MET, {s.na} N/A{s.unassessed ? `, ${s.unassessed} not assessed` : ""}.{s.max != null && <> Score <b>{s.score} of {s.max}</b>{t.level ? `; Conditional status needs ${o.needed ?? Math.ceil(s.max * 0.8 - 1e-9)}` : " with the 32 CFR 170.24 values"}.</>}</p>
      {o.why.length > 0 && <ul>{o.why.map((w, i) => <li key={i}>{w}</li>)}</ul>}
      {o.ineligible.length > 0 && <><h3>NOT MET requirements that may not be on a POA&amp;M</h3><ul className="small">{o.ineligible.map((x) => <li key={x.id}><b>{x.id}</b>: {x.why}</li>)}</ul></>}
      {s.deductions.length > 0 && <p className="small">Points deducted: {s.deductions.map((d) => `${d.id} ${d.points}${d.partial ? " (partially effective)" : ""}`).join(", ")}.</p>}
      {t.level && (
        <>
          <h2>3. Affirmations</h2>
          {v.affirmations.length ? <table className="small"><thead><tr><th scope="col">Date</th><th scope="col">For</th><th scope="col">Affirming Official</th></tr></thead><tbody>{v.affirmations.map((x) => <tr key={x.id}><td>{x.affirmed_on}</td><td>{x.occasion}</td><td>{x.official}, {x.official_title} ({x.contact})</td></tr>)}</tbody></table> : <p>None recorded.</p>}
        </>
      )}
      <h2>{t.level ? 4 : 3}. Requirements</h2>
      {fams.map(([f, title]) => (
        <div key={f}>
          <h3>{title}</h3>
          <table className="small">
            <thead><tr><th scope="col" style={{ width: 130 }}>Requirement</th><th scope="col">Result</th>{s.max != null && <th scope="col">Deducted</th>}<th scope="col">Notes</th><th scope="col">POA&amp;M</th></tr></thead>
            <tbody>{v.reqs.filter((r) => r.family === f).map((r) => {
              const res = v.res.get(r.id);
              const objs = Object.entries(JSON.parse(res?.objectives ?? "{}") as Record<string, string>);
              return (
                <tr key={r.id} style={{ breakInside: "avoid" }}>
                  <td><b>{r.id}</b>{r.title && <div>{r.title}</div>}</td>
                  <td>{res?.result ?? "Not assessed"}{res?.partial ? " (partially effective)" : ""}{objs.length > 0 && <div className="mut">{objs.map(([k, x]) => `${k} ${x}`).join("; ")}</div>}</td>
                  {s.max != null && <td>{res?.result === "NOT MET" ? ded.get(r.id) ?? 0 : ""}</td>}
                  <td style={{ whiteSpace: "pre-wrap" }}>{res?.note ?? ""}</td>
                  <td>{res?.poam_id ? `#${res.poam_id}${res.poam_status ? ` (${res.poam_status})` : ""}` : ""}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
