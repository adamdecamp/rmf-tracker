import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { incidentsFor, statusOf, catName, reportTone, timeLeft, INCIDENT_ROLES } from "@/lib/incidents";
import { IncidentForm } from "@/components/IncidentForm";
import { exercisesFor, resultTone, EXERCISE_KINDS, RESULTS } from "@/lib/ir-exercise";
import { artifactChoices } from "@/lib/artifacts";
import { recordIrExercise } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi, KeyedSelect, fmtDate } from "@/components/ui";

export const metadata = { title: "Incidents" };


export default async function Incidents({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const list = incidentsFor(sys.id);
  const now = Date.now();
  const rows = list.map((i) => ({ i, r: statusOf(i, now) }));
  const open = rows.filter((x) => x.i.stage !== "Closed");
  const exercises = exercisesFor(sys.id);
  const editor = can([...INCIDENT_ROLES]);
  const arts = editor ? artifactChoices(sys.id, [], "Incident Response Plan") : [];
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Open" v={open.length} h={`${list.length - open.length} closed`} />
        <Kpi l="Reports overdue (IR-6)" v={open.filter((x) => x.r.state === "Overdue").length} h="Past the reporting deadline with no report recorded" />
        <Kpi l="PII involved" v={open.filter((x) => x.i.pii).length} h="Open incidents that may be breaches" />
        <Kpi l="Reported late" v={rows.filter((x) => x.r.state === "Reported late").length} h="All time" />
      </div>
      <div className="card tight">
        <table>
          <thead><tr><th scope="col">#</th><th scope="col">Incident</th><th scope="col">Category</th><th scope="col">Stage</th><th scope="col">Detected (UTC)</th><th scope="col">External report</th></tr></thead>
          <tbody>{rows.map(({ i, r }) => (
            <tr key={i.id}>
              <td>{i.id}</td>
              <td><Link href={`/systems/${sys.id}/incidents/${i.id}`}><b>{i.title}</b></Link>{!!i.pii && <> <Chip v="PII" tone="bad" /></>}<div className="small mut">{i.impact} impact</div></td>
              <td className="small">{catName(i.category)}</td>
              <td><Chip v={i.stage} tone={i.stage === "Closed" ? "ok" : undefined} /></td>
              <td className="small nowrap">{i.detected_at.slice(0, 16).replace("T", " ")}</td>
              <td className="small"><Chip v={r.state} tone={reportTone(r.state)} />{r.state === "Due" && timeLeft(r.minutesLeft)}{i.report_ref && <div className="mut">{i.report_to} · {i.report_ref}</div>}</td>
            </tr>
          ))}</tbody>
        </table>
        {!list.length && <div className="empty">No incidents recorded.</div>}
      </div>
      {editor && (
        <div className="card">
          <h2>Record an incident or reportable event (IR-5, IR-6)</h2>
          <p className="small mut">Reporting deadlines run from the detection time. Set them under Settings &amp; data to match your CSSP or component requirements.</p>
          <IncidentForm sysId={sys.id} back={`/systems/${sys.id}/incidents`} />
        </div>
      )}
      <div className="card tight" id="exercises">
        <h2 style={{ padding: "10px 12px 0" }}>Incident response tests and exercises (IR-3)</h2>
        <p className="small mut" style={{ padding: "0 12px" }}>Each one counts on the system&apos;s IR-3 recurring review, when it has one, so the next exercise falls due from it.</p>
        <table>
          <thead><tr><th scope="col">Date</th><th scope="col">Exercise</th><th scope="col">Result</th><th scope="col">Gaps found</th><th scope="col">Follow-up</th></tr></thead>
          <tbody>{exercises.map((x) => (
            <tr key={x.id}>
              <td className="nowrap">{fmtDate(x.exercise_date)}</td>
              <td>{x.kind}{!!x.coordinated && <> <Chip v="Coordinated with related plans" tone="info" /></>}<div className="small mut">{x.scenario}</div>{x.participants && <div className="small mut">Participants: {x.participants}</div>}</td>
              <td><Chip v={x.result} tone={resultTone(x.result)} /></td>
              <td className="small" style={{ whiteSpace: "pre-wrap" }}>{x.findings || "—"}</td>
              <td className="small">{x.poam_id && <div><Link href={`/systems/${sys.id}/poam/${x.poam_id}`}>POA&amp;M #{x.poam_id}</Link></div>}{x.artifact_id && <div><a href={`/api/artifacts/${x.artifact_id}`}>{x.artifact_title}</a></div>}{x.review_event_id && <div className="mut">Counted on Reviews</div>}<div className="mut">by {x.recorded_by_name ?? "—"}</div></td>
            </tr>
          ))}</tbody>
        </table>
        {!exercises.length && <div className="empty">No incident response tests or exercises recorded.</div>}
      </div>
      {editor && (
        <form action={recordIrExercise} className="card">
          <Back to={`/systems/${sys.id}/incidents#exercises`} /><Hidden name="system_id" value={sys.id} />
          <h2>Record a test or exercise (IR-3)</h2>
          <div className="row">
            <label className="f">Date<input type="date" name="exercise_date" required max={today} /></label>
            <label className="f">Kind<KeyedSelect name="kind">{EXERCISE_KINDS.map((k) => <option key={k}>{k}</option>)}</KeyedSelect></label>
            <label className="f">Result<KeyedSelect name="result">{RESULTS.map((k) => <option key={k}>{k}</option>)}</KeyedSelect></label>
            <label className="f" style={{ flex: 2 }}>Participants<input name="participants" placeholder="Roles or names" /></label>
          </div>
          <label className="f">Scenario<input name="scenario" required placeholder="For example: ransomware on the file servers reported by the CSSP on a weekend" /></label>
          <label className="f">Gaps found and lessons learned<textarea name="findings" style={{ minHeight: 50 }} /></label>
          <div className="row">
            <label className="f" style={{ flex: 2 }}>After-action report<KeyedSelect name="artifact_id"><option value="">— none —</option>{arts.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</KeyedSelect></label>
            <label className="chk auto"><input type="checkbox" name="coordinated" /> Coordinated with the related plans (IR-3(2))</label>
            <label className="chk auto"><input type="checkbox" name="make_poam" /> Open a POA&amp;M item for the gaps</label>
          </div>
          <button className="pri sm">Record exercise</button>
        </form>
      )}
    </>
  );
}
