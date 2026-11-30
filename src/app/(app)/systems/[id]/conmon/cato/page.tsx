import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { catoPicture, AREAS, type CatoStatus } from "@/lib/cato";
import { Chip, Kpi } from "@/components/ui";
import { PrintButton } from "@/components/PrintButton";

export const metadata = { title: "Toward continuous authorization (cATO)" };
export const dynamic = "force-dynamic";

const TONE: Record<CatoStatus, string> = { pass: "ok", fail: "bad", warn: "warn", na: "" };
const LABEL: Record<CatoStatus, string> = { pass: "In place", fail: "Gap", warn: "Check", na: "N/A" };

/** Indicators toward the three cATO competencies, from what this system's records show. */
export default async function Cato({ params }: { params: Promise<{ id: string }> }) {
  const { sys } = await loadSystem(params);
  const { checks, summary: s } = catoPicture(sys.id);
  const order: Record<CatoStatus, number> = { fail: 0, warn: 1, pass: 2, na: 3 };
  return (
    <>
      <div className="actions noprint" style={{ marginBottom: 12 }}><PrintButton /></div>
      <div className="card">
        <div className="small"><Link href={`/systems/${sys.id}/conmon`}>ConMon</Link> ›</div>
        <h2 style={{ margin: "2px 0" }}>Toward continuous authorization (cATO)</h2>
        <p className="small mut" style={{ margin: "4px 0 0" }}>
          The DoD CIO memorandum on continuous authorization to operate (February 2022) asks a system to show three competencies: continuous monitoring and risk management,
          active cyber defense, and a secure software supply chain. These indicators come from this system&apos;s own records. They show where the evidence stands, not whether the AO
          or DoD would grant a cATO. The DevSecOps pipeline and its reference design are outside what this tool records.
        </p>
      </div>
      <div className="grid g4">
        {s.areas.map((a) => (
          <Kpi key={a.area} l={a.area} v={<span style={{ color: a.fail ? "var(--bad)" : a.pass < a.of ? "var(--warn)" : undefined }}>{a.pass} of {a.of}</span>} h={a.fail ? `${a.fail} gap${a.fail === 1 ? "" : "s"}` : a.pass < a.of ? "In place, with items to check" : "All in place"} />
        ))}
        <Kpi l="Overall" v={`${s.pass} of ${s.pass + s.warn + s.fail}`} h={`${s.fail} gap${s.fail === 1 ? "" : "s"} · ${s.warn} to check${s.na ? ` · ${s.na} not applicable` : ""}`} />
      </div>
      {AREAS.map((area) => {
        const rows = checks.filter((c) => c.area === area).sort((a, b) => order[a.status] - order[b.status]);
        return (
          <div className="card" key={area}>
            <h2>{area}</h2>
            <div className="tx">
              <table className="small">
                <thead><tr><th scope="col">Indicator</th><th scope="col">Basis</th><th scope="col">Status</th><th scope="col">Detail</th></tr></thead>
                <tbody>{rows.map((c) => (
                  <tr key={c.id}>
                    <td><Link href={`/systems/${sys.id}/${c.path}`}>{c.title}</Link></td>
                    <td className="nowrap mut">{c.cite}</td>
                    <td><Chip v={LABEL[c.status]} tone={TONE[c.status]} /></td>
                    <td>{c.detail}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </div>
        );
      })}
    </>
  );
}
