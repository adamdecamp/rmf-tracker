import Link from "next/link";
import { requireUser, visibleSystemIds } from "@/lib/auth";
import { q } from "@/lib/db";
import { attackData, coverageTallies, techniquesInIntel } from "@/lib/attack";
import { Kpi } from "@/components/ui";
import { threatCatalogs } from "@/lib/threat-catalogs";

export const metadata = { title: "Threat modeling" };

export default async function Threats() {
  const u = await requireUser();
  const data = attackData();
  const intel = await techniquesInIntel();
  const vis = visibleSystemIds(u);
  const systems = (await q.all<{ id: number; name: string; acronym: string | null }>("SELECT id, name, acronym FROM systems WHERE disposed_at IS NULL ORDER BY name"))
    .filter((s) => vis === "all" || vis.includes(s.id));
  const tallies = await coverageTallies(systems.map((s) => s.id));
  const rows = systems.map((s) => ({ s, t: tallies.get(s.id)! }));
  const mapped = Object.keys(data.mitigatedBy).length;
  const cat = threatCatalogs();
  return (
    <>
      <div className="head">
        <div><h1>Threat modeling</h1><div className="sub">Adversary behavior against each system&apos;s controls (RA-3, PM-16, SA-8, CA-7)</div></div>
      </div>
      <div className="grid g4">
        <Kpi l="ATT&CK techniques" v={data.techniques.length} h={`Enterprise v${data.version}, ${data.tactics.length} tactics`} />
        <Kpi l="Mapped to SP 800-53" v={mapped} h={`${data.unmappable.length} have no 800-53 mitigation`} />
        <Kpi l="In your threat intelligence" v={intel.size} h={<Link href="/threats/attack?intel=1">Techniques named in imported intel</Link>} />
        <Kpi l="Systems" v={systems.length} h="Each system's Threats tab" />
      </div>
      <div className="card">
        <h2>MITRE ATT&amp;CK <Link className="small" href="/threats/attack">Browse the techniques</Link></h2>
        <p className="small">ATT&amp;CK describes what adversaries do, tactic by tactic. The Center for Threat-Informed Defense maps each technique to the SP 800-53 Rev. 5 controls that mitigate it. From those mappings each system&apos;s <b>Threats</b> tab shows which techniques its implemented controls answer, which wait on planned controls, and which no selected control addresses. A gap is a prompt for the risk assessment (RA-3), not a finding: the mappings are a starting point, and a technique may not apply to the system at all.</p>
        <table>
          <thead><tr><th scope="col">Tactic</th><th scope="col" className="num">Techniques</th><th scope="col" className="num">In threat intel</th></tr></thead>
          <tbody>{data.tactics.map((t) => {
            const ts = data.techniques.filter((x) => x.tactics.includes(t.short));
            return (
              <tr key={t.id}>
                <td><Link href={`/threats/attack?tactic=${t.short}`}><b>{t.name}</b></Link> <span className="small mut mono">{t.id}</span><div className="small mut">{t.summary}</div></td>
                <td className="num">{ts.length}</td>
                <td className="num">{ts.filter((x) => intel.has(x.id)).length || "—"}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      <div className="grid g2">
        <div className="card">
          <h2><Link href="/threats/d3fend">D3FEND countermeasures</Link></h2>
          <p className="small">{cat.d3fend.techniques.length} defensive techniques in seven tactics, from Model and Harden to Evict and Restore, each linked to the ATT&amp;CK techniques it counters ({Object.keys(cat.d3fend.countersAttack).length} of them). Useful when choosing how to implement a control, or what to add where a technique is a gap. Version {cat.d3fend.version}.</p>
        </div>
        <div className="card">
          <h2><Link href="/threats/atlas">ATLAS: attacks on AI systems</Link></h2>
          <p className="small">{cat.atlas.techniques.length} techniques adversaries use against AI and machine learning (prompt injection, poisoning, model theft) and {cat.atlas.mitigations.length} mitigations. For systems that build or use AI models; pairs with the NIST AI RMF profile. Release {cat.atlas.version}.</p>
        </div>
        <div className="card">
          <h2><Link href="/threats/capec">CAPEC attack patterns</Link></h2>
          <p className="small">{cat.capec.patterns.length} ways attackers exploit weaknesses, with likelihood and typical severity, the CWE weaknesses each needs and the ATT&amp;CK techniques it maps to. A checklist for application threat models and penetration test plans. Version {cat.capec.version}.</p>
        </div>
        <div className="card">
          <h2><Link href="/threats/cwe">CWE weaknesses</Link></h2>
          <p className="small">{cat.cwe.weaknesses.length} kinds of software and hardware flaws, the vocabulary scanners and code reviews report in (SA-11, RA-5, SI-2). Each shows the attack patterns that exploit it. Version {cat.cwe.version}.</p>
        </div>
        <div className="card">
          <h2><Link href="/threats/engage">MITRE Engage</Link></h2>
          <p className="small">Adversary engagement, denial and deception: {cat.engage.goals.length} goals, {cat.engage.approaches.length} approaches and {cat.engage.activities.length} activities, with the ATT&amp;CK techniques where an adversary is open to each ({Object.keys(cat.engage.byAttack).length} of them). For planning deception (SC-26, SC-30, SC-35). Version {cat.engage.version}.</p>
        </div>
        <div className="card">
          <h2>Threat models and attack models</h2>
          <p className="small">On each system&apos;s Threats tab: worksheets for STRIDE, LINDDUN, PASTA, attack trees, OCTAVE Allegro, VAST, Trike and NIST SP 800-154, and phase-by-phase models of an attack with the Cyber Kill Chain®, the Unified Kill Chain, the ODNI Cyber Threat Framework, NSA&apos;s Technical Cyber Threat Framework or the Diamond Model. Entries can be scored with DREAD and sent to the risk register.</p>
        </div>
        <div className="card">
          <h2><Link href="/threats/cvss">CVSS calculator</Link></h2>
          <p className="small">Scores CVSS 3.1 and 4.0 vectors, or builds one from the metrics, with FIRST&apos;s rating and the nearest SP 800-30 level, as an input to a finding&apos;s severity or a risk&apos;s likelihood and impact.</p>
        </div>
      </div>
      <div className="card tight">
        <h2 style={{ padding: "16px 16px 0" }}>Systems</h2>
        {rows.length ? (
          <table>
            <thead><tr><th scope="col">System</th><th scope="col" className="num">Gaps</th><th scope="col" className="num">Planned</th><th scope="col" className="num">Mitigated</th></tr></thead>
            <tbody>{rows.map(({ s, t }) => (
              <tr key={s.id}>
                <td><Link href={`/systems/${s.id}/threats`}>{s.name}</Link>{s.acronym && <span className="mut"> ({s.acronym})</span>}</td>
                <td className="num">{t.gap}</td><td className="num">{t.planned}</td><td className="num">{t.mitigated}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : <div className="empty">No systems you can open.</div>}
      </div>
      <p className="small mut">{data.notice}</p>
    </>
  );
}
