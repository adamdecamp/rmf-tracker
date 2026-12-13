"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { visibleGroups, activeGroup, onTab } from "@/lib/system-nav-core";

type Step = { id: string; name: string; short: string; done: number; total: number };

export function SystemNav({ id, steps, current, hidden = [] }: { id: number; steps: Step[]; current: string; hidden?: string[] }) {
  const p = usePathname();
  const base = `/systems/${id}`;
  const groups = visibleGroups(hidden), cur = activeGroup(groups, p, base);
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
      <nav className="tabs" aria-label="System sections">
        {groups.map((g) => {
          const on = cur?.id === g.id;
          return <Link key={g.id} href={base + g.tabs[0][0]} className={on ? "on" : undefined} aria-current={on && g.tabs.length === 1 && onTab(p, base, g.tabs[0][0]) ? "page" : undefined}>{g.label}</Link>;
        })}
      </nav>
      {cur && cur.tabs.length > 1 && (
        <nav className="subtabs" aria-label={`${cur.label} pages`}>
          {cur.tabs.map(([t, l]) => {
            const on = onTab(p, base, t);
            return <Link key={t} href={base + t} className={on ? "on" : undefined} aria-current={on ? "page" : undefined}>{l}</Link>;
          })}
        </nav>
      )}
    </>
  );
}
