import { STYLE, type Scene } from "@/lib/boundary-diagram-core";

/** The boundary diagram drawn inline, with its text description for screen readers and print. */
export function BoundaryDiagram({ sc }: { sc: Scene }) {
  return (
    <figure style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${sc.w} ${sc.h}`} width="100%" role="img" aria-labelledby="bd-title bd-desc" style={{ maxWidth: sc.w, border: "1px solid var(--line)", background: "#fff" }}>
        <title id="bd-title">{sc.title}</title>
        <desc id="bd-desc">{sc.description.join(" ")}</desc>
        <defs>
          <style>{STYLE}</style>
          <marker id="a1" viewBox="0 0 10 10" refX={10} refY={5} markerWidth={7} markerHeight={7} orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#33475b" /></marker>
          <marker id="a0" viewBox="0 0 10 10" refX={0} refY={5} markerWidth={7} markerHeight={7} orient="auto"><path d="M10,0 L0,5 L10,10 z" fill="#33475b" /></marker>
        </defs>
        {sc.shapes.map((p, i) => p.k === "rect" ? <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} rx={6} className={p.cls} />
          : p.k === "text" ? <text key={i} x={p.x} y={p.y} className={p.cls} textAnchor={p.anchor ?? "start"}>{p.t}</text>
          : <line key={i} x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} className={p.cls} markerStart={p.start ? "url(#a0)" : undefined} markerEnd={p.end ? "url(#a1)" : undefined} />)}
      </svg>
      <figcaption className="small">
        <details><summary>Text description</summary><ul style={{ paddingLeft: 18, margin: 0 }}>{sc.description.map((d, i) => <li key={i}>{d}</li>)}</ul></details>
      </figcaption>
    </figure>
  );
}
