import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { families } from "@/lib/catalog";
import { EDITOR_ROLES } from "@/lib/rmf";
import { revName } from "@/lib/rev";
import { Back, Flash, Hidden, KeyedSelect } from "@/components/ui";
import { CheckAll } from "@/components/CheckAll";
import { copySources, copyPreview, copiedWaiting, countActions, excerpt, parseSource, pickValue, sourceParam, type CopyRow } from "@/lib/statement-copy";
import { copyStatementsAction, importSspAction, removeSspImportAction } from "@/app/actions";
import { sspImports } from "@/lib/ssp-import";
import { q } from "@/lib/db";

export const metadata = { title: "Copy statements" };

const sysLabel = (s: { name: string; acronym: string | null }) => (s.acronym ? `${s.name} (${s.acronym})` : s.name);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/**
 * Copy implementation statements into this system from another system or from the organization's standard statements
 * (S-4, I-1). Choosing a source shows what would happen to each control; only the ticked controls are copied.
 */
export default async function CopyStatements({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const controls = `/systems/${sys.id}/controls`;
  const head = <><p className="small"><Link href={controls}>← Controls</Link></p><h2 className="doc-title">Copy or import implementation statements</h2></>;
  if (!can(EDITOR_ROLES)) return <>{head}<div className="card"><p style={{ margin: 0 }}>You need one of these roles on this system to copy statements into it: {EDITOR_ROLES.join(", ")}.</p></div></>;

  const { org, systems, classification } = copySources(u, sys.id);
  const usable = systems.filter((s) => !s.problem), blocked = systems.filter((s) => s.problem);
  const fams = families(sys.control_rev);
  const family = fams.some((f) => f.id === sp.family) ? sp.family : "";
  const source = parseSource(sp.source);
  const pv = source ? copyPreview(u, sys.id, source, family || undefined) : null;
  const chosen = source ? sourceParam(source) : "";
  const files = await sspImports(sys.id);
  const file = source?.kind === "file" ? files.find((f) => f.id === source.id) : undefined;
  const here = source ? `${controls}/copy?source=${chosen}${family ? `&family=${family}` : ""}` : `${controls}/copy`;
  const waiting = copiedWaiting(sys.id).length;
  const noControls = !(await q.get("SELECT 1 AS x FROM system_controls WHERE system_id = ?", sys.id));
  // RAMP's statements about itself are offered on the system that is RAMP (by its name), or when asked for.
  const rampOffer = source?.kind === "ramp" || /\bramp\b/i.test(`${sys.name} ${sys.acronym ?? ""}`);
  const srcHref = (r: CopyRow) => (!source || !r.from_id || source.kind === "file" || source.kind === "ramp" ? null : source.kind === "org" ? `/catalog/${r.from_id}` : `/systems/${source.id}/controls/${r.from_id}`);

  return (
    <>
      <Flash sp={sp} />
      {head}
      <div className="card">
        <p style={{ marginTop: 0 }}>Start this system&apos;s statements from another system&apos;s, or from the organization&apos;s standard statements, instead of typing them again. You see what would happen to each control before anything changes, and only the controls you tick are copied.</p>
        <p className="small mut" style={{ marginBottom: 0 }}>A copied statement is marked on the Controls tab until someone reviews it for this system. Implementation status, control type, inheritance, tailoring and evidence are not copied: they are facts about this system. For documents every system relies on, use the <Link href="/organization/policies">policy library</Link>.</p>
        {waiting > 0 && <p className="small" style={{ margin: "6px 0 0" }}><Link href={`${controls}?copied=1`}>{plural(waiting, "copied statement")} on this system {waiting === 1 ? "is" : "are"} waiting for review</Link>.</p>}
      </div>

      <form action={importSspAction} className="card">
        <Back to={`${controls}/copy`} /><Hidden name="system_id" value={sys.id} />
        <h2>Bring statements in from a Word SSP</h2>
        <p className="small">Upload the system security plan you have now (.docx). RAMP finds each control&apos;s statement, either under a heading that starts with the control (&quot;AC-2 Account Management&quot;, as in the FedRAMP template) or in a table with a control column and an implementation statement column. You then see the same preview as below and tick what to bring in. The file itself is not kept.</p>
        <div className="row">
          <label className="f" style={{ flex: 2 }}>Word document<input type="file" name="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required /></label>
          <button className="auto" style={{ marginBottom: 10 }}>Read the Word file</button>
        </div>
        {files.length > 0 && (
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {files.map((f) => (
              <li key={f.id}><Link href={`${controls}/copy?source=file:${f.id}`}>{f.file_name}</Link>: {plural(f.n, "statement")}, read {f.created_at.slice(0, 10)}{f.by ? ` by ${f.by}` : ""}</li>
            ))}
          </ul>
        )}
      </form>

      {!org && !systems.length && !files.length && !rampOffer ? (
        <div className="card"><p style={{ margin: 0 }}>There is nothing to copy from yet. No other system you can open has a statement for one of this system&apos;s selected controls, and the organization has no <Link href={`/catalog/statements?rev=${sys.control_rev}`}>standard statements</Link> for them.{!waiting && " Select a control baseline first if this system has no controls."}</p></div>
      ) : (
        <form className="card row" method="get">
          <label className="f" style={{ flex: 2 }}>Copy from
            <KeyedSelect name="source" defaultValue={chosen} required>
              <option value="">Choose a source</option>
              {files.length > 0 && <optgroup label="Word files uploaded here">{files.map((f) => <option key={f.id} value={`file:${f.id}`}>{f.file_name}: {plural(f.n, "statement")}</option>)}</optgroup>}
              {rampOffer && <option value="ramp">RAMP&apos;s statements about itself, for registering RAMP</option>}
              {org > 0 && <option value="org">The organization&apos;s standard statements ({plural(org, "control")} of this system)</option>}
              {usable.some((s) => !s.disposed) && <optgroup label="Systems you can open">{usable.filter((s) => !s.disposed).map((s) => <option key={s.id} value={s.id}>{sysLabel(s)}: {plural(s.n, "statement")}{s.rev !== sys.control_rev ? `, ${revName(s.rev)}` : ""}</option>)}</optgroup>}
              {usable.some((s) => s.disposed) && <optgroup label="Decommissioned systems">{usable.filter((s) => s.disposed).map((s) => <option key={s.id} value={s.id}>{sysLabel(s)}: {plural(s.n, "statement")}{s.rev !== sys.control_rev ? `, ${revName(s.rev)}` : ""}</option>)}</optgroup>}
            </KeyedSelect>
          </label>
          <label className="f">Family<KeyedSelect name="family" defaultValue={family}><option value="">All families</option>{fams.map((f) => <option key={f.id} value={f.id}>{f.id.toUpperCase()} {f.title}</option>)}</KeyedSelect></label>
          <button className="auto" style={{ marginBottom: 10 }}>Show what would be copied</button>
        </form>
      )}
      {blocked.length > 0 && <p className="small mut">Not offered, because {blocked.length === 1 ? "it is" : "they are"} registered at a higher classification than this system: {blocked.map(sysLabel).join(", ")}. Statements are not copied from a higher classification to a lower one.{!classification && <> This system has no classification recorded; if it is at that level too, <Link href={`/systems/${sys.id}/prepare#registration`}>record it in the registration profile</Link> first.</>}</p>}

      {pv && pv.problem !== null && <div className="card"><p role="alert" style={{ margin: 0, color: "var(--bad)" }}>{pv.problem}</p></div>}
      {file && pv && pv.problem === null && (
        <div className="card">
          <h2>What was found in {file.file_name}</h2>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            <li>Statements for <b>{plural(file.report.found, "control")}</b>{file.report.tables || file.report.sections ? ` (${[file.report.sections && `${file.report.sections} under headings`, file.report.tables && `${file.report.tables} in tables`].filter(Boolean).join(", ")})` : ""}; {plural(file.report.matched, "is", "are")} selected for this system.</li>
            {file.report.notHere.length > 0 && <li>Not in this system&apos;s baseline, so not offered: {file.report.notHere.slice(0, 40).join(", ")}{file.report.notHere.length > 40 ? ` and ${file.report.notHere.length - 40} more` : ""}. <Link href={`/systems/${sys.id}/select`}>Select them</Link> first if they belong.</li>}
            {file.report.out.length > 0 && <li>Tailored out here, so left alone: {file.report.out.join(", ")}.</li>}
            {file.report.duplicates.length > 0 && <li>Found more than once (the longer text is offered): {file.report.duplicates.join(", ")}.</li>}
          </ul>
          <p className="small mut" style={{ margin: "8px 0 0" }}>Read each statement before you tick it: a plan&apos;s layout can put a heading&apos;s neighbour text in the wrong place. Statement quality checks run on what you bring in, as on anything typed.</p>
          <form action={removeSspImportAction} style={{ marginTop: 8 }}>
            <Back to={`${controls}/copy`} /><Hidden name="system_id" value={sys.id} /><Hidden name="import_id" value={file.id} />
            <button className="sm">Remove what was read from this file</button>
          </form>
        </div>
      )}
      {pv && pv.problem === null && (() => {
        const n = countActions(pv.rows);
        const fill = pv.rows.filter((r) => r.action === "fill"), replace = pv.rows.filter((r) => r.action === "replace");
        const flagged = fill.filter((r) => r.caution).length;
        const crossRev = pv.rev !== null && pv.rev !== sys.control_rev;
        const extras = fill.some((r) => r.role || Object.keys(r.params).length) || replace.some((r) => r.role || Object.keys(r.params).length);
        const also = (r: CopyRow) => { const k = Object.keys(r.params).length; return <>{r.role && <div>Role: {r.role}</div>}{k > 0 && <div>{plural(k, "parameter value")}</div>}</>; };
        // The organization's statements are "the standard statement" of a control; a system's are "the statement in CMA".
        const isOrg = source!.kind === "org", isFile = source!.kind === "file", isRamp = source!.kind === "ramp";
        const col = isOrg ? "Standard statement" : isFile ? "Statement in the Word file" : isRamp ? "RAMP's statement" : `Statement in ${pv.name}`;
        const from = (r: CopyRow) => (isFile || isRamp) && r.from.trim().length > 260 ? <details><summary>{excerpt(r.from, 260)}</summary><div style={{ whiteSpace: "pre-wrap", marginTop: 6 }}>{r.from.trim()}</div></details> : <>{excerpt(r.from, 260)}{srcHref(r) && <div><Link href={srcHref(r)!}>{r.from.trim().length > 260 ? `Read all ${r.from.trim().length.toLocaleString("en-US")} characters` : "Open it"} in {isOrg ? "the catalog" : pv.name}</Link></div>}</>;
        return (
          <>
            <div className="card">
              <h2>What copying from {pv.name} would do{family ? ` in ${family.toUpperCase()}` : ""}</h2>
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                <li><b>{plural(n.fill, "control")}</b> {n.fill === 1 ? "has" : "have"} no statement here and can be filled.{flagged > 0 && <> {plural(flagged, "is", "are")} not ticked for you: the reason is under the control&apos;s name.</>}</li>
                <li><b>{plural(n.replace, "control")}</b> {n.replace === 1 ? "has" : "have"} a different statement here. It stays unless you tick the control for replacement.</li>
                <li>{plural(n.same, "control")} already read{n.same === 1 ? "s" : ""} the same, and {plural(n.none, "control")} {n.none === 1 ? "has" : "have"} {isOrg ? "no standard statement" : isRamp ? "no statement from RAMP" : `no statement in ${pv.name}`}.{n.out > 0 && <> {plural(n.out, "control")} tailored out of this system {n.out === 1 ? "is" : "are"} left alone.</>}</li>
              </ul>
              {crossRev && <p className="small" style={{ margin: "8px 0 0", color: "var(--warn)" }}>{pv.name} uses {revName(pv.rev)} and this system {revName(sys.control_rev)}. Controls are matched by identifier, but their wording differs between revisions, so read each copied statement against this system&apos;s control text. Parameter values are not copied between revisions.</p>}
            </div>

            {fill.length > 0 && (
              <div className="card tight">
                <h2>Controls with no statement here ({fill.length})</h2>
                <div className="tw"><table>
                  <thead><tr><th scope="col"><CheckAll form="copy" what="controls to fill" /></th><th scope="col">Control</th><th scope="col">{col}</th>{extras && <th scope="col">Can also bring</th>}</tr></thead>
                  <tbody>{fill.map((r) => (
                    <tr key={r.control_id}>
                      <td><input type="checkbox" form="copy" name="ids" value={pickValue(r)} defaultChecked={!r.caution} aria-label={`Copy the statement for ${r.label}`} /></td>
                      <td><Link href={`${controls}/${r.control_id}`}><b className="mono">{r.label}</b> {r.title}</Link>{r.caution && <div className="small" style={{ color: "var(--warn)" }}>{r.caution}. Tick it if the statement still fits.</div>}</td>
                      <td className="small">{from(r)}</td>
                      {extras && <td className="small">{also(r)}</td>}
                    </tr>
                  ))}</tbody>
                </table></div>
              </div>
            )}

            {replace.length > 0 && (
              <div className="card tight">
                <h2>Controls where this system has its own statement ({replace.length})</h2>
                <p className="small mut" style={{ margin: "0 12px 8px" }}>None is ticked. Ticking one replaces this system&apos;s statement with {isOrg ? "the standard one" : `the one from ${pv.name}`}; the statement it has now is not kept.</p>
                <div className="tw"><table>
                  <thead><tr><th scope="col"><CheckAll form="copy" name="replace" what="controls to replace" /></th><th scope="col">Control</th><th scope="col">{col}</th><th scope="col">Statement here now</th></tr></thead>
                  <tbody>{replace.map((r) => (
                    <tr key={r.control_id}>
                      <td><input type="checkbox" form="copy" name="replace" value={pickValue(r)} aria-label={`Replace the statement for ${r.label}`} /></td>
                      <td><Link href={`${controls}/${r.control_id}`}><b className="mono">{r.label}</b> {r.title}</Link>{r.caution && <div className="small" style={{ color: "var(--warn)" }}>{r.caution}.</div>}</td>
                      <td className="small">{from(r)}</td>
                      <td className="small">{excerpt(r.to, 260)}</td>
                    </tr>
                  ))}</tbody>
                </table></div>
              </div>
            )}

            {noControls ? (
              <div className="card"><p style={{ margin: 0 }}>This system has no controls selected yet, so there is nothing to copy into. <Link href={`/systems/${sys.id}/select`}>Select a control baseline</Link> first.</p></div>
            ) : fill.length + replace.length === 0 ? (
              <div className="card"><p style={{ margin: 0 }}>Nothing to copy from {pv.name}{family ? ` in ${family.toUpperCase()}` : ""}: {n.same ? "every statement on offer for these controls already reads the same here" : "there is no statement for these controls"}.</p></div>
            ) : (
              <form id="copy" action={copyStatementsAction} className="card">
                <Back to={here} /><Hidden name="system_id" value={sys.id} /><Hidden name="source" value={chosen} />
                {source!.kind === "system" && <label className="chk"><input type="checkbox" name="with_role" defaultChecked /> Also copy the responsible role, where this system names none</label>}
                {source!.kind === "system" && !crossRev && <label className="chk"><input type="checkbox" name="with_params" defaultChecked /> Also copy parameter values this system has not set</label>}
                <p className="small mut" style={{ margin: "8px 0" }}>A control whose statement changes here{isOrg ? ", or whose standard statement changes," : isFile || isRamp ? "" : ` or in ${pv.name}`} before you press the button is left alone, and named afterwards.</p>
                <button className="pri">Copy the ticked statements</button>
              </form>
            )}
          </>
        );
      })()}
    </>
  );
}
