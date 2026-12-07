"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

type Step = { id: string; name: string; short: string; done: number; total: number };

export function SystemNav({ id, steps, current, hidden = [] }: { id: number; steps: Step[]; current: string; hidden?: string[] }) {
  const p = usePathname();
  const base = `/systems/${id}`;
  const tabs: [string, string][] = [["", "Overview"], ["/schedule", "Schedule"], ["/controls", "Controls"], ["/frameworks", "Frameworks"], ["/accreditation", "Accreditation"], ["/fedramp", "FedRAMP 2026"], ["/poam", "POA&M"], ["/risks", "Risks"], ["/reviews", "Reviews"], ["/conmon", "ConMon"], ["/incidents", "Incidents"], ["/pentest", "Penetration tests"], ["/contingency", "Contingency"], ["/supply-chain", "Supply chain"], ["/evidence", "Evidence requests"], ["/artifacts", "Artifacts"], ["/inventory", "Inventory"], ["/crypto", "Cryptography"], ["/privacy", "Privacy"], ["/interconnections", "Interconnections"], ["/stigs", "STIGs"], ["/scans", "Scans"], ["/ppsm", "PPSM"], ["/zero-trust", "Zero Trust"], ["/audit-status", "A.U.D.I.T."], ["/approvals", "Approvals"], ["/reports", "Reports & export"], ["/emass", "eMASS"], ["/audit", "History"]];
  return (
    <>
      <div className="steps">
        {steps.map((s, i) => {
          const href = `${base}/${s.id}`;
          return (
            <Link key={s.id} href={href} className={[p.startsWith(href) ? "on" : "", current === s.id ? "cur" : ""].join(" ")}>
              <div className="n">STEP {i}{i === 0 ? "" : ""} · {s.short}</div>
              <div className="t">{s.name}</div>
              <div className="bar"><span className="ok" style={{ width: `${s.total ? (s.done / s.total) * 100 : 0}%` }} /></div>
              <div className="small mut">{s.done}/{s.total} tasks</div>
            </Link>
          );
        })}
      </div>
      <div className="tabs">
        {tabs.filter(([t]) => !hidden.includes(t)).map(([t, l]) => {
          const href = base + t;
          const on = t === "" ? p === base : p.startsWith(href);
          return <Link key={t} href={href} className={on ? "on" : undefined}>{l}</Link>;
        })}
      </div>
    </>
  );
}
