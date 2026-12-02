import { upstreamTargets, targetChecks, signatureState, trustedKeyMap, fingerprintText } from "@/lib/posture-report";
import type { PostureMetric } from "@/lib/posture-report";
import { upstreamTargetsAction, upstreamSourceAction, postureKeyAction } from "@/app/actions";
import { upstreamSource } from "@/lib/posture-pull";
import { networkMode } from "@/lib/network";
import { Back, Chip, Hidden } from "@/components/ui";

/**
 * The targets the organization above set for this one, imported from its targets file, and whether these figures meet them:
 * a summary here; each figure's own target shows in its table.
 */
export function UpstreamTargets({ back, admin, groups }: { back: string; admin: boolean; groups: { metrics: PostureMetric[] }[] }) {
  const up = upstreamTargets(), src = upstreamSource(), connected = networkMode() === "connected";
  if (!up && !admin) return null;
  const sig = up ? signatureState(up, trustedKeyMap()) : null;
  const j = up ? targetChecks({ metrics: groups.map((g) => ({ title: "", metrics: g.metrics })) }, up.targets) : null;
  return (
    <section className="card noprint" id="upstream" aria-labelledby="h-up">
      <h2 id="h-up">Targets from the organization above</h2>
      {up ? <>
        <p className="small" style={{ marginTop: 0 }}>Set by <b>{up.organization}</b> on {up.issued_at.slice(0, 10)} ({up.issued_by}); imported {up.imported_at.slice(0, 10)} by {up.imported_by}. Checksum verified on import.</p>
        {sig && <div className="small" style={{ marginBottom: 6 }}><b>Signature:</b> <Chip v={sig.state === "Trusted" ? `Signed by a key trusted for ${sig.registeredTo}` : sig.state === "Unsigned" ? "Unsigned" : sig.state === "Unregistered key" ? "Signed by a key not trusted here" : `Signed by the key trusted for ${sig.registeredTo}, not ${up.organization}`} tone={sig.tone} />
          {sig.fingerprint && <> <span className="mono">{fingerprintText(sig.fingerprint)}</span></>}
          {sig.state === "Unregistered key" && admin && <form action={postureKeyAction} className="actions" style={{ marginTop: 4 }}>
            <Back to={`${back}#upstream`} /><Hidden name="op" value="trust_upstream" />
            <span>Confirm this fingerprint with {up.organization} by phone or in person first.</span><button className="sm">Trust this key for {up.organization}</button>
          </form>}
          {sig.state !== "Unsigned" && <> <a href="/posture-reports#keys">Signing keys</a></>}</div>}
        <p>{!j!.checks.length ? <span className="mut">None of its targets apply to the figures shown here.</span>
          : j!.missed.length ? <><Chip v={`${j!.missed.length} of ${j!.checks.length} missed`} tone="bad" /> {j!.missed.map((c) => `${c.label} (${c.actual}${c.share ? "%" : ""}, target ${c.text})`).join("; ")}</>
          : <Chip v={`All ${j!.checks.length} met`} tone="ok" />}</p>
        <p className="small mut">Each figure&apos;s target also shows in its table below. These are the figures for the selection shown (unit and FISMA), which is what a posture report of that selection sends.</p>
      </> : <p className="small" style={{ marginTop: 0 }}>The organization this one answers to can send the targets it expects (from its Reported posture page) as a file. Import it here to see, before you report, which targets these figures meet.</p>}
      {admin && <div className="row" style={{ alignItems: "flex-end" }}>
        <form action={upstreamTargetsAction} className="row" style={{ alignItems: "flex-end", flex: 3 }}>
          <Back to={`${back}#upstream`} /><Hidden name="op" value="import" />
          <label className="f" style={{ flex: 2 }}>Targets file (.json)<input type="file" name="file" accept=".json,application/json" required /></label>
          <button className="sm auto" style={{ marginBottom: 10 }}>{up ? "Replace" : "Import"}</button>
        </form>
        {up && <form action={upstreamTargetsAction} className="auto"><Back to={`${back}#upstream`} /><Hidden name="op" value="clear" /><button className="sm danger" style={{ marginBottom: 10 }} aria-label={`Remove the targets from ${up.organization}`}>Remove</button></form>}
      </div>}
      {admin && <details open={!!src} style={{ marginTop: 6 }}>
        <summary className="small"><b>Pull them daily from their RAMP</b> (connected networks){src ? `: ${src.url}` : ""}</summary>
        <p className="small">Their administrator issues a read token for an account that sees reported posture there; put it in an environment variable on this server whose name starts with <span className="mono">RMF_INTEG_</span>, and add their address to the allowed outbound hosts. Pulled targets are checked and kept exactly like an imported file. When the Security directives module is on here, the directives they passed on come with them: new ones are recorded and open ones updated (closed ones are left alone), each change audited.</p>
        {!connected && <div className="note small">This installation is air-gapped, so nothing is pulled; import the file instead.</div>}
        {src && <p className="small" style={{ color: /failed/.test(src.last_result) ? "var(--bad)" : undefined }}>Last pull: {src.last_result || <span className="mut">never</span>}</p>}
        <form action={upstreamSourceAction} className="row" style={{ alignItems: "flex-end" }}>
          <Back to={`${back}#upstream`} /><Hidden name="op" value="save" />
          <label className="f" style={{ flex: 2 }}>Their RAMP address<input name="url" type="url" required defaultValue={src?.url} placeholder="https://ramp.example.mil" /></label>
          <label className="f">Token variable<input name="token_env" required pattern="RMF_INTEG_[A-Z0-9_]{1,60}" defaultValue={src?.token_env} placeholder="RMF_INTEG_RAMP_HQ" /></label>
          <button className="sm auto" style={{ marginBottom: 10 }}>Save</button>
        </form>
        {src && <div className="actions">
          <form action={upstreamSourceAction}><Back to={`${back}#upstream`} /><Hidden name="op" value="pull" /><button className="sm" disabled={!connected}>Pull now</button></form>
          <form action={upstreamSourceAction}><Back to={`${back}#upstream`} /><Hidden name="op" value="clear" /><button className="sm danger">Stop pulling</button></form>
        </div>}
      </details>}
    </section>
  );
}
