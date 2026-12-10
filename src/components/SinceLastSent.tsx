import { lastSent, compareFigures, type PostureGroup } from "@/lib/posture-report";

/**
 * Before sending a posture report: the figures that moved the wrong way (and the right way) since the last report produced
 * for this selection, as the organization above will see them on its Reported posture page.
 */
export function SinceLastSent({ unit, fisma, groups, admin }: { unit: number | null; fisma: boolean; groups: PostureGroup[]; admin: boolean }) {
  // The last report kept is an administrator's, over every system: against anyone else's figures it compares unlike things.
  const last = admin ? lastSent(unit, fisma) : null;
  if (!last) return null;
  const c = compareFigures(groups, last);
  return (
    <section className="card noprint" id="since-sent" aria-labelledby="h-since">
      <h2 id="h-since">Since your last posture report</h2>
      <p className="small" style={{ marginTop: 0 }}>Against the report of {last.as_of.slice(0, 10)} ({last.via === "api" ? "pulled through the API" : "downloaded"}, produced by {last.produced_by}) for this selection. The organization above sees these changes when it receives the next one.</p>
      {!c.worse.length && !c.better.length ? <p className="small mut" style={{ marginBottom: 0 }}>No figure has changed in a direction that matters.</p> : <>
        {c.worse.length > 0 && <p className="small" style={{ margin: "0 0 4px" }}><b style={{ color: "var(--bad)" }}>{c.worse.length} worse:</b> {c.worse.slice(0, 8).map((m) => `${m.label} ${m.text}`).join("; ")}{c.worse.length > 8 ? "; …" : ""}. Remarks on figures (below) explain them to the organization above.</p>}
        {c.better.length > 0 && <p className="small" style={{ margin: 0 }}><b style={{ color: "var(--ok)" }}>{c.better.length} better:</b> {c.better.slice(0, 8).map((m) => `${m.label} ${m.text}`).join("; ")}{c.better.length > 8 ? "; …" : ""}.</p>}
      </>}
    </section>
  );
}
