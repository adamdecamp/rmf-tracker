import Link from "next/link";
import { notFound } from "next/navigation";
import { loadSystem } from "@/lib/page";
import { frVuln, linkedPoam } from "@/lib/fedramp-ver";
import { frVulnAction } from "@/app/actions";
import { EDITOR_ROLES } from "@/lib/rmf";
import { DISPOSITIONS, poamMismatch } from "@/lib/fedramp-ver-core";
import { Back, Chip, Flash, Hidden, KeyedSelect } from "@/components/ui";

export const metadata = { title: "FedRAMP vulnerability" };
export const dynamic = "force-dynamic";

const PAIN = ["N0: extremely unlikely to have any adverse effect", "N1: minimal effects on one or more agencies", "N2: narrow effects on one or more agencies", "N3: disruptive effect on one agency",
  "N4: debilitating effect on one agency, or disruptive on more than one", "N5: debilitating effect on more than one agency"];
const dt = (v: string | null) => (v ? v.slice(0, 16) : "");
const yn = (v: number | null) => (v == null ? "" : v ? "yes" : "no");

/** One vulnerability record: its evaluation (VER-EVA), reductions, acceptance and final disposition. */
export default async function FrVulnPage({ params, searchParams }: { params: Promise<{ id: string; vid: string }>; searchParams: Promise<Record<string, string>> }) {
  const { vid } = await params;
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const r = frVuln(sys.id, Number(vid));
  if (!r) notFound();
  const { v, st } = r;
  const back = `/systems/${sys.id}/fedramp/vulns/${v.id}`;
  const edit = can(EDITOR_ROLES);
  const poam = linkedPoam(sys.id, v);
  const mismatch = poam ? poamMismatch(v, poam.status) : null;
  return (
    <>
      <Flash sp={sp} />
      <p className="small"><Link href={`/systems/${sys.id}/fedramp/vulns`}>← Vulnerabilities</Link></p>
      <div className="card">
        <h2>VULN-{v.id}: {v.title} {v.disposition ? <Chip v={v.disposition} tone="ok" /> : v.accepted ? <Chip v="Accepted" tone="warn" /> : st.overdue ? <Chip v="Overdue" tone="bad" /> : <Chip v="Open" tone="info" />}</h2>
        <p className="small">Detected {v.detected_at.slice(0, 16).replace("T", " ")} UTC by {v.detection_source || "an unrecorded source"}{v.source === "scan" ? ` (scan plugin ${v.source_ref})` : v.source === "finding" ? ` (tool finding #${v.source_ref})` : ""}.{v.cves.length > 0 && ` CVEs: ${v.cves.join(", ")}.`}{v.kev_due && ` In CISA's KEV catalog, due ${v.kev_due} (VDR-TFR-KEV).`}</p>
        <p className="small">Evaluation due {st.evaluationDue?.slice(0, 10) ?? "—"} (VER-TFR-EVU){st.mitigationDue && <> · next reduction due {st.mitigationDue.slice(0, 10)} (VDR-TFR-PVR)</>}{st.acceptBy && <> · must be accepted if not fully mitigated or remediated by {st.acceptBy.slice(0, 10)} (VER-TFR-MAV)</>}</p>
        {st.why.length > 0 && <p className="small" style={{ color: "var(--bad)" }}>{st.why.join(" ")}</p>}
        {v.reductions.length > 0 && <p className="small">Reductions: {v.reductions.map((x) => `N${x.rating} on ${x.at.slice(0, 10)}`).join(", ")}</p>}
        <p className="small mut">Deadlines come from the bundled rules for the system&apos;s class. Mitigation is counted from the evaluation, or from the last reduction: the rules count from evaluation and don&apos;t say how a reduction restarts the clock.</p>
      </div>
      <div className="card">
        <h2>POA&amp;M</h2>
        {poam ? <p className="small"><Link href={`/systems/${sys.id}/poam/${poam.id}`}>#{poam.id} {poam.weakness}</Link> <Chip v={poam.status} /> <span className="mut">{poam.how === "linked" ? "linked here" : poam.how === "scan" ? "the scan item for this plugin" : "raised from the tool finding"}</span></p>
          : <p className="small mut">No POA&amp;M item tracks this record.</p>}
        {mismatch && <p className="small" style={{ color: "var(--warn)" }}>{mismatch} Nothing changes automatically: accepting risk on a POA&amp;M item is the AO&apos;s decision.</p>}
        {edit && <div className="actions">
          {!poam && <form action={frVulnAction}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="raise" /><Hidden name="vuln_id" value={v.id} /><button className="sm">Raise a POA&amp;M item</button></form>}
          <form action={frVulnAction} className="row" style={{ alignItems: "flex-end" }}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="link" /><Hidden name="vuln_id" value={v.id} />
            <label className="f">Link to POA&amp;M item #<input name="poam_id" defaultValue={v.poam_id ?? ""} placeholder="Blank to clear" style={{ width: 120 }} /></label><button className="sm auto" style={{ marginBottom: 10 }}>Save</button></form>
        </div>}
      </div>
      {edit && <div className="card">
        <h2>Evaluation</h2>
        <form action={frVulnAction}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="save" /><Hidden name="vuln_id" value={v.id} />
          <div className="row">
            <label className="f" style={{ flex: 3 }}>Description (short, non-sensitive)<input name="title" required defaultValue={v.title} /></label>
            <label className="f">Detection source<input name="detection_source" defaultValue={v.detection_source} /></label>
          </div>
          <div className="row">
            <label className="f">Evaluation completed (UTC)<input type="datetime-local" name="evaluated_at" defaultValue={dt(v.evaluated_at)} /></label>
            <label className="f">Internet-reachable (VER-EVA-EIR)<KeyedSelect name="irv" defaultValue={yn(v.irv)}><option value="">—</option><option value="yes">Yes</option><option value="no">No</option></KeyedSelect></label>
            <label className="f">Likely exploitable (VER-EVA-ELX)<KeyedSelect name="lev" defaultValue={yn(v.lev)}><option value="">—</option><option value="yes">Yes</option><option value="no">No</option></KeyedSelect></label>
            <label className="f">N-rating (VER-EVA-EPA)<KeyedSelect name="pain" defaultValue={v.pain == null ? "" : String(v.pain)}><option value="">—</option>{PAIN.map((t, i) => <option key={i} value={i}>{t}</option>)}</KeyedSelect></label>
          </div>
          <p className="small mut" style={{ marginTop: -4 }}>Assume exploitation can be automated unless there is evidence otherwise (VER-EVA-AIA). Once evaluated, a lower N-rating is recorded as a reduction.</p>
          <label className="f">Potential agency impact<input name="impact" defaultValue={v.impact} /></label>
          <div className="row">
            <label className="f">Next reduction expected<input type="date" name="next_date" defaultValue={v.next_at?.slice(0, 10) ?? ""} /></label>
            <label className="f">to<KeyedSelect name="next_rating" defaultValue={v.next_rating == null ? "" : String(v.next_rating)}><option value="">—</option>{[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>N{n}</option>)}</KeyedSelect></label>
          </div>
          <label className="f">Supplementary risk information<textarea name="supplementary" rows={2} defaultValue={v.supplementary} placeholder="What helps agencies assess or mitigate the risk to their data" /></label>
          <label className="chk"><input type="checkbox" name="accepted" defaultChecked={!!v.accepted} /> Accepted vulnerability (not to be fully mitigated or remediated within 192 days of evaluation)</label>
          <label className="f">Why it is accepted<textarea name="acceptance" rows={2} defaultValue={v.acceptance} /></label>
          <div className="row">
            <label className="f">Final disposition<KeyedSelect name="disposition" defaultValue={v.disposition}><option value="">— still active</option>{DISPOSITIONS.map((d) => <option key={d}>{d}</option>)}</KeyedSelect></label>
            <label className="f">On (UTC)<input type="datetime-local" name="disposed_at" defaultValue={dt(v.disposed_at)} /></label>
          </div>
          <button className="sm pri">Save</button>
        </form>
      </div>}
    </>
  );
}
