import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { notFound } from "next/navigation";
import { allPrograms, deadlines, ACCRED_LEAD_DAYS, standing } from "@/lib/accred";
import { Bar, Chip, Flash } from "@/components/ui";

export const metadata = { title: "Accreditation" };
export const dynamic = "force-dynamic";

/** The accreditation programs with a workflow: those that apply to the system first, each with where it stands. */
export default async function Accreditation({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const sp = await searchParams;
  const all = allPrograms(sys.id).sort((a, b) => Number(b.applies) - Number(a.applies));
  if (!all.length) notFound();
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <Flash sp={sp} />
      <div className="card">
        <h2>Accreditation programs</h2>
        <p className="small">The NIST RMF steps above drive every system&apos;s authorization. These workflows add the steps of other programs a system may need, each from the program&apos;s own published requirements, which every step cites. The program&apos;s authority grants the accreditation; RAMP records it.</p>
      </div>
      {all.map((x) => (
        <div key={x.program.id} className="card">
          <h2><Link href={`/systems/${sys.id}/accreditation/${x.program.id}`}>{x.program.name}</Link> {x.applies ? <Chip v="Applies" tone="info" /> : <Chip v="Not indicated" />} {(x.outcome || x.complete) && <Chip v={standing(x).text} tone={standing(x).tone} />}</h2>
          <p className="small">{x.program.summary}</p>
          <p className="small">{x.doneItems} of {x.totalItems} steps done{x.current ? <> · now: <b>{x.current.stage.title}</b> ({x.current.open} open)</> : ""}</p>
          <Bar parts={[{ v: x.doneItems, cls: "ok" }, { v: x.totalItems - x.doneItems }]} />
          {x.applies && deadlines(x, today, ACCRED_LEAD_DAYS).map((d) => (
            <p key={d.item.id} className="small" style={{ margin: "4px 0" }}><Chip v={d.overdue ? "Overdue" : "Due soon"} tone={d.overdue ? "bad" : "warn"} /> <Link href={`/systems/${sys.id}/accreditation/${x.program.id}#${d.stage.id}`}>{d.item.title}</Link> · {d.overdue ? "was due" : "due"} {d.due}</p>))}
          <p className="small mut" style={{ marginBottom: 0 }}>Authority: {x.program.authority} · Source: {x.program.source.title} ({x.program.source.version})</p>
        </div>
      ))}
    </>
  );
}
