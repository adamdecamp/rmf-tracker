import { postureSources, sourceQuery } from "@/lib/posture-pull";
import { networkMode } from "@/lib/network";
import { postureSourceAction } from "@/app/actions";
import { Back, Chip, Hidden } from "@/components/ui";

/** Overseen RAMP installations whose posture reports this one pulls (connected networks), with add, pull, pause and remove. */
export function PostureSources({ back }: { back: string }) {
  const sources = postureSources(), connected = networkMode() === "connected";
  const to = `${back}#sources`;
  return (
    <section className="card" id="sources" aria-labelledby="h-src">
      <h2 id="h-src">Reporting sources (connected networks)</h2>
      <p className="small">Where an overseen organization&apos;s RAMP is reachable, this installation can pull its posture report daily instead of waiting for a file. Their administrator issues a read token for an account that sees the systems to report; put it in an environment variable on this server whose name starts with <span className="mono">RMF_INTEG_</span>, and add their address to the allowed outbound hosts. Pulled reports are checked and kept exactly like imported files.</p>
      {!connected && <div className="note small">This installation is air-gapped, so nothing is pulled. Sources can still be recorded; exchange report files instead.</div>}
      {sources.length > 0 && (
        <div className="tw"><table className="small">
          <thead><tr><th scope="col">Organization</th><th scope="col">Address</th><th scope="col">Token variable</th><th scope="col">Selection</th><th scope="col">Last pull</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{sources.map((x) => { const q = sourceQuery(x), failed = /failed/.test(x.last_result); return (
            <tr key={x.id}>
              <td><b>{x.name}</b>{!x.enabled && <> <Chip v="Paused" /></>}</td>
              <td className="mono">{x.url}</td><td className="mono">{x.token_env}</td>
              <td>{[q.unit ? `unit ${q.unit}` : "whole organization", q.fisma && "FISMA only", q.systems && "with systems", q.directives && "with directives", q.include && "with reports they received"].filter(Boolean).join(", ")}</td>
              <td style={{ color: failed ? "var(--bad)" : undefined, maxWidth: 320 }}>{x.last_result || <span className="mut">never</span>}</td>
              <td className="nowrap">
                {(["pull", x.enabled ? "pause" : "resume", "delete"] as const).map((op) => (
                  <form key={op} action={postureSourceAction} style={{ display: "inline" }}>
                    <Back to={to} /><Hidden name="op" value={op} /><Hidden name="id" value={x.id} />
                    <button className={`sm${op === "delete" ? " danger" : ""}`} disabled={op === "pull" && !connected} aria-label={`${op === "pull" ? "Pull now from" : op === "pause" ? "Pause daily pulls from" : op === "resume" ? "Resume daily pulls from" : "Remove"} ${x.name}`}>
                      {op === "pull" ? "Pull now" : op === "pause" ? "Pause" : op === "resume" ? "Resume" : "Remove"}</button>
                  </form>))}
              </td>
            </tr>); })}</tbody>
        </table></div>)}
      <form action={postureSourceAction} className="row" style={{ alignItems: "flex-end", flexWrap: "wrap", marginTop: 8 }}>
        <Back to={to} />
        <label className="f">Organization<input name="name" required maxLength={120} placeholder="e.g. 3rd Battalion" /></label>
        <label className="f" style={{ flex: 2 }}>Their RAMP address<input name="url" type="url" required placeholder="https://ramp.example.mil" /></label>
        <label className="f">Token variable<input name="token_env" required pattern="RMF_INTEG_[A-Z0-9_]{1,60}" placeholder="RMF_INTEG_RAMP_3BN" /></label>
        <label className="f" style={{ maxWidth: 150 }}>Unit number (optional)<input name="unit" inputMode="numeric" pattern="[0-9]*" /></label>
        <label className="chk small"><input type="checkbox" name="fisma" /> FISMA-reportable only</label>
        <label className="chk small"><input type="checkbox" name="systems" /> Include systems</label>
        <label className="chk small"><input type="checkbox" name="directives" /> Include directives</label>
        <label className="chk small"><input type="checkbox" name="include" /> With the reports they received</label>
        <button className="sm" style={{ marginBottom: 10 }}>Add source</button>
      </form>
    </section>
  );
}
