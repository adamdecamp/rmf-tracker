import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { scopePicture, scopeLevel } from "@/lib/cmmc-scope";
import { CATEGORIES, SPECIALIZED, ESP_DATA, FEDRAMP, rule, isCategory, type Level } from "@/lib/cmmc-scope-core";
import { scopingGuide } from "@/lib/cmmc-scoping-guide";
import { sectionFor, blocks } from "@/lib/cmmc-scoping-guide-core";
import { fwScopeAction } from "@/app/actions";
import { EDITOR_ROLES } from "@/lib/rmf";
import { Back, Chip, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "CMMC scope" };

export default async function CmmcScope({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const level = (["1", "2", "3"].includes(sp.level ?? "") ? Number(sp.level) : scopeLevel(sys.id)) as Level;
  const p = scopePicture(sys.id, level);
  const edit = can(EDITOR_ROLES);
  const show = sp.show ?? "";
  const gapIds = new Set(p.gaps.map((g) => g.id));
  const rows = p.assets.filter((a) => !show || (show === "gaps" ? gapIds.has(a.id) : show === "none" ? !isCategory(a.category) : a.category === show));
  const base = `/systems/${sys.id}/frameworks/scope`;
  const q = (o: Record<string, string>) => `${base}?${new URLSearchParams({ level: String(level), ...(show ? { show } : {}), ...o })}`;
  const back = q({});
  // Remount the forms when stored values change, so no select keeps a stale choice after a save elsewhere.
  const guide = scopingGuide(level);
  const guideHref = (sec: string | null) => (guide && sec ? `${q({ guide: sec })}#guide-${sec}` : null);
  const dataKey = p.assets.reduce((m, a) => ((a.updated_at ?? "") > m ? a.updated_at ?? "" : m), "");
  return (
    <>
      <Flash sp={sp} />
      <div className="card">
        <div className="small"><Link href={`/systems/${sys.id}/frameworks`}>Frameworks</Link> ›</div>
        <h2 style={{ margin: "2px 0" }}>CMMC Assessment Scope</h2>
        <p className="small mut" style={{ margin: "4px 0" }}>
          The CMMC Assessment Scope must be specified before an assessment (32 CFR 170.19(a)). Give each inventory component its asset category; the tables in 170.19 then say what you must document and
          how the assessor treats it. Components come from the system&apos;s <Link href={`/systems/${sys.id}/inventory`}>inventory</Link>; record external services there as components of kind Service.
        </p>
        <nav className="actions" aria-label="CMMC level">
          {([1, 2, 3] as Level[]).map((l) => <Link key={l} className={`btn sm ${l === level ? "pri" : ""}`} aria-current={l === level ? "page" : undefined} href={`${base}?level=${l}`}>Level {l}</Link>)}
          <span className="small mut">Showing the Level {level} rules{level === scopeLevel(sys.id) ? " (the highest CMMC level this system must meet, or Level 2 when none is recorded)" : ""}.</span>
        </nav>
      </div>
      <div className="grid g4">
        <Kpi l="In scope" v={p.summary.inScope} h={`of ${p.summary.total} components`} />
        <Kpi l="Not categorized" v={p.summary.uncategorized} />
        <Kpi l="Scoping gaps" v={p.gaps.length} h="Missing what the category requires" />
        <Kpi l="Service provider issues" v={p.espProblems} h={`${p.services.length} service(s) in the inventory`} />
      </div>
      <div className="card tight">
        <h2>Level {level} asset categories</h2>
        <table>
          <thead><tr><th scope="col">Category</th><th scope="col" className="num">Assets</th><th scope="col">In scope</th><th scope="col">You must</th><th scope="col">The assessment</th></tr></thead>
          <tbody>{CATEGORIES.filter((c) => level === 1 ? c !== "Security Protection Asset" && c !== "Contractor Risk Managed Asset" || p.summary.by.find((x) => x.category === c)!.count : c !== "FCI Asset" || p.summary.by.find((x) => x.category === c)!.count).map((c) => {
            const r = rule(level, c);
            return (
              <tr key={c}>
                <td className="nowrap"><Link href={q({ show: c })}><b>{c}</b></Link>{guideHref(sectionFor(level, c)) && <div className="small"><Link href={guideHref(sectionFor(level, c))!}>DoD scoping guide</Link></div>}</td>
                <td className="num">{p.summary.by.find((x) => x.category === c)!.count}</td>
                <td>{r.inScope === null ? <Chip v="Depends" tone="warn" /> : <Chip v={r.inScope ? "Yes" : "No"} tone={r.inScope ? "info" : ""} />}</td>
                <td className="small">{r.organization.length ? <ul style={{ margin: 0, paddingLeft: 16 }}>{r.organization.map((o) => <li key={o}>{o}</li>)}</ul> : "Nothing"}</td>
                <td className="small">{r.assessment}</td>
              </tr>
            );
          })}</tbody>
        </table>
        <p className="small mut" style={{ padding: "0 12px" }}>From 32 CFR 170.19(b) and Tables 3 and 5. Assets that fall into any in-scope category cannot be Out-of-Scope Assets; an endpoint hosting a VDI client that allows nothing beyond keyboard, video and mouse is out of scope.
          {level === 3 && " The Level 3 scope must equal, or be a subset of, the Level 2 scope, and any Level 2 POA&M items must be closed first (170.19(e))."}</p>
      </div>
      {p.gaps.length > 0 && (
        <div className="card">
          <h2>Scoping gaps ({p.gaps.length})</h2>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{p.gaps.slice(0, 40).map((g, i) => <li key={i}><a href={`#a${g.id}`}>{g.name}</a>: {g.gap}</li>)}</ul>
          {p.gaps.length > 40 && <p className="small mut">… and {p.gaps.length - 40} more. <Link href={q({ show: "gaps" })}>Show only assets with gaps</Link>.</p>}
        </div>
      )}
      <div className="card tight">
        <h2>Assets</h2>
        <nav className="actions" aria-label="Filter assets" style={{ padding: "0 12px 8px" }}>
          {[["", "All"], ["gaps", "With gaps"], ["none", "Not categorized"]].map(([k, l]) => <Link key={k} className={`btn sm ${show === k ? "pri" : ""}`} href={`${base}?${new URLSearchParams({ level: String(level), ...(k ? { show: k } : {}) })}`}>{l}</Link>)}
        </nav>
        {rows.length ? (
          <form action={fwScopeAction} key={`assets|${show}|${dataKey}`}>
            <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="section" value="assets" />
            <table>
              <thead><tr><th scope="col">Component</th><th scope="col">Category</th><th scope="col">Kind of Specialized Asset</th><th scope="col">In network diagram</th><th scope="col">Treatment in the SSP, or why it is out of scope</th></tr></thead>
              <tbody>{rows.map((a) => (
                <tr key={a.id} id={`a${a.id}`}>
                  <td className="small"><b>{a.name}</b><div className="mut">{a.kind}{a.ip_or_fqdn ? ` · ${a.ip_or_fqdn}` : ""}</div>{gapIds.has(a.id) && <Chip v="Gap" tone="warn" />}</td>
                  {edit ? (
                    <>
                      <td><Hidden name="c" value={a.id} /><KeyedSelect name={`cat:${a.id}`} defaultValue={a.category} aria-label={`Category for ${a.name}`}><option value="">Not categorized</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</KeyedSelect></td>
                      <td><KeyedSelect name={`sp:${a.id}`} defaultValue={a.specialized} aria-label={`Kind of Specialized Asset for ${a.name}`}><option value="">—</option>{SPECIALIZED.map((c) => <option key={c}>{c}</option>)}</KeyedSelect></td>
                      <td><label className="chk small"><input type="checkbox" name={`dg:${a.id}`} defaultChecked={!!a.diagram} aria-label={`${a.name} is shown in the network diagram`} /> Shown</label></td>
                      <td><input name={`note:${a.id}`} defaultValue={a.note} maxLength={1000} aria-label={`Treatment or justification for ${a.name}`} /></td>
                    </>
                  ) : (
                    <><td>{a.category || <span className="mut">Not categorized</span>}</td><td className="small">{a.specialized}</td><td>{a.diagram ? "Shown" : "—"}</td><td className="small">{a.note}</td></>
                  )}
                </tr>
              ))}</tbody>
            </table>
            {edit && <div className="actions" style={{ padding: "8px 12px 0" }}><button className="pri">Save categories</button><span className="small mut">Only the rows shown are saved.</span></div>}
          </form>
        ) : <div className="empty">{p.assets.length ? "No asset matches." : <>The inventory is empty. <Link href={`/systems/${sys.id}/inventory`}>Add components</Link> first.</>}</div>}
      </div>
      <div className="card tight">
        <h2>External service providers</h2>
        <p className="small mut" style={{ padding: "0 12px", marginTop: 0 }}>
          A provider that processes, stores, or transmits CUI or security protection data is an External Service Provider; Tables 4 and 6 of 170.19 say how it counts. Its use, relationship and services
          belong in your SSP and in its service description and customer responsibility matrix.
          {guideHref(sectionFor(level, "ESP")) && <> See also the <Link href={guideHref(sectionFor(level, "ESP"))!}>DoD scoping guide</Link>.</>}
        </p>
        {p.services.length ? (
          <form action={fwScopeAction} key={`esp|${dataKey}`}>
            <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="section" value="esp" />
            <table>
              <thead><tr><th scope="col">Service</th><th scope="col">Cloud service provider</th><th scope="col">Handles</th><th scope="col">FedRAMP (CSPs handling CUI)</th><th scope="col">Service description and CRM</th><th scope="col">How it counts</th></tr></thead>
              <tbody>{p.services.map(({ a, t }) => (
                <tr key={a.id}>
                  <td className="small"><b>{a.name}</b>{a.vendor && <div className="mut">{a.vendor}</div>}</td>
                  {edit ? (
                    <>
                      <td><Hidden name="e" value={a.id} /><label className="chk small"><input type="checkbox" name={`csp:${a.id}`} defaultChecked={!!a.esp_csp} aria-label={`${a.name} is a cloud service provider`} /> CSP</label></td>
                      <td><KeyedSelect name={`data:${a.id}`} defaultValue={a.esp_data} aria-label={`What ${a.name} handles`}><option value="">—</option>{ESP_DATA.map((c) => <option key={c}>{c}</option>)}</KeyedSelect></td>
                      <td><KeyedSelect name={`fr:${a.id}`} defaultValue={a.esp_fedramp} aria-label={`FedRAMP status of ${a.name}`}><option value="">—</option>{FEDRAMP.map((c) => <option key={c}>{c}</option>)}</KeyedSelect></td>
                      <td><label className="chk small"><input type="checkbox" name={`crm:${a.id}`} defaultChecked={!!a.esp_crm} aria-label={`Service description and CRM on file for ${a.name}`} /> On file</label></td>
                    </>
                  ) : (
                    <><td>{a.esp_csp ? "Yes" : "No"}</td><td className="small">{a.esp_data || "—"}</td><td className="small">{a.esp_fedramp || "—"}</td><td>{a.esp_crm ? "On file" : "—"}</td></>
                  )}
                  <td className="small">{t.treatment}{t.problems.map((x) => <div key={x} style={{ color: "var(--bad)" }}>{x}</div>)}</td>
                </tr>
              ))}</tbody>
            </table>
            {edit && <div className="actions" style={{ padding: "8px 12px 0" }}><button className="pri">Save service providers</button></div>}
          </form>
        ) : <div className="empty">No services in the inventory.</div>}
      </div>
      <div className="card" id="guide">
        <h2>DoD CMMC Scoping Guide{guide ? ` – Level ${level}` : ""}</h2>
        {guide ? (
          <>
            <p className="small mut" style={{ marginTop: 0 }}>
              {guide.title}, Version {guide.version} ({guide.published}, {guide.document}), published by the {guide.publisher} to explain 32 CFR 170.19. It does not have the force of law. Bundled with RAMP; Table 1 is
              left out because the categories table above already gives it.
            </p>
            {guide.sections.map((g) => (
              <details key={g.id} id={`guide-${g.id}`} open={sp.guide === g.id} style={{ marginLeft: (g.depth - 1) * 14 }}>
                <summary><b>{g.heading}</b></summary>
                <div className="small" style={{ padding: "4px 0 8px" }}>
                  {blocks(g.text).map((b, i) => b.kind === "p"
                    ? <p key={i} style={{ margin: "4px 0" }}>{b.text}</p>
                    : <ul key={i} style={{ margin: "4px 0", paddingLeft: 18 }}>{b.items.map((it, k) => <li key={k}>{it.text}{it.sub.length > 0 && <ul style={{ paddingLeft: 16 }}>{it.sub.map((x, j) => <li key={j}>{x}</li>)}</ul>}</li>)}</ul>)}
                </div>
              </details>
            ))}
          </>
        ) : <p className="small mut" style={{ margin: 0 }}>No DoD scoping guide for Level {level} is bundled. DoD publishes the CMMC Scoping Guide – Level 3 on its CMMC documentation page.</p>}
      </div>
    </>
  );
}
