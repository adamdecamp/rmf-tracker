import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { systemControls } from "@/lib/systems";
import { ztData, ztReadiness, PILLARS, ZT_LABEL, toOscalId, type ZtMode, type ZtStatus } from "@/lib/zt";
import { withRev } from "@/lib/rev";
import { ztPoams } from "@/app/actions";
import { Back, Bar, Chip, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Zero Trust" };

const TONE: Record<ZtStatus, string> = { C: "ok", P: "warn", N: "bad", A: "", X: "", Z: "", M: "" };
const pct = (v: number | null | undefined) => (v == null ? "—" : `${v}%`);

export default async function ZeroTrust({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, edit, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/zero-trust`;
  const mode = (["standard", "strict", "threshold"].includes(sp.mode) ? sp.mode : "standard") as ZtMode;
  const T = Math.min(100, Math.max(1, Number(sp.t) || 80));
  const rows = systemControls(sys.id);
  const d = ztData();
  const R = ztReadiness(rows, mode, T);
  const pillar = sp.pillar && PILLARS.includes(sp.pillar) ? sp.pillar : null;
  const acts = d.acts.filter((a) => !pillar || a.pillar === pillar);
  const byId = new Map(d.acts.map((a) => [a.id, a]));
  const selected = new Set(rows.filter((r) => r.included).map((r) => r.control_id));
  const ztIds = new Set(d.acts.flatMap((a) => a.controls));
  const missing = [...ztIds].filter((c) => !selected.has(withRev(sys.control_rev, toOscalId(c))));
  const q = (o: Record<string, string>) => `${back}?${new URLSearchParams({ mode, t: String(T), ...(pillar ? { pillar } : {}), ...o })}`;
  return (
    <>
      <Flash sp={sp} />
      {sys.control_rev === "rev4" && <div className="note">This system uses SP 800-53 Rev. 4. The DoD ZT Overlays map Rev. 5 controls, so this view matches controls by number and is approximate.</div>}
      <form className="card row" method="get">
        <label className="f">Roll-up rule<KeyedSelect name="mode" defaultValue={mode}><option value="standard">Standard: mixed results = Partial</option><option value="strict">Strict: any non-compliant = Non-compliant</option><option value="threshold">Threshold: score ≥ T% = Compliant</option></KeyedSelect></label>
        <label className="f">Threshold T (%)<input type="number" name="t" min={1} max={100} defaultValue={T} /></label>
        <label className="f">Pillar<KeyedSelect name="pillar" defaultValue={pillar ?? ""}><option value="">All pillars</option>{PILLARS.map((p) => <option key={p}>{p}</option>)}</KeyedSelect></label>
        <button className="auto" style={{ marginBottom: 10 }}>Apply</button>
      </form>
      <div className="grid g4">
        <Kpi l="Target-level readiness" v={pct(R.levels["Target"]?.ready)} h={`${R.levels["Target"]?.t.C ?? 0} of ${R.levels["Target"]?.ids.length ?? 0} activities compliant`} />
        <Kpi l="Advanced-level readiness" v={pct(R.levels["Advanced"]?.ready)} h={`${R.levels["Advanced"]?.t.C ?? 0} of ${R.levels["Advanced"]?.ids.length ?? 0} activities compliant`} />
        <Kpi l="ZT-mapped controls not selected" v={missing.length} h={missing.length ? <>Apply the ZT overlay on <Link href={`/systems/${sys.id}/select`}>Select</Link></> : "All mapped controls selected"} />
        <Kpi l="Advanced blocked by Target gaps" v={R.blocked.length} h="Predecessor activities not yet compliant" />
      </div>
      <div className="grid g2">
        <div className="card">
          <h2>By pillar</h2>
          <table className="small"><thead className="sr-only"><tr><th scope="col">Pillar</th><th scope="col">Compliant, partial and not compliant</th><th scope="col">Readiness</th></tr></thead><tbody>{PILLARS.map((p) => {
            const x = R.pillars[p];
            return x ? (
              <tr key={p}><td><Link href={q({ pillar: p })}>{p}</Link></td><td style={{ width: "45%" }}><Bar parts={[{ v: x.t.C, cls: "ok" }, { v: x.t.P, cls: "warn" }, { v: x.t.N, cls: "bad" }, { v: x.t.X + x.t.M }]} /></td><td className="num">{pct(x.ready)}</td></tr>
            ) : null;
          })}</tbody></table>
          <p className="small mut" style={{ marginTop: 8 }}>Readiness = (Compliant + ½ Partial) ÷ activities with mapped controls. Assessment results override implementation status.</p>
        </div>
        <div className="card">
          <h2>Weakest capabilities</h2>
          <table className="small"><thead className="sr-only"><tr><th scope="col">Capability</th><th scope="col">Readiness</th></tr></thead><tbody>{Object.entries(R.caps).filter(([, c]) => c.ready != null && (!pillar || byId.get(c.ids[0])?.pillar === pillar)).sort((a, b) => (a[1].ready ?? 0) - (b[1].ready ?? 0)).slice(0, 8).map(([k, c]) => (
            <tr key={k}><td><b className="mono">{k}</b> {byId.get(c.ids[0])?.capName}</td><td className="num">{pct(c.ready)}</td></tr>
          ))}</tbody></table>
          {(edit || can(["SCA"])) && (
            <div className="actions" style={{ marginTop: 10 }}>
              <form action={ztPoams}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="level" value="Target" /><button className="sm">POA&amp;M items for Target gaps</button></form>
              <form action={ztPoams}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="level" value="Advanced" /><button className="sm">POA&amp;M items for Target and Advanced gaps</button></form>
            </div>
          )}
        </div>
      </div>
      <div className="card">
        <h2>Activities{pillar && ` — ${pillar}`} <span className="small mut" style={{ fontWeight: 400 }}>{acts.length}</span></h2>
        <div className="tile-grid">{acts.map((a) => {
          const r = R.acts[a.id];
          return (
            <Link key={a.id} href={q({ act: a.id }) + "#detail"} className={`tile ${r.st}`} style={{ color: "inherit", textDecoration: "none" }} title={`${ZT_LABEL[r.st]} · ${r.cnt.C}C ${r.cnt.P}P ${r.cnt.N}N ${r.cnt.M} not selected`}>
              <b><span className="mono">{a.id}</span> {a.level === "Advanced" ? "· Adv" : ""}</b>{a.name}
            </Link>
          );
        })}</div>
      </div>
      {sp.act && byId.get(sp.act) && (() => {
        const a = byId.get(sp.act)!; const r = R.acts[a.id];
        const pred = d.preds[a.id];
        return (
          <div className="card" id="detail">
            <h2><span className="mono">{a.id}</span> {a.name} <Chip v={ZT_LABEL[r.st]} tone={TONE[r.st]} /> <Chip v={a.level} tone="info" /></h2>
            <p className="small">{a.pillar} · capability {a.capId} {a.capName} · ZIG {a.phase === "D" ? "Discovery" : `Phase ${a.phase}`} ({a.zigAct}) · {a.cite}</p>
            {pred && (pred.pred.length > 0 || pred.succ.length > 0) && <p className="small">Predecessors: {pred.pred.map((x) => <Link key={x} href={q({ act: x }) + "#detail"} className="mono" style={{ marginRight: 6 }}>{x}</Link>)} {pred.succ.length > 0 && <>· Successors: {pred.succ.map((x) => <Link key={x} href={q({ act: x }) + "#detail"} className="mono" style={{ marginRight: 6 }}>{x}</Link>)}</>}</p>}
            <table className="small"><thead><tr><th scope="col">Mapped control</th><th scope="col">Implementation</th><th scope="col">Assessment</th></tr></thead><tbody>{a.controls.map((c) => {
              const row = rows.find((x) => x.control_id === withRev(sys.control_rev, toOscalId(c)));
              return <tr key={c}><td>{row ? <Link href={`/systems/${sys.id}/controls/${row.control_id}`} className="mono">{c}</Link> : <span className="mono">{c}</span>} {row?.title}</td><td>{row ? <Chip v={row.included ? (row.inherited_status ?? row.impl_status) : "Tailored out"} /> : <Chip v="Not selected" tone="bad" />}</td><td>{row && <Chip v={row.inherited_assess ?? row.assess_status} />}</td></tr>;
            })}</tbody></table>
          </div>
        );
      })()}
      {R.blocked.length > 0 && (
        <div className="card tight">
          <h2>Advanced activities blocked by Target gaps</h2>
          <table className="small"><thead className="sr-only"><tr><th scope="col">Activity</th><th scope="col">Blocked by</th></tr></thead><tbody>{R.blocked.slice(0, 40).map((b) => (
            <tr key={b.id}><td><Link href={q({ act: b.id }) + "#detail"}><span className="mono">{b.id}</span> {byId.get(b.id)?.name}</Link></td><td>{b.gaps.map((g) => <Link key={g} href={q({ act: g }) + "#detail"} className={`chip ${TONE[R.acts[g].st]}`} style={{ marginRight: 4 }}>{g}</Link>)}</td></tr>
          ))}</tbody></table>
        </div>
      )}
      <p className="small mut">Data: ZT Control Compliance Mapper dataset v{d.version} (built {d.built}) — DoD ZT Overlays v1.1, NSA ZIG phases, CNSSI 1253. A mapping means a control <i>supports</i> an activity; it does not by itself prove the activity is achieved. <Link href="/zero-trust">Reference</Link> · <a href={`/api/systems/${sys.id}/export/zt.csv?mode=${mode}&t=${T}`}>Export CSV</a></p>
    </>
  );
}
