import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { visibleSystems } from "@/lib/portfolio";
import { notFound } from "next/navigation";
import { portfolioAccreditation, activePrograms, ACCRED_LEAD_DAYS, standing } from "@/lib/accred";
import { Bar, Chip, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Accreditation (all systems)" };
export const dynamic = "force-dynamic";

/** Every visible system's accreditation programs: where each stands, and the due dates coming up. */
export default async function AccreditationPortfolio({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const PROGRAMS = activePrograms();
  if (!PROGRAMS.length) notFound();
  const sp = await searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const prog = PROGRAMS.some((p) => p.id === sp.program) ? sp.program : "";
  const rows = portfolioAccreditation(visibleSystems(u).filter((s) => !s.disposed_at), today).filter((r) => !prog || r.st.program.id === prog);
  const dues = rows.flatMap((r) => r.deadlines.map((d) => ({ ...d, r }))).sort((a, b) => a.due.localeCompare(b.due));
  const name = (s: { name: string; acronym: string | null }) => s.acronym || s.name;
  return (
    <>
      <div className="head"><div><h1>Accreditation (all systems)</h1>
        <div className="sub">The accreditation programs that apply to each system you can see (FedRAMP, GovRAMP, TX-RAMP, ICD 503, JSIG), the stage each is in, and steps due within {ACCRED_LEAD_DAYS} days or overdue. A program applies once the system&apos;s records or its first step say so.</div></div></div>
      <form className="row" style={{ alignItems: "flex-end" }}>
        <label className="f">Program
          <KeyedSelect name="program" defaultValue={prog}><option value="">All programs</option>{PROGRAMS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</KeyedSelect></label>
        <button className="sm" style={{ marginBottom: 10 }}>Show</button>
      </form>
      <div className="grid g4">
        <Kpi l="Programs in progress" v={rows.filter((r) => !r.st.outcome && !r.st.complete).length} h={`${rows.length} applying across ${new Set(rows.map((r) => r.system.id)).size} system(s)`} />
        <Kpi l="Granted" v={rows.filter((r) => r.st.granted).length} h={`${rows.filter((r) => r.st.granted === false).length} refused, returned or withdrawn`} />
        <Kpi l="Overdue steps" v={<span style={{ color: dues.some((d) => d.overdue) ? "var(--bad)" : undefined }}>{dues.filter((d) => d.overdue).length}</span>} h="Expired statuses, late reports or inspections" />
        <Kpi l="Due soon" v={dues.filter((d) => !d.overdue).length} h={`Within ${ACCRED_LEAD_DAYS} days`} />
      </div>
      <section className="card tight" aria-labelledby="h-prog">
        <h2 id="h-prog" style={{ padding: "10px 12px 0" }}>Programs by system</h2>
        {rows.length === 0 ? <p className="small" style={{ padding: "0 12px" }}>No program applies to any system you can see yet. Start one from a system&apos;s Accreditation tab.</p> : (
          <table>
            <thead><tr><th scope="col">System</th><th scope="col">Program</th><th scope="col">Now</th><th scope="col">Progress</th><th scope="col">Next due</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={`${r.system.id}-${r.st.program.id}`}>
                <td className="small"><Link href={`/systems/${r.system.id}/accreditation`}>{name(r.system)}</Link></td>
                <td className="small"><Link href={`/systems/${r.system.id}/accreditation/${r.st.program.id}`}>{r.st.program.name}</Link></td>
                <td className="small">{r.st.outcome || r.st.complete ? <Chip v={standing(r.st).text} tone={standing(r.st).tone} /> : <>{r.st.current!.stage.title} <span className="mut">({r.st.current!.open} open)</span></>}{r.st.outcome && r.st.current && <div className="mut">{r.st.current.stage.title} ({r.st.current.open} open)</div>}</td>
                <td className="small" style={{ minWidth: 140 }}>{r.st.doneItems} of {r.st.totalItems}<Bar parts={[{ v: r.st.doneItems, cls: "ok" }, { v: r.st.totalItems - r.st.doneItems }]} /></td>
                <td className="small">{r.deadlines[0] ? <Chip v={`${r.deadlines[0].overdue ? "Was due" : "Due"} ${r.deadlines[0].due}`} tone={r.deadlines[0].overdue ? "bad" : "warn"} /> : <span className="mut">—</span>}</td>
              </tr>))}</tbody>
          </table>)}
      </section>
      {dues.length > 0 && (
        <section className="card tight" aria-labelledby="h-due">
          <h2 id="h-due" style={{ padding: "10px 12px 0" }}>Due within {ACCRED_LEAD_DAYS} days or overdue</h2>
          <table>
            <thead><tr><th scope="col">Due</th><th scope="col">System</th><th scope="col">Program</th><th scope="col">Step</th><th scope="col">Where it stands</th></tr></thead>
            <tbody>{dues.map((d) => (
              <tr key={`${d.r.system.id}-${d.r.st.program.id}-${d.item.id}`}>
                <td><Chip v={d.due} tone={d.overdue ? "bad" : "warn"} /></td>
                <td className="small">{name(d.r.system)}</td>
                <td className="small">{d.r.st.program.name}</td>
                <td className="small"><Link href={`/systems/${d.r.system.id}/accreditation/${d.r.st.program.id}#${d.stage.id}`}>{d.item.title}</Link></td>
                <td className="small mut">{d.check?.detail}</td>
              </tr>))}</tbody>
          </table>
        </section>)}
    </>
  );
}
