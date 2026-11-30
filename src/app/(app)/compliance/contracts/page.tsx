import Link from "next/link";
import { requireUser, hasRole } from "@/lib/auth";
import { contractsFor, type ContractView, type SubView } from "@/lib/contracts";
import { visibleSystems } from "@/lib/portfolio";
import { HANDLES, subRequirement } from "@/lib/contracts-core";
import { TARGETS, target } from "@/lib/frameworks-core";
import { contractAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Contracts" };
export const dynamic = "force-dynamic";

const TONE: Record<string, string> = { Eligible: "ok", "Not eligible": "bad", "No systems": "warn", "No CMMC level": "" };

function ContractFields({ c }: { c?: ContractView }) {
  return (
    <>
      <div className="row">
        <label className="f">Contract number<input name="number" required maxLength={100} defaultValue={c?.number} /></label>
        <label className="f" style={{ flex: 2 }}>Title<input name="title" maxLength={300} defaultValue={c?.title} /></label>
        <label className="f">Customer<input name="customer" maxLength={200} defaultValue={c?.customer} placeholder="Contracting activity" /></label>
      </div>
      <div className="row">
        <label className="f">CMMC status required<KeyedSelect name="target" defaultValue={c?.target ?? ""}><option value="">None</option>{TARGETS.filter((t) => t.level).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</KeyedSelect></label>
        <label className="f">Information it involves<KeyedSelect name="handles" defaultValue={c?.handles ?? ""}><option value="">—</option>{HANDLES.map((h) => <option key={h}>{h}</option>)}</KeyedSelect></label>
        <label className="f">Period of performance starts<input type="date" name="starts_on" defaultValue={c?.starts_on ?? ""} /></label>
        <label className="f">Ends<input type="date" name="ends_on" defaultValue={c?.ends_on ?? ""} /></label>
      </div>
      <label className="f">CAGE codes<input name="cage_codes" maxLength={500} defaultValue={c?.cage_codes} /></label>
      <label className="f">Notes<textarea name="notes" maxLength={4000} defaultValue={c?.notes} style={{ minHeight: 50 }} /></label>
    </>
  );
}

function SubFields({ s, prime }: { s?: SubView; prime: string }) {
  const levels = TARGETS.filter((t) => t.level);
  const derived = (h: string) => target(subRequirement(prime || null, h) ?? "")?.label;
  return (
    <>
      <div className="row">
        <label className="f" style={{ flex: 2 }}>Subcontractor<input name="name" required maxLength={300} defaultValue={s?.name} /></label>
        <label className="f">CAGE code<input name="cage" maxLength={20} defaultValue={s?.cage} /></label>
        <label className="f">Information it handles<KeyedSelect name="handles" defaultValue={s?.handles ?? ""}><option value="">Not recorded</option>{HANDLES.map((h) => <option key={h}>{h}</option>)}</KeyedSelect></label>
        <label className="f">Status it needs<KeyedSelect name="required" defaultValue={s?.required ?? ""}><option value="">{prime ? `Per 32 CFR 170.23 (FCI: ${derived("FCI")}; CUI: ${derived("CUI")})` : "Per 32 CFR 170.23"}</option>{levels.map((t) => <option key={t.id} value={t.id}>{t.label}, set for this subcontract</option>)}</KeyedSelect></label>
      </div>
      <div className="row">
        <label className="f">Its CMMC status<KeyedSelect name="status" defaultValue={s?.status ?? ""}><option value="">None recorded</option>{levels.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</KeyedSelect></label>
        <label className="f">Status date<input type="date" name="status_date" defaultValue={s?.status_date ?? ""} /></label>
        <label className="f">Assessment unique identifier<input name="uid" maxLength={100} defaultValue={s?.uid} /></label>
        <label className="f">Last affirmation<input type="date" name="affirmed_on" defaultValue={s?.affirmed_on ?? ""} /></label>
        <label className="f">Checked in SPRS on<input type="date" name="verified_on" defaultValue={s?.verified_on ?? ""} /></label>
      </div>
      <label className="chk small"><input type="checkbox" name="conditional" defaultChecked={!!s?.conditional} /> Conditional status (POA&amp;M closeout due within 180 days)</label>
      <div className="row">
        <label className="f">Point of contact<input name="poc" maxLength={300} defaultValue={s?.poc} /></label>
        <label className="f" style={{ flex: 2 }}>Notes<input name="notes" maxLength={4000} defaultValue={s?.notes} /></label>
      </div>
    </>
  );
}

export default async function Contracts({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const today = new Date().toISOString().slice(0, 10);
  const list = contractsFor(u, today);
  const manageable = visibleSystems(u).filter((x) => !x.disposed_at && hasRole(u, x.id, ["ISSM", "SO"]));
  const active = list.filter((c) => c.active && c.target);
  const back = "/compliance/contracts";
  return (
    <>
      <Flash sp={sp} />
      <div className="head">
        <div><h1>Contracts</h1><div className="sub">The CMMC status each contract requires, and whether the information systems that process its FCI or CUI meet it. <Link href="/compliance">Frameworks (all systems)</Link></div></div>
        <div className="actions"><a className="btn sm" href="/api/compliance/contracts">Export contracts and subcontractors (CSV)</a></div>
      </div>
      <div className="grid g4">
        <Kpi l="Active contracts requiring CMMC" v={active.length} h={`${list.length} contract(s) in all`} />
        <Kpi l="Eligible" v={active.filter((c) => c.elig.state === "Eligible").length} h="Every linked system has the status and a current affirmation" />
        <Kpi l="Not eligible" v={<span style={{ color: active.some((c) => c.elig.state !== "Eligible") ? "var(--bad)" : undefined }}>{active.filter((c) => c.elig.state !== "Eligible").length}</span>} h="Missing status, affirmation due, or no system linked" />
        <Kpi l="Status lapses during the contract" v={active.filter((c) => c.elig.warnings.length).length} h="Reassessment or closeout due within the period of performance" />
      </div>
      {(() => {
        const subs = active.flatMap((c) => c.subs.filter((x) => x.st.state !== "Not required"));
        return subs.length ? <p className="small">Subcontractors on active contracts: {subs.filter((x) => x.st.state === "Meets").length} of {subs.length} meet the flow-down of 32 CFR 170.23{subs.some((x) => x.st.state !== "Meets") && <span style={{ color: "var(--bad)" }}>; {subs.filter((x) => x.st.state !== "Meets").length} do not or are not yet known</span>}.</p> : null;
      })()}
      <p className="small mut">Before award of a contract that requires a CMMC status, every information system in the CMMC Assessment Scope needs the status (Final or Conditional) and a submitted affirmation of compliance (32 CFR 170.15(b), 170.16(b), 170.17(b), 170.18(b)). Linking a system records the contract&apos;s level as one it must meet.</p>
      {list.map((c) => (
        <div key={c.id} className="card" id={`c${c.id}`}>
          <div className="actions" style={{ justifyContent: "space-between" }}>
            <h2 style={{ margin: 0 }}>{c.number}{c.title && <span style={{ fontWeight: 400 }}> · {c.title}</span>}</h2>
            <div className="actions"><Chip v={c.elig.state} tone={TONE[c.elig.state]} />{!c.active && <Chip v={c.ends_on && c.ends_on < today ? "Ended" : "Not started"} />}</div>
          </div>
          <p className="small mut" style={{ margin: "4px 0" }}>{[c.customer, c.target ? `requires ${target(c.target)?.label}` : "no CMMC level", c.handles, c.starts_on || c.ends_on ? `${c.starts_on ?? "?"} to ${c.ends_on ?? "?"}` : "", c.cage_codes && `CAGE ${c.cage_codes}`].filter(Boolean).join(" · ")}</p>
          {c.elig.problems.length > 0 && <ul className="small" style={{ margin: "4px 0", paddingLeft: 18, color: "var(--bad)" }}>{c.elig.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
          {c.elig.warnings.length > 0 && <ul className="small" style={{ margin: "4px 0", paddingLeft: 18, color: "var(--warn)" }}>{c.elig.warnings.map((p, i) => <li key={i}>{p}</li>)}</ul>}
          {c.systems.length > 0 && (
            <table className="small">
              <thead><tr><th scope="col">System</th><th scope="col">Standing</th><th scope="col">Valid until</th><th scope="col">Affirmation due</th><th scope="col"><span className="sr-only">Unlink</span></th></tr></thead>
              <tbody>{c.systems.map((s) => (
                <tr key={s.system_id}>
                  <td><Link href={`/systems/${s.system_id}/frameworks`}>{s.system}</Link></td>
                  <td>{s.standing ? <><Chip v={s.standing.state} tone={s.standing.tone} /> <span className="mut">{s.standing.detail.slice(0, 120)}</span></> : "—"}</td>
                  <td className="nowrap">{s.closeoutDue ? `Closeout by ${s.closeoutDue}` : s.validUntil ?? "—"}</td>
                  <td className="nowrap">{s.affirmDue ? <Chip v={s.affirmDue} tone={s.affirmDue <= today ? "bad" : ""} /> : "—"}</td>
                  <td>{manageable.some((m) => m.id === s.system_id) && (
                    <form action={contractAction}><Back to={back} /><Hidden name="op" value="unlink" /><Hidden name="contract_id" value={c.id} /><Hidden name="system_id" value={s.system_id} />
                      <button className="sm" aria-label={`Unlink ${s.system} from ${c.number}`}>Unlink</button></form>
                  )}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
          {c.hidden > 0 && <p className="small mut">{c.hidden} more linked system(s) you can&apos;t see.</p>}
          {manageable.some((m) => !c.systems.some((s) => s.system_id === m.id)) && (
            <form action={contractAction} className="row" style={{ marginTop: 8 }}>
              <Back to={back} /><Hidden name="op" value="link" /><Hidden name="contract_id" value={c.id} />
              <label className="f">Link a system that processes this contract&apos;s {c.handles || "FCI or CUI"}<KeyedSelect name="system_id" required defaultValue="">{[<option key="" value="" disabled>Choose…</option>, ...manageable.filter((m) => !c.systems.some((s) => s.system_id === m.id)).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)]}</KeyedSelect></label>
              <button className="auto" style={{ marginBottom: 10 }} aria-label={`Link the chosen system to ${c.number}`}>Link</button>
            </form>
          )}
          <h3 style={{ marginBottom: 4 }}>Subcontractors</h3>
          {c.subs.length > 0 ? (
            <div className="tx"><table className="small">
              <thead><tr><th scope="col">Subcontractor</th><th scope="col">Needs</th><th scope="col">Its status</th><th scope="col">Standing</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{c.subs.map((x) => (
                <tr key={x.id}>
                  <td><b>{x.name}</b>{x.cage && <div className="mono">CAGE {x.cage}</div>}<div className="mut">{x.handles || "handles not recorded"}{x.poc ? ` · ${x.poc}` : ""}</div></td>
                  <td>{x.st.required ? target(x.st.required)?.label : "—"}{x.required && <div className="mut">set for this subcontract</div>}</td>
                  <td>{x.status ? <>{x.conditional ? "Conditional " : ""}{target(x.status)?.label}<div className="mut">{x.status_date}{x.uid ? ` · ${x.uid}` : ""}</div></> : <span className="mut">None recorded</span>}{x.affirmed_on && <div className="mut">affirmed {x.affirmed_on}</div>}{x.verified_on && <div className="mut">checked in SPRS {x.verified_on}</div>}</td>
                  <td style={{ maxWidth: 320 }}><Chip v={x.st.state} tone={x.st.tone} /> <span className="mut">{x.st.detail}</span></td>
                  <td className="nowrap">{!!u.is_admin && <>
                    <details>
                      <summary className="small">Edit</summary>
                      <form action={contractAction} key={`${x.id}-${x.updated_at}`} style={{ marginTop: 6, minWidth: 520 }}>
                        <Back to={`${back}#c${c.id}`} /><Hidden name="op" value="sub-save" /><Hidden name="contract_id" value={c.id} /><Hidden name="sub_id" value={x.id} />
                        <SubFields s={x} prime={c.target} />
                        <button className="sm" aria-label={`Save subcontractor ${x.name}`}>Save</button>
                      </form>
                    </details>
                    <form action={contractAction} style={{ marginTop: 4 }}><Back to={`${back}#c${c.id}`} /><Hidden name="op" value="sub-delete" /><Hidden name="contract_id" value={c.id} /><Hidden name="sub_id" value={x.id} /><button className="sm danger" aria-label={`Remove subcontractor ${x.name} from ${c.number}`}>Remove</button></form>
                  </>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <p className="small mut" style={{ marginTop: 0 }}>None recorded. Primes flow CMMC requirements down to every subcontractor that will handle FCI or CUI (32 CFR 170.23).</p>}
          {!!u.is_admin && (
            <details style={{ marginTop: 6 }}>
              <summary className="small">Add a subcontractor</summary>
              <form action={contractAction} style={{ marginTop: 8 }}>
                <Back to={`${back}#c${c.id}`} /><Hidden name="op" value="sub-save" /><Hidden name="contract_id" value={c.id} />
                <SubFields prime={c.target} />
                <button className="sm" aria-label={`Add the subcontractor to ${c.number}`}>Add subcontractor</button>
              </form>
            </details>
          )}
          {!!u.is_admin && (
            <details style={{ marginTop: 8 }}>
              <summary className="small">Edit or delete the contract</summary>
              <form action={contractAction} key={c.updated_at} style={{ marginTop: 8 }}>
                <Back to={back} /><Hidden name="contract_id" value={c.id} /><Hidden name="op" value="save" />
                <ContractFields c={c} />
                <button>Save contract</button>
              </form>
              <form action={contractAction} style={{ marginTop: 8 }}>
                <Back to={back} /><Hidden name="contract_id" value={c.id} /><Hidden name="op" value="delete" />
                <label className="chk small"><input type="checkbox" name="confirm" /> Delete contract {c.number}; its systems keep their required frameworks</label>
                <button className="sm danger" aria-label={`Delete contract ${c.number}`}>Delete</button>
              </form>
            </details>
          )}
        </div>
      ))}
      {!list.length && <div className="card empty">No contracts recorded{u.is_admin ? "" : " for systems you can see"}.</div>}
      {!!u.is_admin && (
        <form action={contractAction} className="card">
          <Back to={back} /><Hidden name="op" value="save" />
          <h2>Add a contract</h2>
          <ContractFields />
          <button className="pri">Add contract</button>
        </form>
      )}
    </>
  );
}
