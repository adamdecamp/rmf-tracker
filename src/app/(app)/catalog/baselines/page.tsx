import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { moduleOn } from "@/lib/modules";
import { BASELINES, baselineControls } from "@/lib/systems";
import { compareBaselines } from "@/lib/baseline-core";
import { Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Compare baselines" };
export const dynamic = "force-dynamic";

/** Two control baselines side by side: what each selects that the other doesn't, for choosing or moving between them. */
export default async function CompareBaselines({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  // Agency baselines show only while their module is on; "by C/I/A" depends on a system's categorization, so it isn't offered.
  const offered = BASELINES.filter((b) => b.id !== "cnssi-cia" && (!b.id.startsWith("dhs-") || moduleOn("dhs")) && (!b.id.startsWith("cms-") || moduleOn("cms")));
  const pick = (v: string | undefined, d: string) => (offered.some((b) => b.id === v) ? v! : d);
  const a = pick(sp.a, "nist-moderate");
  const b = pick(sp.b, offered.find((x) => x.id.endsWith("-moderate") && !x.id.startsWith("nist-") && !x.id.startsWith("rev4-"))?.id ?? "nist-high");
  const name = (id: string) => offered.find((x) => x.id === id)!.name;
  const A = baselineControls(a), B = baselineControls(b);
  const sameRev = A.rev === B.rev;
  const cmp = compareBaselines(A.controls, B.controls);
  const list = (cs: typeof A.controls) => cs.length
    ? <table><tbody>{cs.map((c) => <tr key={c.id}><td><Link href={`/catalog/${c.id}`}><b className="mono">{c.label}</b> {c.title}</Link></td></tr>)}</tbody></table>
    : <p className="small mut">None.</p>;
  return (
    <>
      <div className="head">
        <div><h1>Compare baselines</h1><div className="sub">What one control baseline selects that another doesn&apos;t, for example before moving a system from NIST&apos;s baseline to an agency&apos;s. <Link href="/catalog">Catalog</Link></div></div>
      </div>
      <form className="card row" style={{ alignItems: "flex-end" }}>
        <label className="f" style={{ flex: 2 }}>Baseline A<KeyedSelect name="a" defaultValue={a}>{offered.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</KeyedSelect></label>
        <label className="f" style={{ flex: 2 }}>Baseline B<KeyedSelect name="b" defaultValue={b}>{offered.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</KeyedSelect></label>
        <button style={{ marginBottom: 10 }}>Compare</button>
      </form>
      {!sameRev && <div className="note">These baselines are for different revisions of SP 800-53 (Rev. 4 and Rev. 5), whose control IDs aren&apos;t the same controls, so nothing lines up. Compare baselines of one revision.</div>}
      <div className="grid g4">
        <Kpi l={name(a)} v={A.controls.length} h="controls and enhancements" />
        <Kpi l={name(b)} v={B.controls.length} h="controls and enhancements" />
        <Kpi l="In both" v={cmp.both} />
        <Kpi l="Different" v={cmp.onlyA.length + cmp.onlyB.length} h={`${cmp.onlyA.length} only in A, ${cmp.onlyB.length} only in B`} />
      </div>
      <div className="grid g2">
        <div className="card"><h2>Only in {name(a)} ({cmp.onlyA.length})</h2>{list(cmp.onlyA)}</div>
        <div className="card"><h2>Only in {name(b)} ({cmp.onlyB.length})</h2>{list(cmp.onlyB)}</div>
      </div>
    </>
  );
}
