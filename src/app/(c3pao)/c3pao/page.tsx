import Link from "next/link";
import { requireAssessor } from "@/lib/auth";
import { assessorAssessments } from "@/lib/c3pao";
import { target } from "@/lib/frameworks-core";
import { Chip, Flash } from "@/components/ui";

export const metadata = { title: "Your assessments" };

export default async function AssessorHome({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireAssessor();
  const sp = await searchParams;
  const mine = assessorAssessments(u.id);
  return (
    <>
      <div className="head"><div><h1>Your assessments</h1><div className="sub">{u.display_name} · {u.external_org}</div></div></div>
      <Flash sp={sp} />
      <div className="card tight">
        <table>
          <thead><tr><th scope="col">Assessment</th><th scope="col">System</th><th scope="col">Level</th><th scope="col">Status</th><th scope="col">Your access</th></tr></thead>
          <tbody>{mine.map((a) => (
            <tr key={a.id}>
              <td><Link href={`/c3pao/${a.id}`}>{a.name}</Link></td>
              <td>{a.system}{a.acronym ? ` (${a.acronym})` : ""}</td>
              <td>{target(a.target)?.label ?? a.target}</td>
              <td><Chip v={a.status === "Completed" ? (a.outcome === "Conditional" ? "POA&M closeout" : a.outcome ?? "Completed") : "In progress"} /></td>
              <td className="small">{a.until ? `Until ${a.until}` : "Until removed"}</td>
            </tr>
          ))}</tbody>
        </table>
        {!mine.length && <div className="empty">No assessment is assigned to you now. The organization&apos;s ISSM or system owner assigns assessors.</div>}
      </div>
    </>
  );
}
