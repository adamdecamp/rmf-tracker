import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { diagram } from "@/lib/boundary-diagram";
import { BoundaryDiagram } from "@/components/BoundaryDiagram";
import { PrintButton } from "@/components/PrintButton";

export const metadata = { title: "Boundary diagram" };
export const dynamic = "force-dynamic";

export default async function Diagram({ params }: { params: Promise<{ id: string }> }) {
  const { sys } = await loadSystem(params);
  const sc = (await diagram(sys.id))!;
  return (
    <div>
      <div className="actions noprint" style={{ marginBottom: 12 }}>
        <PrintButton />
        <a className="btn sm" href={`/api/systems/${sys.id}/diagram`}>Download SVG</a>
        <Link className="btn sm" href={`/systems/${sys.id}/inventory`}>Inventory</Link>
        <Link className="btn sm" href={`/systems/${sys.id}/interconnections`}>Interconnections</Link>
        <Link className="btn sm" href={`/systems/${sys.id}/ppsm`}>Ports and services</Link>
      </div>
      <h2 className="doc-title">Authorization Boundary and Data Flow Diagram</h2>
      <p className="small">Drawn from the system&apos;s inventory, interconnections, ports and services, and external providers, so it changes when they do. Public-facing components and the other ends of registered ports are amber; planned interconnections are dashed. Attach the engineering diagram under Artifacts as well: this view shows what the records say, not how the network is wired.</p>
      <BoundaryDiagram sc={sc} />
    </div>
  );
}
