import Link from "next/link";
import { readiness, readinessGateOn, type Status } from "@/lib/readiness";
import { Chip } from "@/components/ui";
import { statementQuality } from "@/lib/statement-quality";
import { ISSUES } from "@/lib/statement-quality-core";

const TONE: Record<Status, string> = { pass: "ok", fail: "bad", warn: "warn", na: "" };
const LABEL: Record<Status, string> = { pass: "Ready", fail: "Missing", warn: "Check", na: "N/A" };

/** What the authorization package still lacks, required items first. */
export async function PackageReadiness({ systemId }: { systemId: number }) {
  const sq = await statementQuality(systemId);
  const r = readiness(systemId, { statementQuality: { checked: sq.checked, flagged: sq.findings.map((f) => `${f.label}: ${f.issues.map((i) => ISSUES[i].label.toLowerCase()).join(", ")}`) } });
  const gate = readinessGateOn();
  const order: Record<Status, number> = { fail: 0, warn: 1, pass: 2, na: 3 };
  const rows = [...r.checks].sort((a, b) => order[a.status] - order[b.status] || Number(b.required) - Number(a.required));
  const open = rows.filter((c) => c.status === "fail" || c.status === "warn"), done = rows.filter((c) => c.status === "pass" || c.status === "na");
  const table = (list: typeof rows) => (
    <table className="small">
      <thead><tr><th scope="col">Check</th><th scope="col">Task</th><th scope="col">Status</th><th scope="col">Detail</th></tr></thead>
      <tbody>{list.map((c) => (
        <tr key={c.id}>
          <td><Link href={c.path.startsWith("/") ? c.path : `/systems/${systemId}/${c.path}`}>{c.title}</Link>{!c.required && <div className="mut">Recommended</div>}</td>
          <td className="nowrap mut">{c.task}</td>
          <td><Chip v={LABEL[c.status]} tone={TONE[c.status]} /></td>
          <td>{c.detail}</td>
        </tr>
      ))}</tbody>
    </table>
  );
  return (
    <div className="card" id="readiness">
      <h2>Package readiness <Chip v={r.ready ? "Ready to submit" : `${r.failing.length} required item(s) missing`} tone={r.ready ? "ok" : "bad"} /></h2>
      <p className="small mut" style={{ marginTop: 0 }}>
        {r.requiredPass} of {r.required} required checks pass{r.warnings.length ? `, with ${r.warnings.length} recommendation(s)` : ""}.
        {gate ? " Your administrator requires every required check to pass before the package is submitted." : " Required items should be complete before the package goes to the AO."}
      </p>
      {open.length > 0 && table(open)}
      {/* Checks that pass or don't apply are folded away, so the items still to do come first (they stay one click away). */}
      {done.length > 0 && (
        <details style={{ marginTop: 12, marginBottom: 0 }}>
          <summary className="small">{done.length} check{done.length === 1 ? "" : "s"} pass or don&apos;t apply</summary>
          {table(done)}
        </details>
      )}
    </div>
  );
}
