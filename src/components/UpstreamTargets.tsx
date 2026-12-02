import { upstreamTargets, targetChecks } from "@/lib/posture-report";
import type { PostureMetric } from "@/lib/posture-report";
import { upstreamTargetsAction } from "@/app/actions";
import { Back, Chip, Hidden } from "@/components/ui";

/**
 * The targets the organization above set for this one, imported from its targets file, and whether these figures meet them:
 * a summary here; each figure's own target shows in its table.
 */
export function UpstreamTargets({ back, admin, groups }: { back: string; admin: boolean; groups: { metrics: PostureMetric[] }[] }) {
  const up = upstreamTargets();
  if (!up && !admin) return null;
  const j = up ? targetChecks({ metrics: groups.map((g) => ({ title: "", metrics: g.metrics })) }, up.targets) : null;
  return (
    <section className="card noprint" id="upstream" aria-labelledby="h-up">
      <h2 id="h-up">Targets from the organization above</h2>
      {up ? <>
        <p className="small" style={{ marginTop: 0 }}>Set by <b>{up.organization}</b> on {up.issued_at.slice(0, 10)} ({up.issued_by}); imported {up.imported_at.slice(0, 10)} by {up.imported_by}. Checksum verified on import.</p>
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
        {up && <form action={upstreamTargetsAction} className="auto"><Back to={`${back}#upstream`} /><Hidden name="op" value="clear" /><button className="sm danger" style={{ marginBottom: 10 }}>Remove</button></form>}
      </div>}
    </section>
  );
}
