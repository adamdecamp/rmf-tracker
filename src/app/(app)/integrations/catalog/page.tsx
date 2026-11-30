import { requireUser } from "@/lib/auth";
import { CATALOG, CATEGORIES, STATUS_LABEL, bestStatus, matrix, type PathStatus } from "@/lib/integ-catalog-core";
import { Chip, Kpi, KeyedSelect } from "@/components/ui";
import { IntegNav } from "@/components/IntegNav";

export const metadata = { title: "Integration catalog" };
const TONE: Record<PathStatus, string> = { verified: "ok", awaiting: "info", file: "", planned: "warn" };

export default async function Catalog({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  const only = (["verified", "awaiting", "file", "planned"] as const).find((s) => s === sp.status);
  const m = matrix();
  return (
    <>
      <IntegNav on="/catalog" sub="Every product the integration layer is meant to cover, how it connects, and the honest status of each path" />
      <div className="grid g4">
        <Kpi l={STATUS_LABEL.verified} v={m.verified} h="Tested with sanitized representative data" />
        <Kpi l={STATUS_LABEL.awaiting} v={m.awaiting} h="Built from vendor documentation; not yet run against a live product" />
        <Kpi l={STATUS_LABEL.file} v={m.file} h="Generic format, analyst entry or evidence reference" />
        <Kpi l={STATUS_LABEL.planned} v={m.planned} h={`of ${m.total} products`} />
      </div>
      <form method="get" className="card actions noprint">
        <label className="small">Show <KeyedSelect name="status" defaultValue={only ?? ""}><option value="">All products</option>{(["verified", "awaiting", "file", "planned"] as const).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</KeyedSelect></label>
        <button className="sm">Show</button>
      </form>
      <p className="small mut">Nothing here is shown as a live connection unless a configured connector has synced successfully; see the Overview for connector health. Sample data in the test suite is synthetic.
        A product without a dedicated path can still come in through the mapped CSV/JSON connector if it can export its findings or alerts as CSV or JSON: the columns are mapped once on the connector.</p>
      {CATEGORIES.map((cat) => {
        const items = CATALOG.filter((p) => p.category === cat && (!only || bestStatus(p) === only));
        if (!items.length) return null;
        return (
          <section key={cat} className="card tight" aria-labelledby={`c-${cat}`}>
            <h2 id={`c-${cat}`} style={{ padding: "10px 12px 0" }}>{cat}</h2>
            <table className="small">
              <thead><tr><th scope="col" style={{ width: 220 }}>Product</th><th scope="col" style={{ width: 200 }}>Best available</th><th scope="col">Paths</th></tr></thead>
              <tbody>{items.map((p) => (
                <tr key={p.key}>
                  <td><b>{p.name}</b>{p.family && <div className="mut">Source family: {p.family}</div>}</td>
                  <td><Chip v={STATUS_LABEL[bestStatus(p)]} tone={TONE[bestStatus(p)]} /></td>
                  <td>{p.paths.map((x, i) => <div key={i} style={{ marginBottom: 4 }}><b>{x.method}</b>: {STATUS_LABEL[x.status].toLowerCase()}{x.note && <span className="mut">. {x.note}</span>}</div>)}{p.note && <div className="mut">{p.note}</div>}</td>
                </tr>
              ))}</tbody>
            </table>
          </section>
        );
      })}
    </>
  );
}
