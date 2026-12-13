import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { q } from "@/lib/db";
import { attackData, systemCoverage, techniquesInIntel } from "@/lib/attack";
import { COVERAGE, COVERAGE_ORDER, tally, tallyByTactic, type Coverage } from "@/lib/attack-core";
import { Chip, Kpi, KeyedSelect } from "@/components/ui";
import { modelsFor } from "@/lib/threat-models";
import { methodById } from "@/lib/threat-model-core";

export const metadata = { title: "Threats" };

const SHOWN = 200;

export default async function SystemThreats({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const sp = await searchParams;
  const data = attackData();
  const rows = await systemCoverage(sys.id);
  const intel = await techniquesInIntel();
  const counts = tally(rows);
  const models = await modelsFor(sys.id);
  const byTactic = tallyByTactic(data, rows);
  const status = (COVERAGE_ORDER as string[]).includes(sp.status) ? (sp.status as Coverage) : COVERAGE_ORDER.find((c) => counts[c] > 0) ?? "gap";
  const tactic = data.tactics.find((t) => t.short === sp.tactic) ?? null;
  let list = rows.filter((r) => r.coverage === status);
  if (tactic) list = list.filter((r) => r.technique.tactics.includes(tactic.short));
  if (sp.intel) list = list.filter((r) => intel.has(r.technique.id));
  if (sp.subs !== "1") list = list.filter((r) => !r.technique.id.includes("."));
  list.sort((a, b) => (intel.get(b.technique.id) ?? 0) - (intel.get(a.technique.id) ?? 0) || a.technique.id.localeCompare(b.technique.id));
  const labels = new Map((await q.all<{ id: string; label: string }>("SELECT id, label FROM controls WHERE rev = 'rev5' AND id NOT LIKE '%.%'")).map((r) => [r.id, r.label]));
  const lab = (id: string) => labels.get(id) ?? id.toUpperCase();
  const base = `/systems/${sys.id}/threats`;
  const tacName = new Map(data.tactics.map((t) => [t.short, t.name]));
  const selected = rows.some((r) => r.controls.some((c) => c.state !== "absent"));
  return (
    <>
      {sys.control_rev === "rev4" && <div className="note">The mappings are to SP 800-53 Rev. 5. This Rev. 4 system&apos;s controls are matched by their identifier, which is close but not exact where Rev. 5 renamed or withdrew a control.</div>}
      {!selected && <div className="note">No controls are selected yet, so every mapped technique shows as a gap. Select a baseline on the <Link href={`/systems/${sys.id}/select`}>Select</Link> step first.</div>}
      <div className="card">
        <h2>Threat models <Link className="small" href={`/systems/${sys.id}/threats/models`}>Open</Link></h2>
        <p className="small">{models.length ? <>{models.length} threat model{models.length === 1 ? "" : "s"} ({[...new Set(models.map((m) => methodById(m.method)?.name ?? m.method))].join(", ")}), {models.reduce((a, m) => a + (m.open ?? 0), 0)} open entries.</> : <>None yet.</>} Work through the system&apos;s threats with STRIDE, LINDDUN, PASTA, an attack tree, OCTAVE Allegro, VAST or Trike, score them with DREAD if wanted, and send them to the risk register.</p>
      </div>
      <div className="grid g4">
        <Kpi l="Gaps" v={counts.gap} h="No selected control mitigates it" />
        <Kpi l="Planned" v={counts.planned} h="Selected, not implemented yet" />
        <Kpi l="Mitigated" v={counts.mitigated} h="An implemented control mitigates it" />
        <Kpi l="Outside 800-53" v={counts.unmappable + counts.unmapped} h={`${counts.unmappable} with no 800-53 mitigation, ${counts.unmapped} not mapped`} />
      </div>
      <div className="card tight">
        <h2 style={{ padding: "16px 16px 0" }}>By tactic (ATT&amp;CK Enterprise v{data.version})</h2>
        <table>
          <thead><tr><th scope="col">Tactic</th>{(["gap", "planned", "mitigated"] as Coverage[]).map((c) => <th scope="col" key={c} className="num">{COVERAGE[c].label}</th>)}<th scope="col" className="num">Outside 800-53</th></tr></thead>
          <tbody>{byTactic.map(({ tactic: t, counts: c }) => (
            <tr key={t.id}>
              <td><b>{t.name}</b> <span className="small mut mono">{t.id}</span></td>
              {(["gap", "planned", "mitigated"] as Coverage[]).map((k) => <td key={k} className="num">{c[k] ? <Link href={`${base}?status=${k}&tactic=${t.short}&subs=1#list`}>{c[k]}</Link> : "—"}</td>)}
              <td className="num">{c.unmappable + c.unmapped || "—"}</td>
            </tr>
          ))}</tbody>
        </table>
        <p className="small mut" style={{ padding: "0 16px 12px" }}>Counts include sub-techniques; a technique under several tactics counts in each.</p>
      </div>
      <form method="get" className="card noprint" id="list">
        <h2>Techniques</h2>
        <div className="row">
          <label className="f">Status<KeyedSelect name="status" defaultValue={status}>{COVERAGE_ORDER.map((c) => <option key={c} value={c}>{COVERAGE[c].label} ({counts[c]})</option>)}</KeyedSelect></label>
          <label className="f">Tactic<KeyedSelect name="tactic" defaultValue={tactic?.short ?? ""}><option value="">All tactics</option>{data.tactics.map((t) => <option key={t.short} value={t.short}>{t.name}</option>)}</KeyedSelect></label>
        </div>
        <label className="chk"><input type="checkbox" name="subs" value="1" defaultChecked={sp.subs === "1"} /> Include sub-techniques</label>
        <label className="chk"><input type="checkbox" name="intel" value="1" defaultChecked={!!sp.intel} /> Only techniques named in imported threat intelligence</label>
        <button>Show</button>
        <p className="small mut">{COVERAGE[status].why} Techniques named in imported threat intelligence come first.</p>
      </form>
      <div className="card tight">
        <table>
          <thead><tr><th scope="col">Technique</th><th scope="col">Tactics</th><th scope="col">Controls that mitigate it</th></tr></thead>
          <tbody>{list.slice(0, SHOWN).map((r) => (
            <tr key={r.technique.id}>
              <td><Link href={`/threats/attack/${r.technique.id}`}><span className="mono">{r.technique.id}</span> <b>{r.technique.name}</b></Link>{intel.has(r.technique.id) && <> <Chip v="in threat intel" tone="warn" /></>}</td>
              <td className="small">{r.technique.tactics.map((x) => tacName.get(x)).join(", ")}</td>
              <td className="small mono">{r.controls.map((c, i) => (
                <span key={c.id}>{i > 0 && ", "}{c.state === "absent" ? <span className="mut">{lab(c.id)}</span> : <Link href={`/systems/${sys.id}/controls/${sys.control_rev === "rev4" ? `r4_${c.id}` : c.id}`}>{lab(c.id)}{c.state === "implemented" ? " ✓" : ""}</Link>}</span>
              ))}{r.controls.length > 0 && <span className="mut"> ({r.controls.filter((c) => c.state === "implemented").length} of {r.controls.length} implemented)</span>}{!r.controls.length && <span className="mut">—</span>}</td>
            </tr>
          ))}</tbody>
        </table>
        {!list.length && <div className="empty">No techniques with this status{tactic ? " under this tactic" : ""}.</div>}
        {list.length > SHOWN && <p className="small mut" style={{ padding: 12 }}>Showing {SHOWN} of {list.length}.</p>}
        <p className="small mut" style={{ padding: "0 16px 12px" }}>✓ implemented; linked: selected; grey: not selected. Inherited controls count with their provider&apos;s status.</p>
      </div>
      <p className="small mut">{data.notice}</p>
    </>
  );
}
