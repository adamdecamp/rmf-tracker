import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all, get } from "@/lib/db";
import { emassConfig, emassReady, emassSystems, poamPlan, testPlan, apMapCount, emassLog, userUidFor, controlPlan, slcmFor, importPreview, baselinePlan, SLCM_FREQUENCIES, SLCM_METHODS, type PoamAction } from "@/lib/emass-api";
import { linkEmassSystem, pushEmassPoams, fetchEmassAps, importEmassApCsv, pushEmassTests, saveEmassSlcmDefaults, pushEmassControls, importFromEmass, emassBaseline } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";
import { storedImport, filePreview } from "@/lib/emass-file";
import { uploadEmassExport, applyEmassExport } from "@/app/actions";

export const metadata = { title: "eMASS" };

const ACTION_TONE: Record<string, string> = { Create: "info", Update: "warn", Unchanged: "", Blocked: "bad", Send: "info", "No AP": "warn", Skipped: "" };

export default async function Emass({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { u, sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/emass`;
  const cfg = emassConfig();
  const ready = emassReady();
  const eid = get<{ emass_system_id: number | null }>("SELECT emass_system_id FROM systems WHERE id = ?", sys.id)?.emass_system_id ?? null;
  const manage = can(["ISSM", "ISSO", "SO"]);
  const uid = userUidFor(u);

  let picker: { systemId: number; name: string; acronym: string }[] | null = null, pickErr = "";
  if (ready && manage && sp.pick === "1") { try { picker = await emassSystems(); } catch (e) { pickErr = e instanceof Error ? e.message : String(e); } }
  let plan: PoamAction[] | null = null, planErr = "", remoteCount = 0;
  if (ready && eid && sp.check === "1") { try { const p = await poamPlan(sys.id); plan = p.plan; remoteCount = p.remote; } catch (e) { planErr = e instanceof Error ? e.message : String(e); } }
  const count = (a: string) => plan?.filter((x) => x.action === a).length ?? 0;
  const imode = sp.import === "overwrite" ? "overwrite" : "fill";
  let imp: Awaited<ReturnType<typeof importPreview>> | null = null, impErr = "";
  if (ready && eid && manage && sp.import) { try { imp = await importPreview(sys.id, imode); } catch (e) { impErr = e instanceof Error ? e.message : String(e); } }
  let bl: Awaited<ReturnType<typeof baselinePlan>> | null = null, blErr = "";
  if (ready && eid && sp.baseline) { try { bl = await baselinePlan(sys.id); } catch (e) { blErr = e instanceof Error ? e.message : String(e); } }
  const bcount = (a: string) => bl?.actions.filter((x) => x.action === a).length ?? 0;
  const icount = (a: string) => imp?.controls.filter((c) => c.action === a).length ?? 0;
  const pcount = (a: string) => imp?.poams.filter((p) => p.action === a).length ?? 0;

  const assessments = all<{ id: number; name: string; status: string }>("SELECT id, name, status FROM assessments WHERE system_id = ? ORDER BY id DESC", sys.id);
  const aid = Number(sp.assessment) || undefined;
  const tests = testPlan(sys.id, aid);
  const tcount = (a: string) => tests.filter((t) => t.action === a).length;
  const aps = apMapCount(sys.id);
  const log = emassLog(sys.id);
  const ctl = controlPlan(sys.id);
  const ccount = (a: string) => ctl.filter((c) => c.action === a).length;
  const slcm = slcmFor(sys.id);
  const showCtl = ctl.filter((c) => (sp.ctl === "all" ? true : c.action === "Send" || c.action === "Blocked"));
  const synced = get<{ n: number }>("SELECT COUNT(*) AS n FROM poam_items WHERE system_id = ? AND emass_poam_id IS NOT NULL", sys.id)!.n;

  const fileImp = sp.file && (manage || can(["SCA"])) ? storedImport(sys.id, Number(sp.file), u.id) : null;
  const fmode = sp.fmode === "overwrite" ? "overwrite" : "fill";
  const fprev = fileImp ? filePreview(fileImp, fmode) : null;
  const fileCard = (manage || can(["SCA"])) && (
    <div className="card">
      <h2>Import eMASS export files</h2>
      <p className="small">No API access? Export from eMASS and import the workbook here: the POA&amp;M export, the control (implementation plan) export, or a test result export (which fills the CCI-to-assessment procedure map). The kind is detected from the column headings. POA&amp;M and control imports are previewed first, using the same rules as the API import: control details fill empty fields unless you choose to replace them, and POA&amp;M items already here (matched by eMASS POA&amp;M ID or External UID) are not duplicated.</p>
      <form action={uploadEmassExport} className="row">
        <Back to={back} /><Hidden name="system_id" value={sys.id} />
        <input type="file" name="file" aria-label="eMASS export workbook (.xlsx)" accept=".xlsx" required className="auto" />
        <button className="auto">Upload and preview</button>
      </form>
      {sp.file && !fileImp && <p className="small" style={{ color: "var(--bad)" }}>That upload has expired or was already imported. Upload the file again.</p>}
      {fileImp && fprev && (
        <div style={{ marginTop: 10 }}>
          <p className="small"><b>{fileImp.filename}</b> · sheet &quot;{fileImp.data.sheet}&quot; · columns recognized: {fileImp.data.columns.join(", ")} · SHA-256 <span className="mono">{fileImp.sha256.slice(0, 16)}…</span></p>
          {fprev.kind === "poam" ? (() => {
            const todo = fprev.poams.filter((p) => p.action !== "Linked");
            return (
              <>
                <p className="small">{fprev.poams.filter((p) => p.action === "Import").length} to import, {fprev.poams.filter((p) => p.action === "Link").length} to link, {fprev.poams.filter((p) => p.action === "Linked").length} already here.</p>
                {todo.length > 0 && <div className="tw" style={{ maxHeight: 320 }}><table className="small"><thead><tr><th scope="col">eMASS</th><th scope="col">Action</th><th scope="col">Weakness</th><th scope="col">Status</th><th scope="col">Severity</th><th scope="col">Scheduled</th><th scope="col" className="num">Milestones</th></tr></thead>
                  <tbody>{todo.map((p, i) => <tr key={i}><td>{p.remote.displayPoamId ? `#${p.remote.displayPoamId}` : "—"}</td><td><Chip v={p.action} tone={p.action === "Import" ? "info" : "warn"} /></td><td style={{ maxWidth: 380 }}>{p.draft?.weakness ?? ""}</td><td>{p.draft?.status ?? ""}</td><td>{p.draft?.severity ?? ""}</td><td>{p.draft?.scheduled_completion ?? ""}</td><td className="num">{(p.remote as { milestones?: unknown[] }).milestones?.length ?? 0}</td></tr>)}</tbody></table></div>}
                {todo.length > 0 && <form action={applyEmassExport} style={{ marginTop: 8 }}><Back to={`${back}?file=${fileImp.id}`} /><Hidden name="system_id" value={sys.id} /><Hidden name="file_id" value={fileImp.id} /><button className="pri sm">Import {todo.length} POA&amp;M item(s)</button></form>}
              </>
            );
          })() : (() => {
            const upd = fprev.controls.filter((c) => c.action === "Update");
            return (
              <>
                <div className="actions"><span className="small">{upd.length} to update, {fprev.controls.filter((c) => c.action === "Same").length} the same, {fprev.controls.filter((c) => c.action === "Not selected here").length} not selected here, {fprev.controls.filter((c) => c.action === "Skipped").length} skipped.</span>
                  <Link className="btn sm" href={`${back}?file=${fileImp.id}&fmode=${fmode === "fill" ? "overwrite" : "fill"}`}>{fmode === "fill" ? "Preview replacing local values" : "Preview filling empty fields only"}</Link></div>
                {upd.length > 0 && <div className="tw" style={{ maxHeight: 320 }}><table className="small"><thead><tr><th scope="col">Control</th><th scope="col">Changes</th></tr></thead>
                  <tbody>{upd.slice(0, 300).map((c) => <tr key={c.control}><td>{c.acronym}</td><td>{Object.entries(c.changes).map(([k, [from, to]]) => <div key={k}><b>{k.replace("impl_", "").replace("_", " ")}</b>: {from ? <s className="mut">{String(from).slice(0, 60)}</s> : <span className="mut">empty</span>} → {String(to).slice(0, 120)}</div>)}</td></tr>)}</tbody></table></div>}
                {upd.length > 0 && <form action={applyEmassExport} style={{ marginTop: 8 }}><Back to={`${back}?file=${fileImp.id}&fmode=${fmode}`} /><Hidden name="system_id" value={sys.id} /><Hidden name="file_id" value={fileImp.id} /><Hidden name="mode" value={fmode} /><button className={fmode === "overwrite" ? "sm danger" : "pri sm"}>{fmode === "fill" ? `Fill ${upd.length} control(s)` : `Replace details on ${upd.length} control(s)`}</button></form>}
              </>
            );
          })()}
        </div>
      )}
    </div>
  );

  if (!ready) return (
    <>
      <Flash sp={sp} />
      <div className="card">
        <h2>eMASS</h2>
        <p className="small">Push POA&amp;M items, milestones and control test results straight into eMASS through its REST API, instead of uploading the import workbooks under Reports &amp; export.</p>
        <p className="small mut">The API is not set up. An administrator sets the eMASS API address under Settings &amp; data, and the server needs RMF_EMASS_API_KEY and the client certificate registered with eMASS ({cfg.url ? "API key missing" : "no API address"}). Export files can still be imported below.</p>
      </div>
      {fileCard}
    </>
  );

  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="eMASS system" v={eid ?? "—"} h={eid ? "Linked" : "Not linked yet"} />
        <Kpi l="POA&M items linked" v={synced} h="Matched to an eMASS item" />
        <Kpi l="Assessment procedures mapped" v={aps.n} h={aps.src ? `From ${aps.src}` : "Needed for test results"} />
        <Kpi l="Changes recorded as" v={<span className="mono" style={{ fontSize: 16 }}>{uid || "—"}</span>} h={uid ? "eMASS user-uid" : "Link your CAC/PIV or set a service user-uid"} />
      </div>

      <div className="card">
        <h2>Link to eMASS</h2>
        {eid ? <p className="small">Linked to eMASS system <b>{eid}</b>.</p> : <p className="small">Pick the eMASS system record this system corresponds to.</p>}
        {manage && (
          <>
            <form action={linkEmassSystem} className="row">
              <Back to={back} /><Hidden name="system_id" value={sys.id} />
              {picker ? (
                <KeyedSelect name="emass_system_id" aria-label="eMASS system" defaultValue={eid ?? ""}><option value="">Not linked</option>{picker.map((x) => <option key={x.systemId} value={x.systemId}>{x.systemId} · {x.name}{x.acronym ? ` (${x.acronym})` : ""}</option>)}</KeyedSelect>
              ) : <input name="emass_system_id" aria-label="eMASS system ID" defaultValue={eid ?? ""} inputMode="numeric" placeholder="eMASS system ID" style={{ width: 180 }} />}
              <button className="auto">{eid ? "Change link" : "Link"}</button>
              {!picker && <Link className="btn auto" href={`${back}?pick=1`}>List my eMASS systems</Link>}
            </form>
            {pickErr && <p className="small" style={{ color: "var(--bad)" }}>{pickErr}</p>}
          </>
        )}
      </div>

      {fileCard}

      {eid && manage && (
        <div className="card tight">
          <div className="actions" style={{ padding: "14px 16px 0" }}>
            <h2 style={{ margin: 0, flex: 1 }}>Import from eMASS</h2>
            <Link className="btn sm" href={`${back}?import=${imode}`}>{imp ? "Check again" : "Preview import"}</Link>
          </div>
          <p className="small mut" style={{ padding: "4px 16px 0" }}>Bring an existing eMASS record into RAMP: profile fields that are empty here, control implementation details, and POA&amp;M items with their milestones. Nothing changes until you choose Import for each part, and nothing is changed in eMASS.</p>
          {impErr && <p className="small" style={{ color: "var(--bad)", padding: "0 16px" }}>{impErr}</p>}
          {imp && (
            <div style={{ padding: "8px 16px 14px" }}>
              <h3>System profile</h3>
              {imp.profile.length ? (
                <form action={importFromEmass}>
                  <Back to={`${back}?import=${imode}`} /><Hidden name="system_id" value={sys.id} /><Hidden name="what" value="profile" />
                  <table className="small"><thead><tr><th scope="col"><span className="sr-only">Actions</span></th><th scope="col">Field</th><th scope="col">Here</th><th scope="col">eMASS</th></tr></thead><tbody>{imp.profile.map((c) => (
                    <tr key={c.field}><td><input type="checkbox" name="field" value={c.field} defaultChecked aria-label={`Import ${c.label}`} /></td><td>{c.label}{c.note && <div className="mut">{c.note}</div>}</td><td>{c.local || <span className="mut">empty</span>}</td><td style={{ maxWidth: 380 }}>{c.remote.slice(0, 300)}</td></tr>
                  ))}</tbody></table>
                  <button className="sm">Import selected profile fields</button>
                </form>
              ) : <p className="small mut">Nothing to fill: the profile here is complete or matches eMASS.</p>}

              <h3>Control implementation details</h3>
              <div className="actions">
                <span className="small">{icount("Update")} to update, {icount("Same")} already the same, {icount("Not selected here")} in eMASS but not selected here, {icount("Skipped")} skipped.</span>
                <Link className="btn sm" href={`${back}?import=${imode === "fill" ? "overwrite" : "fill"}`}>{imode === "fill" ? "Preview replacing local values" : "Preview filling empty fields only"}</Link>
              </div>
              <p className="small mut">{imode === "fill" ? "Filling empty fields only: status (when still Planned), implementation statement, responsible role, designation and planned date are taken from eMASS only where nothing was entered here." : "Replacing: eMASS values overwrite what was entered here for every listed control."}</p>
              {icount("Update") > 0 && (
                <>
                  <div className="tw" style={{ maxHeight: 300 }}><table className="small">
                    <thead><tr><th scope="col">Control</th><th scope="col">Changes</th></tr></thead>
                    <tbody>{imp.controls.filter((c) => c.action === "Update").slice(0, 300).map((c) => (
                      <tr key={c.control}><td><Link href={`/systems/${sys.id}/controls/${c.control}`}>{c.acronym}</Link></td><td>{Object.entries(c.changes).map(([k, [from, to]]) => <div key={k}><b>{k.replace("impl_", "").replace("_", " ")}</b>: {from ? <s className="mut">{String(from).slice(0, 60)}</s> : <span className="mut">empty</span>} → {String(to).slice(0, 120)}</div>)}</td></tr>
                    ))}</tbody>
                  </table></div>
                  <form action={importFromEmass} style={{ marginTop: 8 }}>
                    <Back to={`${back}?import=${imode}`} /><Hidden name="system_id" value={sys.id} /><Hidden name="what" value="controls" /><Hidden name="mode" value={imode} />
                    <button className={imode === "overwrite" ? "sm danger" : "sm"}>{imode === "fill" ? `Fill ${icount("Update")} control(s) from eMASS` : `Replace details on ${icount("Update")} control(s) with eMASS values`}</button>
                  </form>
                </>
              )}

              <h3>POA&amp;M items</h3>
              <p className="small">{pcount("Import")} to import, {pcount("Link")} to link to items already here (matched by External UID), {pcount("Linked")} already linked.</p>
              {pcount("Import") + pcount("Link") > 0 && (
                <>
                  <div className="tw" style={{ maxHeight: 300 }}><table className="small">
                    <thead><tr><th scope="col">eMASS</th><th scope="col">Action</th><th scope="col">Weakness</th><th scope="col">Status</th><th scope="col">Severity</th><th scope="col">Scheduled</th></tr></thead>
                    <tbody>{imp.poams.filter((p) => p.action !== "Linked").map((p) => (
                      <tr key={p.remote.poamId}><td>#{p.remote.displayPoamId ?? p.remote.poamId}</td><td><Chip v={p.action} tone={p.action === "Import" ? "info" : "warn"} />{p.localId && <div className="mut">local #{p.localId}</div>}</td><td style={{ maxWidth: 380 }}>{p.draft?.weakness ?? ""}</td><td>{p.draft?.status ?? p.remote.status}</td><td>{p.draft?.severity ?? ""}</td><td>{p.draft?.scheduled_completion ?? ""}</td></tr>
                    ))}</tbody>
                  </table></div>
                  <form action={importFromEmass} style={{ marginTop: 8 }}>
                    <Back to={`${back}?import=${imode}`} /><Hidden name="system_id" value={sys.id} /><Hidden name="what" value="poams" />
                    <button className="sm">Import {pcount("Import")} and link {pcount("Link")} POA&amp;M item(s)</button>
                  </form>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {eid && (
        <div className="card tight">
          <div className="actions" style={{ padding: "14px 16px 0" }}>
            <h2 style={{ margin: 0, flex: 1 }}>POA&amp;M items</h2>
            <Link className="btn sm" href={`${back}?check=1`}>{plan ? "Check again" : "Compare with eMASS"}</Link>
            {plan && manage && count("Create") + count("Update") > 0 && (
              <form action={pushEmassPoams}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button className="pri sm">Push {count("Create")} new and {count("Update")} changed to eMASS</button></form>
            )}
          </div>
          <p className="small mut" style={{ padding: "4px 16px 0" }}>
            Items are matched by their eMASS POA&amp;M ID, or by External UID (so items uploaded earlier with the import workbook are updated, not duplicated). New items go in with their milestones. On existing items the fields are updated and new or changed milestones are added; the scheduled completion date is left alone because eMASS locks it (use an extension request there). Nothing is deleted in eMASS.
          </p>
          {planErr && <p className="small" style={{ color: "var(--bad)", padding: "0 16px" }}>{planErr}</p>}
          {plan ? (
            <>
              <p className="small" style={{ padding: "4px 16px 0" }}>{remoteCount} item(s) in eMASS. Plan: {count("Create")} to create, {count("Update")} to update, {count("Unchanged")} unchanged, {count("Blocked")} blocked.</p>
              <div className="tw" style={{ maxHeight: 460 }}><table>
                <thead><tr><th scope="col">Item</th><th scope="col">Action</th><th scope="col">eMASS</th><th scope="col">Milestones</th><th scope="col">Problems</th></tr></thead>
                <tbody>{plan.map((a) => (
                  <tr key={a.item.id}>
                    <td className="small"><Link href={`/systems/${sys.id}/poam/${a.item.id}`}>#{a.item.id}</Link> {a.item.weakness.slice(0, 90)}<div className="mut mono">{a.uid}</div></td>
                    <td><Chip v={a.action} tone={ACTION_TONE[a.action]} /></td>
                    <td className="small">{a.remote ? <>#{a.remote.displayPoamId ?? a.remote.poamId}<div className="mut">{a.remote.status}{a.remote.reviewStatus ? ` · ${a.remote.reviewStatus}` : ""}</div></> : <span className="mut">new</span>}</td>
                    <td className="small">{a.action === "Create" ? `${a.item.milestones.filter((m) => m.due_date).length} with item` : a.milestones.create.length + a.milestones.update.length ? `${a.milestones.create.length} new, ${a.milestones.update.length} changed` : "—"}</td>
                    <td className="small" style={{ maxWidth: 380 }}>{a.problems.map((p, i) => <div key={i} style={{ color: p.level === "Error" ? "var(--bad)" : undefined }}>{p.level === "Error" ? "✕" : "!"} {p.message}</div>)}</td>
                  </tr>
                ))}</tbody>
              </table></div>
              {!plan.length && <div className="empty">No POA&amp;M items.</div>}
            </>
          ) : !planErr && <div className="empty">Compare with eMASS to see what would be created or updated before anything is sent.</div>}
        </div>
      )}

      {eid && (
        <div className="card tight">
          <div className="actions" style={{ padding: "14px 16px 0" }}>
            <h2 style={{ margin: 0, flex: 1 }}>Implementation plan</h2>
            <Link className="btn sm" href={sp.ctl === "all" ? back : `${back}?ctl=all`}>{sp.ctl === "all" ? "Show to send and blocked" : "Show all controls"}</Link>
            {manage && ccount("Send") > 0 && <form action={pushEmassControls}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button className="pri sm">Send {ccount("Send")} control(s) to eMASS</button></form>}
          </div>
          <p className="small mut" style={{ padding: "4px 16px 0" }}>
            Sends each selected control&apos;s implementation status, narrative, responsible entities, designation and estimated completion date. Statuses map as Implemented and Alternative Implementation → Implemented; Planned, Partially and Not Implemented → Planned; Not Applicable → Not Applicable (with its justification). eMASS requires continuous monitoring (SLCM) details for Planned and Implemented controls; the defaults below go with every control. Controls inherited from a common control provider are skipped: eMASS takes them from the provider&apos;s record. The control must already be in the system&apos;s eMASS baseline.
          </p>
          <p className="small" style={{ padding: "4px 16px 0" }}>{ccount("Send")} to send, {ccount("Unchanged")} unchanged, {ccount("Blocked")} blocked, {ccount("Skipped")} skipped.</p>
          {manage && (
            <form action={saveEmassSlcmDefaults} style={{ padding: "4px 16px 0" }}>
              <Back to={back} /><Hidden name="system_id" value={sys.id} />
              <details open={!slcm}>
                <summary className="small"><b>Continuous monitoring (SLCM) defaults</b>{slcm ? "" : " (not set; required for Planned and Implemented controls)"}</summary>
                <div className="grid g3" style={{ gap: 10, marginTop: 8 }}>
                  <label className="f">Default responsible entities<input name="responsible" defaultValue={slcm?.responsible} maxLength={2000} placeholder="Used when a control has no responsible role" /></label>
                  <label className="f">Criticality<input name="criticality" defaultValue={slcm?.criticality} maxLength={2000} placeholder="e.g. Moderate: supports mission availability" /></label>
                  <label className="f">Frequency<KeyedSelect name="frequency" defaultValue={slcm?.frequency ?? ""}><option value="">Not set</option>{SLCM_FREQUENCIES.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
                  <label className="f">Method<KeyedSelect name="method" defaultValue={slcm?.method ?? ""}><option value="">Not set</option>{SLCM_METHODS.map((x) => <option key={x}>{x}</option>)}</KeyedSelect></label>
                  <label className="f">Reporting<input name="reporting" defaultValue={slcm?.reporting} maxLength={2000} placeholder="Who receives results, and how" /></label>
                  <label className="f">Tracking<input name="tracking" defaultValue={slcm?.tracking} maxLength={2000} placeholder="Where results are tracked" /></label>
                </div>
                <label className="f">Comments<textarea name="comments" rows={2} defaultValue={slcm?.comments} maxLength={4000} placeholder="Refer to the system's ConMon strategy" /></label>
                <button className="sm">Save defaults</button>
              </details>
            </form>
          )}
          <div className="tw" style={{ maxHeight: 380 }}><table>
            <thead><tr><th scope="col">Control</th><th scope="col">Status</th><th scope="col">Action</th><th scope="col">Why</th></tr></thead>
            <tbody>{showCtl.slice(0, 500).map((c) => (
              <tr key={c.control}><td className="small"><Link href={`/systems/${sys.id}/controls/${c.control}`}>{c.acronym}</Link></td><td className="small">{c.body?.implementationStatus ?? ""}</td><td><Chip v={c.action} tone={ACTION_TONE[c.action]} /></td><td className="small mut" style={{ maxWidth: 520 }}>{c.reason ?? ""}</td></tr>
            ))}</tbody>
          </table></div>
          {!showCtl.length && <div className="empty">{ctl.length ? "Nothing to send or fix." : "No controls selected yet."}</div>}
        </div>
      )}

      {eid && (
        <div className="card tight">
          <div className="actions" style={{ padding: "14px 16px 0" }}>
            <h2 style={{ margin: 0, flex: 1 }}>Hardware and software baseline</h2>
            <Link className="btn sm" href={`${back}?baseline=1`}>{bl ? "Check again" : "Compare with eMASS"}</Link>
            {bl && manage && bcount("Create") + bcount("Update") > 0 && <form action={emassBaseline}><Back to={`${back}?baseline=1`} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="push" /><button className="pri sm">Push {bcount("Create")} new and {bcount("Update")} changed asset(s)</button></form>}
            {bl && manage && bl.remoteOnly.length > 0 && <form action={emassBaseline}><Back to={`${back}?baseline=1`} /><Hidden name="system_id" value={sys.id} /><Hidden name="op" value="import" /><button className="sm">Add {bl.remoteOnly.length} eMASS-only asset(s) to the inventory</button></form>}
          </div>
          <p className="small mut" style={{ padding: "4px 16px 0" }}>Hardware and software from the <Link href={`/systems/${sys.id}/inventory`}>Inventory</Link> tab, matched to eMASS baseline assets by their eMASS ID, else by asset name (hardware) or vendor, name and version (software). New assets are created and changed ones updated; nothing is deleted in eMASS. Services, interconnections and data stores are not part of the eMASS baseline and are not sent.</p>
          {blErr && <p className="small" style={{ color: "var(--bad)", padding: "0 16px" }}>{blErr}</p>}
          {bl ? (
            <>
              <p className="small" style={{ padding: "4px 16px 0" }}>{bl.remoteCount} asset(s) in eMASS. {bcount("Create")} to create, {bcount("Update")} to update, {bcount("Unchanged")} unchanged, {bcount("Blocked")} blocked; {bl.remoteOnly.length} in eMASS only.</p>
              <div className="tw" style={{ maxHeight: 360 }}><table className="small">
                <thead><tr><th scope="col">Asset</th><th scope="col">Kind</th><th scope="col">Action</th><th scope="col">Note</th></tr></thead>
                <tbody>
                  {bl.actions.filter((a) => a.action !== "Unchanged").map((a) => <tr key={a.item.id}><td>{a.kind === "Software" ? `${a.item.vendor} ${a.item.name} ${a.item.version}` : a.item.name}</td><td>{a.kind}</td><td><Chip v={a.action} tone={ACTION_TONE[a.action]} /></td><td className="mut">{a.problem ?? (a.remoteId ? `eMASS ${a.remoteId.slice(0, 8)}…` : "")}</td></tr>)}
                  {bl.remoteOnly.map((r, i) => <tr key={`r${i}`}><td>{r.kind === "Software" ? `${r.remote.softwareVendor ?? ""} ${r.remote.softwareName ?? ""} ${r.remote.version ?? ""}` : String(r.remote.assetName ?? "")}</td><td>{r.kind}</td><td><Chip v="eMASS only" tone="warn" /></td><td className="mut">Not in the inventory here</td></tr>)}
                </tbody>
              </table></div>
            </>
          ) : !blErr && <div className="empty">Compare with eMASS to see what would be sent.</div>}
        </div>
      )}

      {eid && (
        <div className="card tight">
          <div className="actions" style={{ padding: "14px 16px 0" }}>
            <h2 style={{ margin: 0, flex: 1 }}>Control test results</h2>
            <form method="get" className="row" style={{ margin: 0 }}>
              <KeyedSelect name="assessment" aria-label="Assessment to show" defaultValue={aid ?? ""} className="auto"><option value="">Latest result for each control</option>{assessments.map((x) => <option key={x.id} value={x.id}>#{x.id} {x.name} ({x.status})</option>)}</KeyedSelect>
              <button className="sm auto">Show</button>
            </form>
            {can(["SCA", "ISSM"]) && tcount("Send") > 0 && (
              <form action={pushEmassTests}><Back to={`${back}${aid ? `?assessment=${aid}` : ""}`} /><Hidden name="system_id" value={sys.id} />{aid && <Hidden name="assessment_id" value={aid} />}<button className="pri sm">Send {tcount("Send")} result(s) to eMASS</button></form>
            )}
          </div>
          <p className="small mut" style={{ padding: "4px 16px 0" }}>eMASS records a test result against an assessment procedure (AP). Each control&apos;s result is sent for every CCI the DISA CCI list maps to it, using this system&apos;s CCI-to-AP map. Results already sent unchanged are skipped. {tcount("No AP") > 0 && <b>{tcount("No AP")} row(s) have no AP mapped yet.</b>}</p>
          {manage || can(["SCA"]) ? (
            <div className="actions" style={{ padding: "8px 16px 0" }}>
              <form action={fetchEmassAps}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button className="sm">Learn APs from eMASS test results</button></form>
              <form action={importEmassApCsv} className="row" style={{ margin: 0 }}><Back to={back} /><Hidden name="system_id" value={sys.id} /><input type="file" name="file" aria-label="eMASS assessment procedures file" accept=".csv,.tsv,.txt,.xlsx" required className="auto" /><button className="sm auto">Import AP map (CSV or Excel with CCI and AP Acronym)</button></form>
            </div>
          ) : null}
          <div className="tw" style={{ maxHeight: 360 }}><table>
            <thead><tr><th scope="col">Control</th><th scope="col">CCI</th><th scope="col">AP</th><th scope="col">Result</th><th scope="col">Action</th></tr></thead>
            <tbody>{tests.slice(0, 400).map((t, i) => (
              <tr key={i}><td className="small">{t.control}</td><td className="small mono">{t.cci || "—"}</td><td className="small mono">{t.ap ?? "—"}</td><td className="small">{t.body?.complianceStatus ?? ""}</td><td><Chip v={t.action} tone={ACTION_TONE[t.action]} />{t.problem && <div className="small mut">{t.problem}</div>}</td></tr>
            ))}</tbody>
          </table></div>
          {!tests.length && <div className="empty">No assessment results yet.</div>}
        </div>
      )}

      {log.length > 0 && (
        <div className="card">
          <h2>Push history</h2>
          <table className="small"><thead><tr><th scope="col">When (UTC)</th><th scope="col">What</th><th scope="col">By</th><th scope="col" className="num">Sent</th><th scope="col" className="num">Accepted</th><th scope="col" className="num">Failed</th><th scope="col">Detail</th></tr></thead>
            <tbody>{log.map((l) => {
              const d = JSON.parse(l.details) as { failures?: { item?: string; ap?: string; error: string }[]; uid?: string };
              return <tr key={l.id}><td className="nowrap">{l.at}</td><td>{l.kind}</td><td>{l.display_name ?? "—"}{d.uid && <div className="mut mono">{d.uid}</div>}</td><td className="num">{l.sent}</td><td className="num">{l.ok}</td><td className="num" style={{ color: l.failed ? "var(--bad)" : undefined }}>{l.failed}</td><td className="mut" style={{ maxWidth: 420 }}>{(d.failures ?? []).slice(0, 3).map((f, i) => <div key={i}>{f.item ?? f.ap}: {f.error}</div>)}</td></tr>;
            })}</tbody></table>
        </div>
      )}
    </>
  );
}
