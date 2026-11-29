import Link from "next/link";
import type { Req, SetId } from "@/lib/frameworks-core";

export const label53 = (id: string) => id.toUpperCase().replace(/\.(\d+)$/, "($1)");

/** A requirement in full: text, parameters, value and POA&M rule, source controls, objectives, methods and discussion. */
export function ReqBody({ r, set }: { r: Req; set: SetId }) {
  return (
    <div style={{ padding: "4px 0 8px 12px" }}>
      {r.statement && r.statement.length > 1 ? (
        <ul style={{ margin: "4px 0", paddingLeft: 18 }}>{r.statement.map((i, k) => <li key={k}>{i.label} {i.prose}{i.items.length > 0 && <ul>{i.items.map((j, m) => <li key={m}>{j.label} {j.prose}</li>)}</ul>}</li>)}</ul>
      ) : <p style={{ margin: "4px 0" }}>{r.text}</p>}
      {r.odps.length > 0 && <p className="small"><b>DoD-defined parameters:</b> {r.odps.map((o, k) => <span key={k}>{k > 0 && "; "}<i>{o}</i></span>)}</p>}
      {set === "l1" && <p className="small mut">Assessed with the SP 800-171A objectives for SP 800-171 R2 {r.nist.join(", ")} (32 CFR 170.15(c)(1)(ii), Table 2), reading FCI for CUI.</p>}
      {set === "l2" && r.nist.length > 0 && <p className="small mut">NIST SP 800-171 R2 {r.nist[0]}.</p>}
      {r.points != null && set !== "l3" && <p className="small">
        <b>Value if NOT MET:</b> {r.ssp ? "no points; without a system security plan the assessment cannot be completed (32 CFR 170.24(c)(2)(i)(B)(5))" : `${r.points} point${r.points === 1 ? "" : "s"}`}
        {r.partial && <> (or {r.partial.points} when {r.partial.when.replace(/^./, (c) => c.toLowerCase())})</>}.
        {set === "l2" && <> <b>POA&amp;M:</b> {r.poam ? "permitted for Conditional status" : r.partial?.poam ? `permitted only at ${r.partial.points} points` : r.excluded ? "never permitted (32 CFR 170.21(a)(2)(iii))" : "not permitted (worth more than 1 point)"}.</>}
      </p>}
      {set === "l3" && <p className="small"><b>POA&amp;M:</b> {r.poam ? "permitted for Conditional status" : "never permitted (32 CFR 170.21(a)(3)(ii))"}.</p>}
      {r.controls.length > 0 && <p className="small"><b>SP 800-53 Rev 5 source controls:</b> {r.controls.map((c, k) => <span key={c}>{k > 0 && ", "}<Link href={`/catalog/${c}`}>{label53(c)}</Link></span>)}</p>}
      {r.objectives.length > 0 && (
        <details><summary className="small">Assessment objectives ({r.objectives.length})</summary>
          <ul className="small" style={{ margin: "4px 0", paddingLeft: 18 }}>{r.objectives.map((o) => <li key={o.id}><span className="mono">{o.id}</span> {o.text}</li>)}</ul>
        </details>
      )}
      {(r.examine || r.interview || r.test) && (
        <details><summary className="small">Assessment methods</summary>
          <div className="small">{r.examine && <p><b>Examine:</b> {r.examine}</p>}{r.interview && <p><b>Interview:</b> {r.interview}</p>}{r.test && <p><b>Test:</b> {r.test}</p>}</div>
        </details>
      )}
      {r.discussion && <details><summary className="small">Discussion</summary><div className="small" style={{ whiteSpace: "pre-wrap" }}>{r.discussion}</div></details>}
    </div>
  );
}
