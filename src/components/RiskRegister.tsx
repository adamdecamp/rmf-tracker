import Link from "next/link";
import { risksFor, heatMap, acceptanceState, reviewDue, isHigh, LEVELS, THREAT_TYPES, RESPONSES, STATUSES, MAX_ACCEPT_DAYS, type Risk } from "@/lib/risks";
import { saveRiskAction, riskOp } from "@/app/actions";
import { Back, Chip, Hidden, Kpi, fmtDate, KeyedSelect } from "@/components/ui";

const tone = (l: string | null) => (l === "Very High" || l === "High" ? "bad" : l === "Moderate" ? "warn" : l ? "ok" : undefined);
const cellBg = (li: number, ii: number) => { const v = [[0, 0, 0, 1, 1], [0, 1, 1, 1, 2], [0, 1, 2, 2, 3], [0, 1, 2, 3, 4], [0, 1, 2, 3, 4]][li][ii]; return ["var(--ok-soft)", "var(--ok-soft)", "var(--warn-soft)", "var(--bad-soft)", "var(--bad-soft)"][v]; };

export function Heat({ title, grid }: { title: string; grid: number[][] }) {
  return (
    <div>
      <div className="small"><b>{title}</b></div>
      <table className="small" style={{ borderCollapse: "collapse" }} aria-label={`${title}: risks by likelihood and impact`}>
        <tbody>
          {[4, 3, 2, 1, 0].map((li) => (
            <tr key={li}><th scope="row" className="nowrap" style={{ fontWeight: 400, textAlign: "right", paddingRight: 6 }}>{LEVELS[li]}</th>
              {[0, 1, 2, 3, 4].map((ii) => <td key={ii} style={{ width: 44, height: 30, textAlign: "center", background: cellBg(li, ii), border: "1px solid var(--line)", fontWeight: grid[li][ii] ? 700 : 400 }}>{grid[li][ii] || ""}</td>)}
            </tr>
          ))}
          <tr><td /><td colSpan={5} className="mut" style={{ textAlign: "center" }}>Impact: Very Low → Very High</td></tr>
        </tbody>
      </table>
      <div className="small mut">Rows: likelihood. Cells: number of open risks (NIST SP 800-30 Table I-2 colours).</div>
    </div>
  );
}

export function RiskRegister({ systemId, back, canEdit, canAccept, acceptLabel }: { systemId: number; back: string; canEdit: boolean; canAccept: boolean; acceptLabel: string }) {
  const list = risksFor(systemId);
  const today = new Date().toISOString().slice(0, 10);
  const open = list.filter((r) => r.status !== "Closed");
  const maxExpiry = new Date(Date.now() + MAX_ACCEPT_DAYS * 86_400_000).toISOString().slice(0, 10);
  return (
    <>
      <div className="grid g4">
        <Kpi l="Open risks" v={open.length} h={`${list.length - open.length} closed`} />
        <Kpi l="High or Very High" v={open.filter((r) => isHigh(r.residual ?? r.risk)).length} h="After the response, where a residual rating is set" />
        <Kpi l="Acceptances expired or due" v={open.filter((r) => ["Expired", "Expiring"].includes(acceptanceState(r, today))).length} h={`${open.filter((r) => r.response === "Accept" && acceptanceState(r, today) === "None").length} awaiting acceptance`} />
        <Kpi l="Reviews overdue" v={open.filter((r) => reviewDue(r) < today).length} h="Yearly; High and Very High every 90 days" />
      </div>
      <div className="card"><div className="grid g2"><Heat title="Inherent risk" grid={heatMap(open)} /><Heat title="Residual risk (after response)" grid={heatMap(open.map((r) => ({ likelihood: r.residual_likelihood ?? r.likelihood, impact: r.residual_impact ?? r.impact })))} /></div></div>
      <div className="card tight">
        <table>
          <thead><tr><th scope="col">Risk</th><th scope="col">Inherent</th><th scope="col">Response</th><th scope="col">Residual</th><th scope="col">Acceptance</th><th scope="col">Review due</th></tr></thead>
          <tbody>{list.map((r) => {
            const acc = acceptanceState(r, today), due = reviewDue(r);
            return (
              <tr key={r.id} id={`risk-${r.id}`} className={r.status === "Closed" ? "dim" : undefined}>
                <td><b>{r.title}</b> {r.status !== "Open" && <Chip v={r.status} />}<div className="small mut">{[r.threat_type, r.threat].filter(Boolean).join(": ")}{r.owner && ` · owner ${r.owner}`}</div></td>
                <td><Chip v={r.risk} tone={tone(r.risk)} /><div className="small mut">L {r.likelihood} · I {r.impact}</div></td>
                <td className="small">{r.response}{r.poam_id && <div><Link href={`/systems/${r.system_id}/poam/${r.poam_id}`}>POA&amp;M #{r.poam_id}</Link></div>}</td>
                <td>{r.residual ? <Chip v={r.residual} tone={tone(r.residual)} /> : <span className="small mut">—</span>}</td>
                <td className="small">{acc === "None" ? (r.response === "Accept" ? <Chip v="Awaiting" tone="warn" /> : "—") : <><Chip v={acc} tone={acc === "Accepted" ? "ok" : acc === "Expiring" ? "warn" : "bad"} /><div className="mut">{r.accepter} · until {r.acceptance_expires}</div></>}</td>
                <td className="small nowrap">{r.status === "Closed" ? "—" : <Chip v={due} tone={due < today ? "bad" : undefined} />}</td>
              </tr>
            );
          })}</tbody>
        </table>
        {!list.length && <div className="empty">No risks recorded.</div>}
      </div>
      {list.map((r) => (canEdit || canAccept) && (
        <details key={r.id} className="card" style={{ padding: "8px 14px" }}>
          <summary><b>{r.title}</b> <span className="small mut">— edit, review{canAccept && r.response === "Accept" ? ", accept" : ""}</span></summary>
          {canEdit && <RiskForm systemId={systemId} back={back} r={r} />}
          <div className="actions" style={{ marginTop: 8 }}>
            {canEdit && r.status !== "Closed" && <form action={riskOp}><Back to={back} /><Hidden name="risk_id" value={r.id} /><button className="sm" name="op" value="review">Record review (rating still holds)</button></form>}
            {canEdit && systemId !== 0 && !r.poam_id && r.status !== "Closed" && <form action={riskOp}><Back to={back} /><Hidden name="risk_id" value={r.id} /><button className="sm" name="op" value="poam">Track mitigation as a POA&amp;M item</button></form>}
            {canEdit && <form action={riskOp}><Back to={back} /><Hidden name="risk_id" value={r.id} /><button className="sm danger" name="op" value="delete" aria-label={`Delete risk ${r.title}`}>Delete</button></form>}
          </div>
          {canAccept && r.response === "Accept" && r.status !== "Closed" && (
            <form action={riskOp} style={{ marginTop: 8 }}>
              <Back to={back} /><Hidden name="risk_id" value={r.id} /><Hidden name="op" value="accept" />
              <div className="small"><b>{acceptLabel}</b> {r.acceptance_rationale && <span className="mut">Current: {r.acceptance_rationale}</span>}</div>
              <div className="row">
                <label className="f" style={{ flex: 3 }}>Rationale<input name="rationale" required minLength={10} placeholder="Why the residual risk is tolerable, and the compensating controls" /></label>
                <label className="f">Expires<input type="date" name="expires" required min={today} max={maxExpiry} /></label>
                <button className="auto pri sm" style={{ marginBottom: 10 }}>{r.accepted_at ? "Renew acceptance" : "Accept risk"}</button>
              </div>
            </form>
          )}
        </details>
      ))}
      {canEdit && <details className="card" open={!list.length} style={{ padding: "8px 14px" }}><summary><b>Add a risk</b></summary><RiskForm systemId={systemId} back={back} /></details>}
    </>
  );
}

function RiskForm({ systemId, back, r }: { systemId: number; back: string; r?: Risk }) {
  const lv = LEVELS as readonly string[];
  return (
    <form action={saveRiskAction} style={{ marginTop: 8 }}>
      <Back to={back} /><Hidden name="system_id" value={systemId} />{r && <Hidden name="risk_id" value={r.id} />}
      <div className="row">
        <label className="f" style={{ flex: 3 }}>Risk<input name="title" required defaultValue={r?.title} placeholder="For example: Ransomware encrypts the file servers" /></label>
        <label className="f">Owner<input name="owner" defaultValue={r?.owner} placeholder="Role or name" /></label>
        <label className="f">Status<KeyedSelect name="status" defaultValue={r?.status ?? "Open"}>{STATUSES.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
      </div>
      <div className="row">
        <label className="f">Threat source type<KeyedSelect name="threat_type" defaultValue={r?.threat_type ?? ""}><option value="">—</option>{THREAT_TYPES.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
        <label className="f" style={{ flex: 2 }}>Threat event<input name="threat" defaultValue={r?.threat} /></label>
        <label className="f" style={{ flex: 2 }}>Vulnerability or predisposing condition<input name="vulnerability" defaultValue={r?.vulnerability} /></label>
      </div>
      <div className="row">
        <label className="f">Likelihood<KeyedSelect name="likelihood" defaultValue={r?.likelihood ?? "Moderate"}>{lv.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
        <label className="f">Impact<KeyedSelect name="impact" defaultValue={r?.impact ?? "Moderate"}>{lv.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
        <label className="f">Response<KeyedSelect name="response" defaultValue={r?.response ?? "Mitigate"}>{RESPONSES.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
        <label className="f">Residual likelihood<KeyedSelect name="residual_likelihood" defaultValue={r?.residual_likelihood ?? ""}><option value="">—</option>{lv.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
        <label className="f">Residual impact<KeyedSelect name="residual_impact" defaultValue={r?.residual_impact ?? ""}><option value="">—</option>{lv.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
      </div>
      <label className="f">Response plan<textarea name="response_plan" defaultValue={r?.response_plan} style={{ minHeight: 40 }} placeholder="What will be done, by whom, and how it changes likelihood or impact" /></label>
      <div className="row"><label className="f">Related controls<input name="controls" defaultValue={r?.controls} placeholder="CP-9, SI-3" /></label><label className="f" style={{ flex: 2 }}>Notes<input name="notes" defaultValue={r?.notes} /></label></div>
      <button className="sm pri">{r ? "Save risk" : "Add risk"}</button>
      {r && <span className="small mut"> Changing the rating, response or residual voids an acceptance. Last reviewed {fmtDate(r.reviewed_at ?? r.created_at)}.</span>}
    </form>
  );
}
