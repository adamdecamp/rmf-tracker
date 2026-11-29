import Link from "next/link";
import { requireUser, hasRole } from "@/lib/auth";
import { contractsFor, type ContractView } from "@/lib/contracts";
import { visibleSystems } from "@/lib/portfolio";
import { HANDLES } from "@/lib/contracts-core";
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
      </div>
      <div className="grid g4">
        <Kpi l="Active contracts requiring CMMC" v={active.length} h={`${list.length} contract(s) in all`} />
        <Kpi l="Eligible" v={active.filter((c) => c.elig.state === "Eligible").length} h="Every linked system has the status and a current affirmation" />
        <Kpi l="Not eligible" v={<span style={{ color: active.some((c) => c.elig.state !== "Eligible") ? "var(--bad)" : undefined }}>{active.filter((c) => c.elig.state !== "Eligible").length}</span>} h="Missing status, affirmation due, or no system linked" />
        <Kpi l="Status lapses during the contract" v={active.filter((c) => c.elig.warnings.length).length} h="Reassessment or closeout due within the period of performance" />
      </div>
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
              <thead><tr><th>System</th><th>Standing</th><th>Valid until</th><th>Affirmation due</th><th><span className="sr-only">Unlink</span></th></tr></thead>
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
