import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { PROGRAMS, programStatus } from "@/lib/accred";
import { Bar, Chip, Flash } from "@/components/ui";

export const metadata = { title: "Accreditation" };
export const dynamic = "force-dynamic";

/** The accreditation programs with a workflow: those that apply to the system first, each with where it stands. */
export default async function Accreditation({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys } = await loadSystem(params);
  const sp = await searchParams;
  const all = PROGRAMS.map((p) => programStatus(sys.id, p.id)!).sort((a, b) => Number(b.applies) - Number(a.applies));
  return (
    <>
      <Flash sp={sp} />
      <div className="card">
        <h2>Accreditation programs</h2>
        <p className="small">The NIST RMF steps above drive every system&apos;s authorization. These workflows add the steps of other programs a system may need, each from the program&apos;s own published requirements, which every step cites. The program&apos;s authority grants the accreditation; RAMP records it.</p>
      </div>
      {all.map((x) => (
        <div key={x.program.id} className="card">
          <h2><Link href={`/systems/${sys.id}/accreditation/${x.program.id}`}>{x.program.name}</Link> {x.applies ? <Chip v="Applies" tone="info" /> : <Chip v="Not indicated" />} {x.complete && <Chip v="Complete" tone="ok" />}</h2>
          <p className="small">{x.program.summary}</p>
          <p className="small">{x.doneItems} of {x.totalItems} steps done{x.current ? <> · now: <b>{x.current.stage.title}</b> ({x.current.open} open)</> : ""}</p>
          <Bar parts={[{ v: x.doneItems, cls: "ok" }, { v: x.totalItems - x.doneItems }]} />
          <p className="small mut" style={{ marginBottom: 0 }}>Authority: {x.program.authority} · Source: {x.program.source.title} ({x.program.source.version})</p>
        </div>
      ))}
    </>
  );
}
