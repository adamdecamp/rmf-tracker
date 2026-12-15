import { Back, Chip, Hidden } from "@/components/ui";
import type { PhaseView } from "@/lib/cap-core";

const TONE: Record<string, string> = { Done: "ok", Overdue: "bad", Planned: "", "Not planned": "warn", "In progress": "warn", "Not started": "", "Not needed": "" };

/**
 * The CMMC Assessment Process of a third-party assessment: its four phases, each milestone's planned date, date done and
 * owner. Editable in one form when `action` is given (staff on the assessment's page, or its assessor on theirs).
 */
export function CapTimeline({ phases, aid, back, action }: { phases: PhaseView[]; aid: number; back: string; action?: ((fd: FormData) => Promise<void>) | undefined }) {
  const current = phases.find((p) => p.state !== "Done" && p.state !== "Not needed");
  const overdue = phases.filter((p) => p.state !== "Not needed").flatMap((p) => p.milestones).filter((m) => m.state === "Overdue").length;
  const body = (
    <>
      <p className="small mut" style={{ marginTop: 0 }}>The CMMC Assessment Process (CAP) the C3PAO follows, in four phases. {current ? <>Now: <b>{current.label.replace(/^\d\. /, "")}</b>.</> : "Every phase is done."}{overdue ? <span style={{ color: "var(--bad)" }}> {overdue} milestone{overdue === 1 ? " is" : "s are"} past {overdue === 1 ? "its" : "their"} planned date.</span> : null}</p>
      {phases.map((p) => (
        <div key={p.id} style={{ marginBottom: 10 }}>
          <h3 style={{ margin: "8px 0 2px" }}>{p.label} <Chip v={p.state} tone={TONE[p.state]} />{p.start && <span className="small mut"> {p.start}{p.end && p.end !== p.start ? ` to ${p.end}` : ""}</span>}</h3>
          <p className="small mut" style={{ margin: "0 0 4px" }}>{p.about}</p>
          {p.state !== "Not needed" && (
            <table className="small">
              <thead><tr><th scope="col">Milestone</th><th scope="col" style={{ width: 140 }}>Planned</th><th scope="col" style={{ width: 140 }}>Done</th><th scope="col" style={{ width: 170 }}>Owner</th><th scope="col">Note</th></tr></thead>
              <tbody>{p.milestones.map((m) => (
                <tr key={m.key}>
                  <td>{m.label} <Chip v={m.state} tone={TONE[m.state]} /></td>
                  {action ? (
                    <>
                      <td><Hidden name="ck" value={m.key} /><input type="date" name={`cp:${m.key}`} defaultValue={m.planned_on ?? ""} aria-label={`Planned date: ${m.label}`} /></td>
                      <td>{m.from ? <span title="Recorded on the assessment">{m.done_on ?? "—"}</span> : <input type="date" name={`cd:${m.key}`} defaultValue={m.done_on ?? ""} aria-label={`Date done: ${m.label}`} />}</td>
                      <td><input name={`co:${m.key}`} maxLength={200} defaultValue={m.owner} aria-label={`Owner: ${m.label}`} /></td>
                      <td><input name={`cn:${m.key}`} maxLength={1000} defaultValue={m.note} aria-label={`Note: ${m.label}`} /></td>
                    </>
                  ) : (
                    <><td className="nowrap">{m.planned_on ?? "—"}</td><td className="nowrap">{m.done_on ?? "—"}</td><td>{m.owner || "—"}</td><td>{m.note}</td></>
                  )}
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      ))}
    </>
  );
  return (
    <details className="card" open={!!current && current.id !== "closeout"}>
      <summary><b>Assessment process</b>{current ? ` · ${current.label.replace(/^\d\. /, "")}` : " · done"}{overdue ? ` · ${overdue} overdue` : ""}</summary>
      {action ? (
        <form action={action} style={{ marginTop: 8 }} key={phases.flatMap((p) => p.milestones.map((m) => `${m.planned_on}|${m.done_on}|${m.owner}|${m.note}`)).join("/")}>
          <Back to={back} /><Hidden name="aid" value={aid} />
          {body}
          <button>Save milestones</button>
          <span className="small mut"> The results submission and the closeout take their dates from the assessment&apos;s CMMC Status Date and POA&amp;M closeout.</span>
        </form>
      ) : <div style={{ marginTop: 8 }}>{body}</div>}
    </details>
  );
}
