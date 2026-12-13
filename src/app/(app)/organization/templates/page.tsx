import Link from "next/link";
import { requireUser, canView } from "@/lib/auth";
import { listTemplates, canManage } from "@/lib/system-templates";
import { NAME_MAX, DESCRIPTION_MAX } from "@/lib/system-template-core";
import { updateSystemTemplate, deleteSystemTemplate } from "@/app/actions";
import { baselineName } from "@/lib/systems";
import { revName } from "@/lib/rev";
import { Back, Flash, Hidden, Kpi, fmtDate } from "@/components/ui";

export const metadata = { title: "System templates" };

export default async function Templates({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const list = await listTemplates();
  const back = "/organization/templates";
  return (
    <>
      <div className="head">
        <div><h1>System templates</h1><div className="sub">Saved control selections, with statements where chosen, that new systems start from on their Select step (S-1, S-2, S-3)</div></div>
      </div>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Templates" v={list.length} />
        <Kpi l="With statements" v={list.filter((t) => (t.stats?.statements ?? 0) > 0).length} h="Copied as statements to review" />
        <Kpi l="Rev. 5" v={list.filter((t) => t.control_rev === "rev5").length} />
        <Kpi l="Rev. 4" v={list.filter((t) => t.control_rev === "rev4").length} />
      </div>
      <div className="card">
        <p className="small" style={{ marginTop: 0 }}>An administrator or a system&apos;s ISSM saves a template from the system&apos;s <b>Select</b> step, under System templates. A system with no controls selected yet can then start from it there. A template is a copy: later changes to the system it came from don&apos;t change it, and deleting a template doesn&apos;t change the systems that started from it.</p>
        {!list.length && <div className="empty">No templates yet.</div>}
        {list.map((t) => {
          const mine = canManage(u, t);
          return (
            <div key={t.id} id={`t-${t.id}`} style={{ borderTop: "1px solid var(--line)", padding: "12px 0" }}>
              <div><b>{t.name}</b> <span className="small mut">{revName(t.control_rev)} · {baselineName(t.baseline)}</span></div>
              {t.description && <div className="small">{t.description}</div>}
              <div className="small mut">
                {t.stats ? <>{t.stats.controls} controls selected, {t.stats.tailoredOut} tailored out, {t.stats.inherited} inherited, {t.stats.statements} statements, {t.stats.params} with parameter values.</> : <>This template can no longer be read.</>}
                {" "}Saved {fmtDate(t.created_at)}{t.creator && <> by {t.creator}</>}
                {t.source_system_id && <> from {canView(u, t.source_system_id) ? <Link href={`/systems/${t.source_system_id}/select`}>{t.source_name}</Link> : "a system"}</>}.
              </div>
              {mine && (
                <details style={{ marginTop: 6 }}>
                  <summary className="small">Rename or delete</summary>
                  <form action={updateSystemTemplate}>
                    <Back to={`${back}#t-${t.id}`} /><Hidden name="id" value={t.id} />
                    <label className="f">Name<input name="name" defaultValue={t.name} required maxLength={NAME_MAX} /></label>
                    <label className="f">Description<textarea name="description" defaultValue={t.description} maxLength={DESCRIPTION_MAX} /></label>
                    <button className="sm">Save</button>
                  </form>
                  <form action={deleteSystemTemplate} style={{ marginTop: 6 }}>
                    <Back to={back} /><Hidden name="id" value={t.id} />
                    <button className="sm danger" aria-label={`Delete template ${t.name}`}>Delete template</button>
                  </form>
                </details>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
