import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { modelsFor, canEditThreats } from "@/lib/threat-models";
import { METHODS, methodById, TITLE_MAX, TEXT_MAX } from "@/lib/threat-model-core";
import { threatModelAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, fmtDate } from "@/components/ui";

export const metadata = { title: "Threat models" };

export default async function ThreatModels({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys } = await loadSystem(params);
  const sp = await searchParams;
  const models = await modelsFor(sys.id);
  const edit = canEditThreats(u, sys.id);
  const back = `/systems/${sys.id}/threats/models`;
  return (
    <>
      <Flash sp={sp} />
      <p><Link href={`/systems/${sys.id}/threats`}>← Threats</Link></p>
      <div className="card tight">
        <h2 style={{ padding: "16px 16px 0" }}>Threat models</h2>
        <p className="small" style={{ padding: "0 16px" }}>A threat model works through what could go wrong with the system using one method. Each entry names the element, the kind of threat, an ATT&amp;CK technique if one fits, a likelihood and impact (or a DREAD score that suggests them), and the mitigation. An entry can be sent to the risk register (RA-3) with one click, where its rating and response are confirmed.</p>
        {models.length ? (
          <table>
            <thead><tr><th scope="col">Model</th><th scope="col">Method</th><th scope="col" className="num">Entries</th><th scope="col" className="num">Open</th><th scope="col">Status</th><th scope="col">Updated</th></tr></thead>
            <tbody>{models.map((m) => (
              <tr key={m.id}>
                <td><Link href={`${back}/${m.id}`}><b>{m.title}</b></Link></td>
                <td>{methodById(m.method)?.name ?? m.method}</td>
                <td className="num">{m.entries}</td><td className="num">{m.open}</td>
                <td><Chip v={m.status} tone={m.status === "Reviewed" ? "ok" : ""} />{m.reviewed_at && <span className="small mut"> {fmtDate(m.reviewed_at)}</span>}</td>
                <td className="small">{fmtDate(m.updated_at)}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : <div className="empty">No threat models yet.</div>}
      </div>
      {edit && (
        <form action={threatModelAction} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="save" />
          <h2>Start a threat model</h2>
          {(["method", "attack model"] as const).map((kind) => (
            <fieldset key={kind} style={{ border: 0, padding: 0, margin: "0 0 10px" }}>
              <legend className="small"><b>{kind === "method" ? "Threat modeling methods" : "Attack models, phase by phase"}</b></legend>
              {METHODS.filter((m) => (m.kind ?? "method") === kind).map((m) => (
                <label key={m.id} className="chk" style={{ alignItems: "flex-start" }}><input type="radio" name="method" value={m.id} defaultChecked={m.id === METHODS[0].id} required />
                  <span><b>{m.name}</b> <span className="small mut">{m.origin}</span><div className="small">{m.summary}</div></span></label>
              ))}
            </fieldset>
          ))}
          <label className="f">Title<input name="title" required maxLength={TITLE_MAX} placeholder="Public web tier, release 3" /></label>
          <label className="f">Scope<textarea name="scope" maxLength={TEXT_MAX} placeholder="What this model covers: the components, data flows or features, and what it leaves out." /></label>
          <button className="pri">Start</button>
          <p className="small mut">DREAD scoring is available in every method. The methods and models are described in our own words; their publications are not bundled.</p>
        </form>
      )}
    </>
  );
}
