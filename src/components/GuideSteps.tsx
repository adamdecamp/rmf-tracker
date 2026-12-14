"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

export type Step = { title: string; text: string; /** Null when the person can't open the page (another role's guide). */ href: string | null; help: string | null };

/** A guide's steps with ticks kept in this browser only (nothing is stored on the server). */
export function GuideSteps({ id, steps }: { id: string; steps: Step[] }) {
  const key = `ramp-guide-${id}`;
  const [done, setDone] = useState<string[]>([]);
  useEffect(() => {
    try { setDone(JSON.parse(localStorage.getItem(key) ?? "[]")); } catch { /* storage unavailable */ }
  }, [key]);
  const toggle = (t: string) => {
    const next = done.includes(t) ? done.filter((x) => x !== t) : [...done, t];
    setDone(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage unavailable */ }
  };
  const n = steps.filter((s) => done.includes(s.title)).length;
  return (
    <>
      <p className="small mut" aria-live="polite">{n} of {steps.length} done</p>
      <ol style={{ paddingLeft: 0, listStyle: "none", margin: 0 }}>
        {steps.map((s, i) => {
          const cb = `${id}-${i}`;
          return (
            <li key={s.title} style={{ display: "flex", gap: 10, padding: "8px 0", borderBottom: "1px solid var(--line2)" }}>
              <input type="checkbox" id={cb} aria-label={`Done: ${s.title}`} checked={done.includes(s.title)} onChange={() => toggle(s.title)} style={{ marginTop: 3 }} />
              <div>
                <label htmlFor={cb}><b>{i + 1}. {s.title}</b></label>
                <div className="small">{s.text}</div>
                <div className="small actions">{s.href && <Link href={s.href}>Go there</Link>}{s.help && <Link href={s.help}>Read about it</Link>}</div>
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
