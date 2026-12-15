import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { q, getSetting } from "@/lib/db";
import { deployment, rampStatements, rampConnections, hardeningChecks, dataFlow } from "@/lib/ramp-package";
import { Chip, Flash } from "@/components/ui";

export const metadata = { title: "Authorizing RAMP itself" };

const label = (id: string) => id.toUpperCase().replace(/\.(\d+)$/, "($1)");

/**
 * RAMP holds security records, so it needs an authorization of its own. This page gives the ISSO what to register it
 * with, written from this installation's settings: statements, ports and connections, data flow and hardening.
 */
export default async function RampPackage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const d = deployment();
  const statements = rampStatements(d), conns = rampConnections(d), checks = hardeningChecks(d);
  const flow = dataFlow(d, getSetting("org_name") ?? "");
  const mine = await q.all<{ id: number; name: string; acronym: string | null; n: number }>(
    `SELECT s.id, s.name, s.acronym, (SELECT COUNT(*) FROM system_controls sc WHERE sc.system_id = s.id) AS n FROM systems s
     WHERE s.disposed_at IS NULL AND (lower(s.name) LIKE '%ramp%' OR lower(COALESCE(s.acronym, '')) LIKE '%ramp%') ORDER BY s.id LIMIT 5`);
  const sys = mine[0];
  const todo = checks.filter((c) => c.ok === false).length;

  return (
    <>
      <div className="head"><div><h1>Authorizing RAMP itself</h1><div className="sub">RAMP holds your systems&apos; security records, so it needs an authorization too. This page describes this installation as it is set up now{d.version ? ` (version ${d.version})` : ""}.</div></div></div>
      <Flash sp={sp} />

      <div className="card" id="steps">
        <h2>Register RAMP as a system</h2>
        <ol style={{ margin: 0, paddingLeft: 20 }}>
          <li>{sys ? <>RAMP is registered as <Link href={`/systems/${sys.id}`}>{sys.name}{sys.acronym ? ` (${sys.acronym})` : ""}</Link>.</> : <><Link href="/systems/new">Register a system</Link> named RAMP. Its owner is usually the office that runs it, and its ISSO someone other than the RAMP administrators.</>}</li>
          <li>Categorize it. RAMP holds weakness and configuration details for every system in it, so most organizations categorize it at least as high as the most sensitive system it tracks for confidentiality.</li>
          <li>{sys && sys.n ? <>Its baseline is selected ({sys.n} controls).</> : <>Select its control baseline on the Select step.</>}</li>
          <li>{sys ? <Link href={`/systems/${sys.id}/controls/copy?source=ramp`}>Bring in RAMP&apos;s statements about itself</Link> : <>On its Controls tab, choose <b>Copy or import statements</b>, then <b>RAMP&apos;s statements about itself</b></>}: {statements.length} controls, written from the settings below and marked for review like any copied statement. Change a setting and they change with it, so bring them in again after significant changes.</li>
          <li>Add the ports and connections below to its PPSM registration and boundary, and close the hardening items that are open.</li>
        </ol>
        {mine.length > 1 && <p className="small mut" style={{ marginBottom: 0 }}>Other systems with RAMP in the name: {mine.slice(1).map((m) => m.name).join(", ")}.</p>}
      </div>

      <div className="card tight" id="hardening">
        <h2>Hardening</h2>
        <p className="small" style={{ padding: "0 16px" }}>{todo ? `${todo} item${todo === 1 ? " is" : "s are"} open in RAMP's own settings.` : "RAMP's own settings meet every item it can check."} The last items are for the hosting environment; RAMP can&apos;t see them, so confirm them with the server administrators.</p>
        <div className="tw"><table>
          <thead><tr><th scope="col">Item</th><th scope="col">Status</th><th scope="col">Where</th></tr></thead>
          <tbody>{checks.map((c) => (
            <tr key={c.text}><td>{c.text}</td><td><Chip v={c.ok === null ? "Confirm" : c.ok ? "Done" : "Open"} tone={c.ok === null ? "" : c.ok ? "ok" : "warn"} /></td><td className="small">{c.ok ? "—" : c.fix}</td></tr>
          ))}</tbody>
        </table></div>
      </div>

      <div className="card tight" id="ports">
        <h2>Ports and connections</h2>
        <p className="small" style={{ padding: "0 16px" }}>What this installation listens on and connects to now, for the PPSM registration and firewall rules. Services that are not set up are left out.</p>
        <div className="tw"><table>
          <thead><tr><th scope="col">Direction</th><th scope="col">Protocol</th><th scope="col">Port</th><th scope="col">Other end</th><th scope="col">Purpose</th></tr></thead>
          <tbody>{conns.map((c, i) => <tr key={i}><td>{c.direction}</td><td>{c.protocol}</td><td className="mono">{c.port}</td><td>{c.peer}</td><td className="small">{c.purpose}</td></tr>)}</tbody>
        </table></div>
      </div>

      <div className="card" id="data-flow">
        <h2>Boundary and data flow</h2>
        {flow.map((p, i) => <p key={i} style={i === flow.length - 1 ? { marginBottom: 0 } : undefined}>{p}</p>)}
      </div>

      <div className="card tight" id="statements">
        <h2>Implementation statements</h2>
        <p className="small" style={{ padding: "0 16px" }}>What RAMP does for each control, as set up now. Controls RAMP shares with the hosting environment say so in the responsible role. Controls not listed are met by the hosting environment and the organization.</p>
        <div className="tw"><table>
          <thead><tr><th scope="col">Control</th><th scope="col">Statement</th><th scope="col">Responsible role</th></tr></thead>
          <tbody>{statements.map((st) => <tr key={st.control_id}><td className="mono nowrap">{label(st.control_id)}</td><td className="small">{st.statement}</td><td className="small">{st.responsible_role}</td></tr>)}</tbody>
        </table></div>
      </div>
    </>
  );
}
