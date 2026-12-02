import { loadSystem } from "@/lib/page";
import { schedulePicture, STANDARD, diff, doneOn, type Row, type MState } from "@/lib/schedule";
import { scheduleAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi } from "@/components/ui";

export const metadata = { title: "Schedule" };

const TONE: Record<MState, string> = { Done: "ok", Late: "bad", "Due soon": "warn", Planned: "info", Unplanned: "" };
const COLOR: Record<MState, string> = { Done: "var(--ok)", Late: "var(--bad)", "Due soon": "var(--warn)", Planned: "var(--pri)", Unplanned: "var(--mut)" };

/** Timeline: one row per milestone with baseline (hollow), planned (filled) and done (square) markers, today and ATO expiry lines. */
function Timeline({ ms, states, day, ato }: { ms: Row[]; states: Map<number, { state: MState }>; day: string; ato: string | null }) {
  const dates = ms.flatMap((m) => [m.planned, m.baseline, doneOn(m)]).filter((d): d is string => !!d).concat(day);
  const lo = dates.reduce((a, b) => (a < b ? a : b));
  let hi = dates.reduce((a, b) => (a > b ? a : b));
  // Show the ATO expiry line only when it falls near the plan; otherwise note it at the right edge.
  const atoIn = !!ato && diff(hi, ato) <= 90;
  if (ato && atoIn && ato > hi) hi = ato;
  const span = Math.max(30, diff(lo, hi)) * 1.04;
  const W = 760, L = 230, R = 16, rowH = 28, top = 30, H = top + ms.length * rowH + 14;
  const x = (d: string) => L + ((diff(lo, d) + span * 0.02) / span) * (W - L - R);
  const months: string[] = [];
  for (let d = new Date(lo.slice(0, 7) + "-01"); d.toISOString().slice(0, 10) <= hi; d.setUTCMonth(d.getUTCMonth() + 1)) months.push(d.toISOString().slice(0, 10));
  const step = Math.ceil(months.length / 8);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Timeline of ${ms.length} milestones from ${lo} to ${hi}; the table below lists every date.`} style={{ fontSize: 12, maxWidth: W }}>
      {months.filter((_, i) => i % step === 0).map((m) => <g key={m}><line x1={x(m)} x2={x(m)} y1={top - 6} y2={H - 6} stroke="var(--line2)" /><text x={x(m) + 3} y={top - 10} fill="var(--mut)">{m.slice(0, 7)}</text></g>)}
      <line x1={x(day)} x2={x(day)} y1={top - 6} y2={H - 6} stroke="var(--ink)" strokeDasharray="3 3" /><text x={x(day) + 3} y={H - 2} fill="var(--ink)">today</text>
      {ato && atoIn && <><line x1={x(ato)} x2={x(ato)} y1={top - 6} y2={H - 6} stroke="var(--bad)" strokeDasharray="6 3" /><text x={x(ato) - 3} y={H - 2} fill="var(--bad)" textAnchor="end">ATO expires</text></>}
      {ato && !atoIn && <text x={W - R} y={H - 2} fill="var(--mut)" textAnchor="end">ATO expires {ato} →</text>}
      {ms.map((m, i) => {
        const y = top + i * rowH + rowH / 2, st = states.get(m.id)!.state, done = doneOn(m);
        return (
          <g key={m.id}>
            <text x={L - 8} y={y + 4} textAnchor="end" fill="var(--ink)">{m.title.length > 34 ? m.title.slice(0, 33) + "…" : m.title}</text>
            <line x1={L} x2={W - R} y1={y} y2={y} stroke="var(--line2)" />
            {m.baseline && m.planned && m.baseline !== m.planned && <line x1={x(m.baseline)} x2={x(m.planned)} y1={y} y2={y} stroke={COLOR[st]} strokeWidth={2} opacity={0.5} />}
            {m.baseline && <circle cx={x(m.baseline)} cy={y} r={5} fill="var(--panel)" stroke="var(--mut)" strokeWidth={1.5} />}
            {m.planned && <circle cx={x(m.planned)} cy={y} r={5} fill={COLOR[st]} />}
            {done && <rect x={x(done) - 5} y={y - 5} width={10} height={10} fill="var(--ok)" />}
          </g>
        );
      })}
    </svg>
  );
}

export default async function Schedule({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/schedule`;
  const p = schedulePicture(sys.id);
  const edit = can(["SO", "ISSM", "ISSO"]);
  const ato = sys.ato_status !== "Not Authorized" ? sys.ato_expiration : null;
  const next = p.ms.filter((m) => !doneOn(m) && m.planned).sort((a, b) => a.planned!.localeCompare(b.planned!))[0];
  const late = p.ms.filter((m) => p.states.get(m.id)!.state === "Late");
  const dec = p.ms.find((m) => m.key === "decision");
  const H = ({ v }: { v: string }) => <Hidden name="system_id" value={v} />;
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Next milestone" v={next ? next.planned! : "—"} h={next ? next.title : "Nothing planned"} />
        <Kpi l="Late" v={late.length} h={late.length ? late.map((m) => m.title).join(", ") : "On schedule"} />
        <Kpi l={p.forecast?.done ? "Decision made" : "Forecast decision"} v={p.forecast?.date ?? "—"} h={p.forecast?.done ? "Authorization decision recorded" : p.forecast?.shift ? `${p.forecast.shift} days behind plan` : dec?.baseline ? `Baseline ${dec.baseline}` : "Plan a decision date"} />
        <Kpi l="Current authorization" v={ato ?? "—"} h={ato ? `${sys.ato_status} expires` : "Not authorized"} />
      </div>
      {p.flags.length > 0 && <div className="card"><ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{p.flags.map((f) => <li key={f.text}><Chip v={f.level === "red" ? "Act now" : "Watch"} tone={f.level === "red" ? "bad" : "warn"} /> {f.text}</li>)}</ul></div>}

      {p.ms.length > 0 && (
        <div className="card">
          <h2>Timeline</h2>
          <Timeline ms={p.ms} states={p.states} day={p.day} ato={ato} />
          <p className="small mut" style={{ margin: "4px 0 0" }}>Hollow circle: baseline. Filled circle: planned (colored by status). Green square: done. Dashed lines: today and the current authorization&apos;s expiry.</p>
        </div>
      )}

      {p.ms.length > 0 && (
        <form action={scheduleAction} className="card tight">
          <Back to={back} /><H v={String(sys.id)} /><Hidden name="op" value="save" />
          <div className="actions" style={{ padding: "12px 12px 0" }}>
            <h2 style={{ margin: 0, flex: 1 }}>Milestones</h2>
            <label className="small">Cycle start <input type="date" name="cycle_start" defaultValue={p.cycleStart ?? ""} disabled={!edit} aria-describedby="cycle-help" /></label>
          </div>
          <p id="cycle-help" className="small mut" style={{ padding: "0 12px" }}>Approvals, completed assessments, package submissions and decisions on or after the cycle start fill in actual dates by themselves. A date typed under Actual overrides them.</p>
          <table>
            <thead><tr><th scope="col">Milestone</th><th scope="col">Baseline</th><th scope="col">Planned</th><th scope="col">Actual</th><th scope="col">Status</th><th scope="col">Notes</th></tr></thead>
            <tbody>{p.ms.map((m) => {
              const st = p.states.get(m.id)!, std = STANDARD.find((s) => s.key === m.key);
              return (
                <tr key={m.id}>
                  <td><Hidden name="mid" value={m.id} />{m.custom ? <input name={`title_${m.id}`} defaultValue={m.title} aria-label="Milestone title" disabled={!edit} /> : <><Hidden name={`title_${m.id}`} value={m.title} /><b>{m.title}</b> <span className="small mut">{std?.task}</span></>}</td>
                  <td className="small nowrap">{m.baseline ?? "—"}{st.slip ? <div className={st.slip > 0 ? "" : "mut"} style={{ color: st.slip > 0 ? "var(--bad)" : undefined }}>{st.slip > 0 ? `+${st.slip}` : st.slip} days</div> : null}</td>
                  <td><input type="date" name={`planned_${m.id}`} defaultValue={m.planned ?? ""} aria-label={`Planned date for ${m.title}`} disabled={!edit} /></td>
                  <td><input type="date" name={`actual_${m.id}`} defaultValue={m.actual ?? ""} aria-label={`Actual date for ${m.title}`} disabled={!edit} />{m.detected && !m.actual && <div className="small mut">From records: {m.detected}</div>}</td>
                  <td className="nowrap"><Chip v={st.state} tone={TONE[st.state]} />{st.late ? <div className="small" style={{ color: "var(--bad)" }}>{st.late} days {st.state === "Done" ? "after plan" : "late"}</div> : null}</td>
                  <td><input name={`notes_${m.id}`} defaultValue={m.notes} aria-label={`Notes for ${m.title}`} disabled={!edit} /></td>
                </tr>
              );
            })}</tbody>
          </table>
          {edit && <div style={{ padding: 12 }}><button className="pri">Save schedule</button></div>}
        </form>
      )}

      <div className="grid g3">
        {edit && (
          <form action={scheduleAction} className="card">
            <Back to={back} /><H v={String(sys.id)} /><Hidden name="op" value="generate" />
            <h2>{p.ms.length ? "Re-plan from a target date" : "Plan the authorization cycle"}</h2>
            <p className="small mut" style={{ marginTop: 0 }}>Sets the standard milestones back from the target decision date: categorization 270 days before, plan 210, implementation 150, assessment plan 120, assessment 60, package 30.</p>
            <label className="f">Target authorization decision<input type="date" name="target" required defaultValue={dec?.planned ?? (ato ? new Date(Date.parse(ato) - 30 * 86400000).toISOString().slice(0, 10) : "")} /></label>
            <label className="f">Cycle start<input type="date" name="cycle_start" defaultValue={p.cycleStart ?? p.suggestedStart} /></label>
            {p.ms.length > 0 && <label className="chk"><input type="checkbox" name="replace" /> Replace planned dates already set</label>}
            <button className="pri sm">{p.ms.length ? "Re-plan" : "Plan schedule"}</button>
          </form>
        )}
        {edit && p.ms.length > 0 && (
          <form action={scheduleAction} className="card">
            <Back to={back} /><H v={String(sys.id)} /><Hidden name="op" value="add" />
            <h2>Add a milestone</h2>
            <label className="f">Title<input name="title" required placeholder="e.g. Penetration test complete" /></label>
            <label className="f">Planned<input type="date" name="planned" /></label>
            <button className="sm">Add milestone</button>
          </form>
        )}
        {can(["ISSM", "SO", "AO"]) && p.ms.some((m) => m.planned && m.baseline !== m.planned) && (
          <form action={scheduleAction} className="card">
            <Back to={back} /><H v={String(sys.id)} /><Hidden name="op" value="rebaseline" />
            <h2>Re-baseline</h2>
            <p className="small mut" style={{ marginTop: 0 }}>Makes the current planned dates the new baseline, so slip is measured from here. Use it after an approved change to the plan.</p>
            <label className="f">Reason<input name="reason" required placeholder="e.g. AO approved a revised schedule" /></label>
            <button className="sm">Re-baseline</button>
          </form>
        )}
      </div>
      {edit && p.ms.some((m) => m.custom) && (
        <div className="card">
          <h2>Custom milestones</h2>
          {p.ms.filter((m) => m.custom).map((m) => (
            <form key={m.id} action={scheduleAction} className="actions small" style={{ marginBottom: 6 }}>
              <Back to={back} /><H v={String(sys.id)} /><Hidden name="op" value="delete" /><Hidden name="milestone_id" value={m.id} />
              <span style={{ flex: 1 }}>{m.title}</span><button className="sm danger" aria-label={`Delete milestone ${m.title}`}>Delete</button>
            </form>
          ))}
        </div>
      )}
    </>
  );
}
