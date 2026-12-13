"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * The header checkbox of a list whose rows carry checkboxes for one form: it ticks or clears every row at once and says
 * how many are ticked. The rows are plain checkboxes (`name`, attached to `form`), so without scripts they still work one
 * by one and only this shortcut is missing.
 */
export function CheckAll({ form, name = "ids", what }: { form: string; name?: string; what: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [count, setCount] = useState(0);
  const boxes = () => [...document.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="${name}"][form="${form}"]`)];
  const sync = () => {
    const all = boxes(), on = all.filter((b) => b.checked).length;
    setCount(on);
    if (ref.current) { ref.current.checked = on > 0 && on === all.length; ref.current.indeterminate = on > 0 && on < all.length; }
  };
  // The rows are re-rendered by the server after each change (a filter, a save), so recount after every render.
  useEffect(sync);
  useEffect(() => {
    const onChange = (e: Event) => { const t = e.target; if (t instanceof HTMLInputElement && t !== ref.current && t.name === name && t.getAttribute("form") === form) sync(); };
    document.addEventListener("change", onChange);
    return () => document.removeEventListener("change", onChange);
  }, [form, name]);
  return (
    <label className="chk auto" style={{ margin: 0, whiteSpace: "nowrap" }}>
      <input ref={ref} type="checkbox" aria-label={`Select all ${what} shown`} onChange={(e) => { for (const b of boxes()) b.checked = e.target.checked; sync(); }} />
      <span className="small" aria-live="polite">{count} selected</span>
    </label>
  );
}

/**
 * The submit button of the form those checkboxes belong to. Before the form goes to the server it checks that a row is
 * ticked and that one of the form's own fields (named `prefix`…) holds a value, and says so beside the button instead:
 * the page comes back with nothing ticked after a refused change, so this saves ticking the rows again. The server
 * makes the same checks, so without scripts the form still works.
 */
export function BulkSubmit({ form, name = "ids", prefix = "bulk_", what, children }: { form: string; name?: string; prefix?: string; what: string; children: ReactNode }) {
  const [problem, setProblem] = useState("");
  return (
    <div className="actions">
      <button className="pri" onClick={(e) => {
        const f = e.currentTarget.form;
        if (!f) return;
        const ticked = document.querySelectorAll(`input[type="checkbox"][name="${name}"][form="${form}"]:checked`).length;
        const chosen = [...f.elements].some((el) => (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) && el.name.startsWith(prefix) && (el instanceof HTMLInputElement && el.type === "checkbox" ? el.checked : el.value.trim() !== ""));
        const p = !ticked ? `Tick the ${what} to change first.` : !chosen ? "Choose at least one thing to change." : "";
        setProblem(p);
        if (p) e.preventDefault();
      }}>{children}</button>
      {problem && <span className="small" role="alert" style={{ color: "var(--bad)" }}>{problem}</span>}
    </div>
  );
}
