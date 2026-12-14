import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { IMPACT, highWater } from "@/lib/rmf";
import { overallImpact } from "@/lib/systems";
import { infoTypeLabel } from "@/lib/info-types-core";
import { specialFactors, infoTypeData } from "@/lib/info-types";
import { addInfoType, updateInfoType, saveCategorization } from "@/app/actions";
import { TaskList } from "@/components/TaskList";
import { WorkflowPanel } from "@/components/WorkflowPanel";
import { Back, Chip, Flash, Hidden, Select } from "@/components/ui";

export const metadata = { title: "Categorize" };

export default async function Categorize({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, edit, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/categorize`;
  const types = all<{ id: number; code: string; name: string; category: string; conf: string; integ: string; avail: string; custom: number; source: string | null }>("SELECT * FROM info_types WHERE retired = 0")
    .sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
  // SP 800-60's appendices: C.2 and C.3 (management and support), D (mission-based), as its own section titles.
  const area = new Map(infoTypeData().types.map((t) => [t.code, t.area]));
  const groupOf = (code: string) => `${code.startsWith("D.") ? "Mission-based" : "Management and support"}: ${area.get(code) ?? ""}`;
  const mine = all<{ id: number; code: string; name: string; conf: string; integ: string; avail: string; justification: string; pc: string; pi: string; pa: string; retired: number; source: string | null }>(
    "SELECT s.id, t.code, t.name, t.retired, t.source, s.conf, s.integ, s.avail, s.justification, t.conf AS pc, t.integ AS pi, t.avail AS pa FROM system_info_types s JOIN info_types t ON t.id = s.info_type_id WHERE s.system_id = ? ORDER BY t.code", sys.id);
  const derived = { c: highWater(...mine.map((m) => m.conf)), i: highWater(...mine.map((m) => m.integ)), a: highWater(...mine.map((m) => m.avail)) };
  const overall = overallImpact(sys);
  const locked = sys.categorization_status === "in review";
  const ed = edit && !locked;
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g-21">
        <div>
          <div className="card">
            <h2>Security categorization (FIPS 199)</h2>
            <p className="small mut">SC <i>system</i> = {"{"}(confidentiality, {sys.conf ?? "—"}), (integrity, {sys.integ ?? "—"}), (availability, {sys.avail ?? "—"}){"}"} · overall (high-water mark): <Chip v={overall ?? "Not categorized"} tone="" /> · status <Chip v={sys.categorization_status} /></p>
            <form action={saveCategorization}>
              <Back to={back} /><Hidden name="system_id" value={sys.id} />
              <div className="row">
                {(["conf", "integ", "avail"] as const).map((k, i) => (
                  <label key={k} className="f">{["Confidentiality", "Integrity", "Availability"][i]}
                    <Select name={k} value={sys[k]} options={IMPACT} />
                    <span className="hint">From information types: {[derived.c, derived.i, derived.a][i] ?? "—"}</span>
                  </label>
                ))}
              </div>
              <label className="f">Rationale for adjustments to provisional impact levels (SP 800-60 Vol. I §4)<textarea name="categorization_justification" defaultValue={sys.categorization_justification} disabled={!ed} /></label>
              {ed && <button className="pri">Save categorization</button>}
              {locked && <p className="small mut">Editing is locked while the categorization is in review.</p>}
            </form>
          </div>

          <div className="card tight">
            <h2>Information types (P-12, SP 800-60)</h2>
            <table>
              <thead><tr><th scope="col">Information type</th><th scope="col">C</th><th scope="col">I</th><th scope="col">A</th><th scope="col">Adjustment rationale</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{mine.map((m) => (
                <tr key={m.id}>
                  <td><span className="mono">{m.code}</span> {m.name}<div className="small mut">Provisional {m.pc}/{m.pi}/{m.pa}</div>{!!m.retired && <div className="small"><Chip v="Not in SP 800-60 as named" tone="warn" /> From RAMP's earlier list, whose code names a different type in SP 800-60 (or none). Add the matching SP 800-60 type and remove this one; the levels set here aren't changed.</div>}
                    {(() => {
                      const f = m.source && !m.retired ? specialFactors(m.code) : null;
                      if (!f) return null;
                      const parts = (["conf", "integ", "avail"] as const).filter((k) => f[k]);
                      return <details style={{ marginTop: 4 }}><summary className="small">SP 800-60 special factors ({parts.map((k) => ({ conf: "C", integ: "I", avail: "A" })[k]).join(", ")})</summary>
                        {parts.map((k) => <div key={k} className="small" style={{ marginTop: 6 }}><b>{({ conf: "Confidentiality", integ: "Integrity", avail: "Availability" })[k]}:</b> <span style={{ whiteSpace: "pre-wrap" }}>{f[k]}</span></div>)}
                        <p className="small mut" style={{ marginTop: 6 }}>From SP 800-60 Vol. 2 Rev. 1. Where one applies, set the level and record why in the rationale.</p>
                      </details>;
                    })()}</td>
                  {ed ? (
                    <td colSpan={5}>
                      <form action={updateInfoType} className="row">
                        <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="id" value={m.id} />
                        {(["conf", "integ", "avail"] as const).map((k) => <label key={k} className="f auto" style={{ width: 110 }}><Select name={k} required value={m[k]} options={IMPACT} /></label>)}
                        <label className="f" style={{ flex: 3 }}><span className="sr-only">Justification</span><input name="justification" defaultValue={m.justification} placeholder="Why the level differs from provisional" /></label>
                        <div className="auto actions" style={{ marginBottom: 10 }}><button className="sm" aria-label={`Save ${m.name}`}>Save</button><button className="sm danger" name="op" value="remove" aria-label={`Remove ${m.name}`}>Remove</button></div>
                      </form>
                    </td>
                  ) : (
                    <><td><Chip v={m.conf} /></td><td><Chip v={m.integ} /></td><td><Chip v={m.avail} /></td><td className="small">{m.justification}</td><td /></>
                  )}
                </tr>
              ))}</tbody>
            </table>
            {ed && (
              <div style={{ padding: 16 }}>
                <form action={addInfoType} className="row">
                  <Back to={back} /><Hidden name="system_id" value={sys.id} />
                  <label className="f" style={{ flex: 4 }}>Add an SP 800-60 information type<Select name="info_type_id" required options={types.map((t) => ({ v: t.id, l: infoTypeLabel(t), g: t.custom ? "Custom" : t.source ? groupOf(t.code) : "Organization-defined" }))} /></label>
                  <button className="auto" style={{ marginBottom: 10 }}>Add</button>
                </form>
                <details>
                  <summary className="small">Define a custom information type</summary>
                  <form action={addInfoType} className="row" style={{ marginTop: 8 }}>
                    <Back to={back} /><Hidden name="system_id" value={sys.id} />
                    <label className="f">Code<input name="custom_code" placeholder="e.g. ORG.1" /></label>
                    <label className="f" style={{ flex: 3 }}>Name<input name="custom_name" required /></label>
                    {(["conf", "integ", "avail"] as const).map((k, i) => <label key={k} className="f">{["C", "I", "A"][i]}<Select name={k} required value="Low" options={IMPACT} /></label>)}
                    <button className="auto" style={{ marginBottom: 10 }}>Create &amp; add</button>
                  </form>
                </details>
                <p className="small mut">The {types.filter((t) => !t.custom).length} types and their provisional levels are from SP 800-60 Vol. 2 Rev. 1 (Appendices C and D), plus organization-defined PII and CUI starting points. Information Sharing (C.3.5.9) and the two modes of delivery (D.26) have no provisional levels there, so they aren't listed. SP 800-60 Rev. 2 is still a draft.</p>
              </div>
            )}
          </div>
        </div>
        <div>
          <WorkflowPanel u={u} systemId={sys.id} kind="categorization" back={back} note={can(["AO", "AODR"]) ? "As AO/AODR you approve the categorization at the final stage (C-3)." : undefined} />
        </div>
      </div>
      <TaskList systemId={sys.id} step="categorize" back={back} canEdit={edit || can(["AO", "AODR"])} />
    </>
  );
}
