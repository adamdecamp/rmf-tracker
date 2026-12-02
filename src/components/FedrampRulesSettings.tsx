import { fr26ReleaseCheck } from "@/lib/fedramp26";
import { networkMode } from "@/lib/network";
import { fr26ReleaseAction } from "@/app/actions";
import { Back, Chip, Hidden } from "@/components/ui";

/** Which FedRAMP Consolidated Rules release RAMP bundles, and whether FedRAMP has published a newer one. */
export function FedrampRulesSettings({ back }: { back: string }) {
  const c = fr26ReleaseCheck();
  const online = networkMode() === "connected";
  return (
    <div className="card" id="fedramp-rules">
      <h2>FedRAMP Consolidated Rules</h2>
      <p className="small">RAMP bundles release <b>{c.bundled}</b> of FedRAMP&apos;s machine-readable rules, unchanged and checked against its schema. A newer release is bundled with a RAMP update, not downloaded into a running installation, so the rules every system is checked against stay the ones that were reviewed.</p>
      {c.last && <p className="small">Latest published release when checked {c.last.checked.slice(0, 16).replace("T", " ")} UTC: <b>{c.last.tag}</b>{c.last.published ? ` (${c.last.published.slice(0, 10)})` : ""}{" "}
        {c.state === "newer" ? <Chip v="Newer than bundled" tone="warn" /> : c.state === "current" ? <Chip v="Bundled release is current" tone="ok" /> : null}
        {c.last.url && <> · <a href={c.last.url} target="_blank" rel="noreferrer">release notes</a></>}</p>}
      {c.error && <p className="small" style={{ color: "var(--bad)" }}>Last check failed: {c.error}</p>}
      {online ? <form action={fr26ReleaseAction}><Back to={`${back}#fedramp-rules`} /><Hidden name="op" value="check" /><button className="sm">Check for a newer release</button> <span className="small mut">Asks GitHub&apos;s API (api.github.com must be on the outbound allow list).</span></form>
        : <p className="small mut">Air-gapped: check github.com/FedRAMP/rules/releases on a connected machine.</p>}
    </div>
  );
}
