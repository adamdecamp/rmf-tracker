import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { metricsOf, parseVector, ratingOf, score31, score40, vectorString, RATING_TO_LEVEL, type Vector, type Version } from "@/lib/cvss-core";
import { Chip, KeyedSelect } from "@/components/ui";

export const metadata = { title: "CVSS calculator" };

const TONE: Record<string, string> = { None: "", Low: "ok", Medium: "warn", High: "bad", Critical: "bad" };

export default async function CvssCalculator({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  let version: Version = sp.v === "3.1" ? "3.1" : "4.0";
  let metrics: Vector = {};
  let problems: string[] = [];
  if (sp.vector?.trim()) {
    const p = parseVector(sp.vector);
    problems = p.problems;
    if (p.version) { version = p.version; metrics = p.metrics; }
  } else {
    for (const m of metricsOf(version)) if (sp[m.key] && m.values.some(([x]) => x === sp[m.key])) metrics[m.key] = sp[m.key];
  }
  const defs = metricsOf(version);
  for (const m of defs) metrics[m.key] ??= m.required ? "" : "X";
  const complete = defs.every((m) => !m.required || metrics[m.key]);
  const result = complete && !problems.some((p) => !p.startsWith("Scored with")) ? (() => {
    if (version === "3.1") { const s = score31(metrics); return { score: s.temporal, base: s.base }; }
    return { score: score40(metrics), base: null };
  })() : null;
  const rating = result ? ratingOf(result.score) : null;
  const groups = [...new Set(defs.map((m) => m.group))];
  return (
    <>
      <p><Link href="/threats">← Threat modeling</Link></p>
      <div className="head"><div><h1>CVSS calculator</h1><div className="sub">Common Vulnerability Scoring System 3.1 and 4.0, for findings, threat model entries and risk ratings (RA-5, RA-3)</div></div></div>
      <form method="get" className="card noprint">
        <div className="row">
          <label className="f" style={{ flex: 3 }}>Score a vector<input name="vector" defaultValue={sp.vector ?? ""} placeholder="CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N" /></label>
        </div>
        <button>Score</button> <span className="small mut">or choose the metrics below.</span>
      </form>
      {result && rating && (
        <div className="card">
          <h2>{result.score.toFixed(1)} <Chip v={rating} tone={TONE[rating]} /> <span className="small mut">CVSS {version}{result.base !== null && result.base !== result.score && <> · base {result.base.toFixed(1)}</>}</span></h2>
          <p className="mono">{vectorString(version, metrics)}</p>
          <p className="small">On SP 800-30&apos;s scale this rating is closest to <b>{RATING_TO_LEVEL[rating]}</b>. CVSS measures the severity of a vulnerability, not the risk to this system: use it as one input to likelihood and impact on the risk register, alongside the threat, the system&apos;s categorization and the controls in place.</p>
        </div>
      )}
      {problems.length > 0 && <div className="card"><h2>About the vector</h2><ul>{problems.map((p) => <li key={p} className="small">{p}</li>)}</ul></div>}
      <form method="get" className="card">
        <div className="row">
          <span className="small">Version:</span>
          {(["4.0", "3.1"] as Version[]).map((v) => <Link key={v} href={`/threats/cvss?v=${v}`} className={v === version ? "chip" : "small"}>CVSS {v}</Link>)}
        </div>
        <input type="hidden" name="v" value={version} />
        {groups.map((g) => (
          <fieldset key={g} style={{ border: 0, padding: 0, margin: "12px 0" }}>
            <legend><b>{g}</b></legend>
            <div className="grid g3">{defs.filter((m) => m.group === g).map((m) => (
              <label className="f" key={m.key} title={m.help}>{m.name} ({m.key})
                <KeyedSelect name={m.key} defaultValue={metrics[m.key]}>
                  {m.required && !metrics[m.key] && <option value="">Choose</option>}
                  {m.values.map(([x, label]) => <option key={x} value={x}>{label} ({x})</option>)}
                </KeyedSelect>
                {m.help && <span className="small mut">{m.help}</span>}
              </label>
            ))}</div>
          </fieldset>
        ))}
        <button>Score</button>
      </form>
      <p className="small mut">CVSS is owned by FIRST.Org, Inc. (first.org/cvss). Version 3.1 is scored with the specification&apos;s formulas; version 4.0 with the MacroVector tables and method of FIRST&apos;s reference calculator (BSD-2-Clause, notice in NOTICE). 3.1 environmental metrics are not offered.</p>
    </>
  );
}
