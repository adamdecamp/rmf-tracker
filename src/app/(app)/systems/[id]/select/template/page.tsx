import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { q } from "@/lib/db";
import { listTemplates, previewApply, canSaveFrom } from "@/lib/system-templates";
import { NAME_MAX, DESCRIPTION_MAX } from "@/lib/system-template-core";
import { applySystemTemplate, saveSystemTemplate } from "@/app/actions";
import { baselineName } from "@/lib/systems";
import { revName, bareId } from "@/lib/rev";
import { Back, Chip, Flash, Hidden, fmtDate } from "@/components/ui";

export const metadata = { title: "System templates" };

const SHOWN = 60;

export default async function SystemTemplate({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, edit } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/select/template`;
  const have = (await q.get<{ n: number }>("SELECT COUNT(*) AS n FROM system_controls WHERE system_id = ?", sys.id))!.n;
  const all = await listTemplates();
  const same = all.filter((t) => t.control_rev === sys.control_rev);
  const chosen = sp.t && Number(sp.t) > 0 ? await previewApply(sys.id, Number(sp.t)) : null;
  const plan = chosen?.plan ?? null;
  const labels = new Map(plan ? (await q.all<{ id: string; label: string }>("SELECT id, label FROM controls WHERE rev = ?", sys.control_rev)).map((r) => [r.id, r.label]) : []);
  const lab = (ids: string[]) => ids.slice(0, SHOWN).map((id) => labels.get(id) ?? bareId(id).toUpperCase()).join(", ") + (ids.length > SHOWN ? ` and ${ids.length - SHOWN} more` : "");
  const saver = canSaveFrom(u, sys.id);
  return (
    <>
      <Flash sp={sp} />
      <p><Link href={`/systems/${sys.id}/select`}>← Select</Link></p>
      {have === 0 ? (
        <div className="card">
          <h2>Start from a template</h2>
          <p className="small">A template is another system&apos;s control selection, saved by an administrator or that system&apos;s ISSM: the baseline, overlays, tailoring decisions, allocation and inheritance, and where they chose, its implementation statements, responsible roles and parameter values. Applying it fills this system&apos;s empty selection in one step. Copied statements are marked as copies until someone reviews them for this system, as statements copied from another system are. Implementation and assessment status always start fresh.</p>
          {same.length ? (
            <table>
              <thead><tr><th scope="col">Template</th><th scope="col">Baseline</th><th scope="col" className="num">Controls</th><th scope="col" className="num">Statements</th><th scope="col">Saved</th><th scope="col"></th></tr></thead>
              <tbody>{same.map((t) => (
                <tr key={t.id}>
                  <td><b>{t.name}</b>{t.description && <div className="small mut">{t.description}</div>}</td>
                  <td className="small">{baselineName(t.baseline)}</td>
                  <td className="num">{t.stats?.controls ?? "—"}</td>
                  <td className="num">{t.stats?.statements ?? "—"}</td>
                  <td className="small">{fmtDate(t.created_at)}{t.creator && <> by {t.creator}</>}</td>
                  <td><Link className="btn sm" href={`${back}?t=${t.id}#preview`}>Preview</Link></td>
                </tr>
              ))}</tbody>
            </table>
          ) : <div className="empty">No templates for {revName(sys.control_rev)} yet.{all.length > same.length && ` ${all.length - same.length} saved for another revision.`} An administrator or a system&apos;s ISSM saves one from a system whose selection is finished.</div>}
        </div>
      ) : (
        <div className="note">This system already has {have} control(s) selected, so a template can&apos;t be applied here: templates fill an empty selection only, so nothing already recorded is overwritten. Use <Link href={`/systems/${sys.id}/controls/copy`}>Reuse statements</Link> to copy statements into existing controls.</div>
      )}
      {chosen && (
        <div className="card" id="preview">
          <h2>Preview: {chosen.template.name}</h2>
          {chosen.problem ? <div className="note">{chosen.problem}</div> : plan && <>
            <ul className="small">
              <li><b>{plan.rows.filter((r) => r.included).length}</b> controls selected and <b>{plan.rows.filter((r) => !r.included).length}</b> tailored out, with their justifications. The baseline is recorded as {baselineName(chosen.template.t!.baseline)}.</li>
              <li><b>{plan.rows.filter((r) => r.copied).length}</b> implementation statements copied, to review for this system{plan.rows.some((r) => r.param_values !== "{}") && <>, and parameter values for <b>{plan.rows.filter((r) => r.param_values !== "{}").length}</b> controls</>}.</li>
              <li><b>{plan.rows.filter((r) => r.inherited_from).length}</b> controls inherited from a common control provider that still offers them.</li>
              {plan.providerDropped.length > 0 && <li>{plan.providerDropped.length} inherited control(s) whose provider no longer offers them keep their allocation without a provider: {lab(plan.providerDropped)}.</li>}
              {plan.external.length > 0 && <li>{plan.external.length} control(s) were inherited from the source system&apos;s own external provider, which isn&apos;t copied; choose this system&apos;s provider on each: {lab(plan.external)}.</li>}
              {plan.missing.length > 0 && <li>{plan.missing.length} control(s) are no longer in the catalog and are skipped: {plan.missing.slice(0, SHOWN).map((x) => bareId(x).toUpperCase()).join(", ")}.</li>}
            </ul>
            {edit ? (
              <form action={applySystemTemplate}>
                <Back to={`${back}?t=${chosen.template.id}#preview`} /><Hidden name="system_id" value={sys.id} /><Hidden name="template_id" value={chosen.template.id} />
                {sys.categorization_status !== "approved" && <label className="chk"><input type="checkbox" name="force" /> Proceed anyway before categorization approval</label>}
                <button className="pri">Apply this template</button>
              </form>
            ) : <p className="small mut">Only the system&apos;s SO, ISSM, ISSO, CCP or PO can apply a template.</p>}
          </>}
        </div>
      )}
      {have > 0 && saver && (
        <form action={saveSystemTemplate} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <h2>Save this system as a template</h2>
          <p className="small">Saves a copy of this system&apos;s control selection for new systems of the same kind to start from. Later changes here don&apos;t change the template. Every system&apos;s editors can apply it, so include statements and parameter values only if they suit other systems and may be shared with them; they are not copied into a system registered at a lower classification.</p>
          <div className="row">
            <label className="f" style={{ flex: 1 }}>Name<input name="name" required maxLength={NAME_MAX} placeholder="Moderate SaaS application on the enterprise cloud" /></label>
          </div>
          <label className="f">Description<textarea name="description" maxLength={DESCRIPTION_MAX} placeholder="When to use it, and what a new system still has to decide." /></label>
          <label className="chk"><input type="checkbox" name="statements" /> Include implementation statements and responsible roles (shared with every system&apos;s editors)</label>
          <label className="chk"><input type="checkbox" name="params" /> Include parameter values (organization-defined values)</label>
          <button className="pri">Save template</button> <Chip v={`${have} controls`} />
        </form>
      )}
      <p className="small"><Link href="/organization/templates">All templates</Link></p>
    </>
  );
}
