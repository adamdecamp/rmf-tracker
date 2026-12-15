import type { ComponentProps, ReactNode } from "react";

export function Flash({ sp }: { sp: Record<string, string | string[] | undefined> }) {
  const ok = typeof sp.ok === "string" ? sp.ok : undefined, err = typeof sp.err === "string" ? sp.err : undefined;
  return (
    <>
      {ok && <div className="flash ok" role="status">{ok}</div>}
      {err && <div className="flash err" role="alert">{err}</div>}
    </>
  );
}

const TONE: Record<string, string> = {
  Implemented: "ok", Satisfied: "ok", Complete: "ok", Completed: "ok", Closed: "ok", Approved: "ok", ATO: "ok", Current: "ok", Present: "ok", Compliant: "ok", approved: "ok", "Alternative Implementation": "ok",
  "Partially Implemented": "warn", Planned: "warn", "In Progress": "warn", "In Review": "warn", Ongoing: "warn", "ATO with Conditions": "warn", IATT: "warn", "Due Soon": "warn", Partial: "warn", "Risk Accepted": "warn", Exception: "warn", "in review": "warn", Moderate: "warn",
  "Not Implemented": "bad", "Other Than Satisfied": "bad", Open: "bad", Returned: "bad", DATO: "bad", Denied: "bad", Overdue: "bad", Missing: "bad", "Non-compliant": "bad", Expired: "bad", "Not Authorized": "bad", returned: "bad", High: "bad", "Very High": "bad",
  Low: "info", "Very Low": "info",
};
export function Chip({ v, tone }: { v: string | null | undefined; tone?: string | undefined }) {
  if (!v) return <span className="chip">—</span>;
  return <span className={`chip ${tone ?? TONE[v] ?? ""}`}>{v}</span>;
}

export function Back({ to }: { to: string }) {
  return <input type="hidden" name="_back" value={to} />;
}
export function Hidden({ name, value }: { name: string; value: string | number }) {
  return <input type="hidden" name={name} value={String(value)} />;
}

export function Field({ label, hint, children }: { label: string; hint?: string | undefined; children: ReactNode }) {
  return (
    <label className="f">
      {label}
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

const keyOf = (v: unknown) => (v === undefined || v === null ? "" : typeof v === "string" ? v : JSON.stringify(v));

/**
 * A <select> that follows its stored value. React applies a select's defaultValue only when the element mounts, so when a
 * server action re-renders the page with a different stored value (another form or button changed it, someone else saved,
 * or the server adjusted what was sent), a plain select keeps showing the old choice, and saving its form again writes that
 * choice back. Keying the element by its default remounts it whenever the stored value changes. Use it for every select.
 */
export function KeyedSelect(props: ComponentProps<"select">) {
  return <select key={keyOf(props.defaultValue)} {...props} />;
}

/** A select; options with a group (`g`) are listed under that group's heading, in the order the groups first appear. */
export function Select({ name, options, value, required }: { name: string; options: readonly (string | { v: string | number; l: string; g?: string })[]; value?: string | number | null | undefined; required?: boolean }) {
  const opt = (o: string | { v: string | number; l: string }) => (typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.v} value={o.v}>{o.l}</option>);
  const groups = [...new Set(options.map((o) => (typeof o === "string" ? "" : o.g ?? "")))];
  return (
    <select key={keyOf(value ?? "")} name={name} defaultValue={value ?? ""} required={required}>
      {!required && <option value="">—</option>}
      {groups.length > 1 || groups[0]
        ? groups.map((g) => { const os = options.filter((o) => (typeof o === "string" ? "" : o.g ?? "") === g); return g ? <optgroup key={g} label={g}>{os.map(opt)}</optgroup> : os.map(opt); })
        : options.map(opt)}
    </select>
  );
}

export function Bar({ parts }: { parts: { v: number; cls?: string }[] }) {
  const total = parts.reduce((a, p) => a + p.v, 0) || 1;
  return <div className="bar">{parts.map((p, i) => <span key={i} className={p.cls} style={{ width: `${(p.v / total) * 100}%` }} />)}</div>;
}

export function Kpi({ l, v, h }: { l: string; v: ReactNode; h?: ReactNode }) {
  return <div className="card kpi"><div className="l">{l}</div><div className="v">{v}</div>{h && <div className="h">{h}</div>}</div>;
}

export const fmtDate = (d: string | null | undefined) => (d ? d.slice(0, 10) : "—");

/**
 * A small line of values over time, for a trend in a table cell. Decorative to assistive technology when `label` is
 * given as text beside it; otherwise it carries the values as its accessible name.
 */
export function Sparkline({ points, label, width = 96, height = 24 }: { points: { as_of: string; level: number }[]; label: string; width?: number; height?: number }) {
  if (points.length < 2) return null;
  const lo = Math.min(...points.map((p) => p.level)), hi = Math.max(...points.map((p) => p.level)), span = hi - lo || 1, pad = 3;
  const xy = points.map((p, i) => [pad + (i * (width - 2 * pad)) / (points.length - 1), height - pad - ((p.level - lo) * (height - 2 * pad)) / span] as const);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} style={{ verticalAlign: "middle" }}>
      <title>{label}</title>
      <polyline points={xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" />
      <circle cx={xy[xy.length - 1][0]} cy={xy[xy.length - 1][1]} r={2.5} fill="currentColor" />
    </svg>
  );
}
