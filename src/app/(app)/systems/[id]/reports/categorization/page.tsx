import { loadSystem } from "@/lib/page";
import { all, get } from "@/lib/db";
import { highWater } from "@/lib/rmf";
import { baselineName } from "@/lib/systems";
import { registrationPicture } from "@/lib/registration";
import { PrintButton } from "@/components/PrintButton";

export const metadata = { title: "Security categorization" };
export const dynamic = "force-dynamic";

const pre = { whiteSpace: "pre-wrap" } as const;

/**
 * The system's security categorization (RMF tasks C-1 to C-3): its information types with provisional and selected
 * impact levels (SP 800-60), the categorization (FIPS 199; CNSSI 1253 for national security systems), the rationale for
 * adjustments, and the review and approval record, with signature lines.
 */
export default async function Categorization({ params }: { params: Promise<{ id: string }> }) {
  const { sys } = await loadSystem(params);
  const types = all<{ id: number; code: string; name: string; conf: string; integ: string; avail: string; justification: string; pc: string; pi: string; pa: string; retired: number; custom: number; source: string | null }>(
    "SELECT s.id, t.code, t.name, s.conf, s.integ, s.avail, s.justification, t.conf AS pc, t.integ AS pi, t.avail AS pa, t.retired, t.custom, t.source FROM system_info_types s JOIN info_types t ON t.id = s.info_type_id WHERE s.system_id = ?", sys.id)
    .sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
  const origin = (t: { retired: number; custom: number; source: string | null }) => t.retired ? "Not in SP 800-60 as named (from RAMP's earlier list)" : t.custom ? "Custom" : t.source ? "SP 800-60 Vol. 2 Rev. 1" : "Organization-defined";
  const reg = registrationPicture(sys.id).reg;
  const overall = highWater(sys.conf, sys.integ, sys.avail);
  const derived = { c: highWater(...types.map((t) => t.conf)), i: highWater(...types.map((t) => t.integ)), a: highWater(...types.map((t) => t.avail)) };
  const differs = types.length > 0 && (derived.c !== sys.conf || derived.i !== sys.integ || derived.a !== sys.avail);
  const wf = get<{ id: number; status: string; submitted_at: string }>("SELECT id, status, submitted_at FROM workflows WHERE system_id = ? AND kind = 'categorization' ORDER BY id DESC LIMIT 1", sys.id);
  const events = wf ? all<{ role: string | null; action: string; who: string | null; comment: string; at: string }>("SELECT e.role, e.action, u.display_name AS who, e.comment, e.at FROM workflow_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.workflow_id = ? ORDER BY e.id", wf.id) : [];
  const adjusted = types.filter((t) => t.conf !== t.pc || t.integ !== t.pi || t.avail !== t.pa);
  return (
    <div style={{ maxWidth: 960 }}>
      <div className="actions noprint" style={{ marginBottom: 12 }}><PrintButton /></div>
      <h2 className="doc-title">Security Categorization</h2>
      <p><b>{sys.name}</b>{sys.acronym && ` (${sys.acronym})`} · {sys.system_type} · {reg.nss ? "national security system (CNSSI 1253)" : "FIPS 199"}</p>

      <h2>1. The system</h2>
      {sys.description ? <p style={pre}>{sys.description}</p> : <p className="mut">No description recorded.</p>}
      {sys.mission && <><h3>Mission and business functions</h3><p style={pre}>{sys.mission}</p></>}
      <p className="small">Highest classification processed: {reg.classification || "not recorded"}. Mission criticality: {reg.mission_criticality || "not recorded"}. Personally identifiable information: {sys.privacy_pii ? "yes" : "not indicated"}.</p>

      <h2>2. Information types (SP 800-60)</h2>
      {types.length ? <div className="tx"><table className="small">
        <thead><tr><th scope="col">Information type</th><th scope="col">Provisional C / I / A</th><th scope="col">Selected C / I / A</th><th scope="col">Rationale for any adjustment</th></tr></thead>
        <tbody>{types.map((t) => (
          <tr key={t.id}>
            <td><span className="mono">{t.code}</span> {t.name}<div className="mut" style={t.retired ? { color: "var(--warn)" } : undefined}>{origin(t)}</div></td>
            <td className="nowrap">{t.pc} / {t.pi} / {t.pa}</td>
            <td className="nowrap">{t.conf} / {t.integ} / {t.avail}{(t.conf !== t.pc || t.integ !== t.pi || t.avail !== t.pa) && <div className="mut">adjusted</div>}</td>
            <td style={pre}>{t.justification || ((t.conf !== t.pc || t.integ !== t.pi || t.avail !== t.pa) ? <span style={{ color: "var(--warn)" }}>No rationale recorded</span> : "")}</td>
          </tr>
        ))}</tbody>
      </table></div> : <p className="mut">No information types recorded.</p>}
      {types.length > 0 && <p className="small">{adjusted.length ? `${adjusted.length} of ${types.length} information type(s) adjusted from their provisional levels.` : "Every information type keeps its provisional levels."} Provisional levels are from SP 800-60 Vol. 2 Rev. 1 (2008); SP 800-60 Rev. 2 is still a draft.</p>}

      <h2>3. Security categorization</h2>
      <p>SC <i>{sys.acronym || sys.name}</i> = {"{"}(confidentiality, {sys.conf ?? "not set"}), (integrity, {sys.integ ?? "not set"}), (availability, {sys.avail ?? "not set"}){"}"}</p>
      {reg.nss
        ? <p>As a national security system it is categorized under CNSSI 1253, which keeps the three values separate rather than taking the high-water mark. Baseline: {baselineName(sys.baseline)}.</p>
        : <p>Overall impact (high-water mark, FIPS 200): <b>{overall ?? "not determined"}</b>. Baseline: {baselineName(sys.baseline)}.</p>}
      {differs && <p className="small">The system values differ from the high-water mark of its information types ({derived.c ?? "—"} / {derived.i ?? "—"} / {derived.a ?? "—"}); the rationale below explains the adjustment.</p>}
      <h3>Rationale for adjustments</h3>
      {sys.categorization_justification ? <p style={pre}>{sys.categorization_justification}</p> : <p className="mut">None recorded.</p>}

      <h2>4. Review and approval (RMF tasks C-2 and C-3)</h2>
      {wf ? <>
        <p>Status: <b>{wf.status}</b>, submitted {wf.submitted_at.slice(0, 10)}.</p>
        {events.length > 0 && <div className="tx"><table className="small"><thead><tr><th scope="col">Date</th><th scope="col">Action</th><th scope="col">By</th><th scope="col">Comment</th></tr></thead>
          <tbody>{events.map((e, i) => <tr key={i}><td className="nowrap">{e.at.slice(0, 10)}</td><td>{e.action}{e.role && ` (${e.role})`}</td><td>{e.who ?? "—"}</td><td style={pre}>{e.comment}</td></tr>)}</tbody></table></div>}
      </> : <p>Not yet submitted for review and approval.</p>}

      <h2>5. Approval</h2>
      <table className="small" style={{ maxWidth: 640 }}>
        <tbody>
          <tr><th scope="row" style={{ width: 220 }}>System owner</th><td style={{ height: 36 }} /></tr>
          <tr><th scope="row">Authorizing official</th><td style={{ height: 36 }} /></tr>
          <tr><th scope="row">Date</th><td style={{ height: 36 }} /></tr>
        </tbody>
      </table>
    </div>
  );
}
