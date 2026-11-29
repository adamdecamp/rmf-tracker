import { unitTree } from "@/lib/orgs";

import { KeyedSelect } from "./ui";
/** "Organization unit" filter (GET form). Hidden when no units exist. Extra query parameters are kept. */
export function UnitFilter({ unit, keep = {} }: { unit: number | null; keep?: Record<string, string> }) {
  const tree = unitTree();
  if (!tree.length) return null;
  return (
    <form method="get" className="actions noprint">
      {Object.entries(keep).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <KeyedSelect name="unit" aria-label="Organization unit" defaultValue={unit ?? ""}><option value="">All units</option>{tree.map((t) => <option key={t.id} value={t.id}>{"  ".repeat(t.depth)}{t.name}</option>)}</KeyedSelect>
      <button className="sm">Filter</button>
    </form>
  );
}
