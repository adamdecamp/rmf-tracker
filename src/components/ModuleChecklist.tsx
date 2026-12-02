import { MODULES, type ModuleId } from "@/lib/modules-core";

/** The optional modules as checkboxes named "module", grouped, for settings and first-time setup. */
export function ModuleChecklist({ on }: { on: Set<ModuleId> }) {
  const groups = [...new Set(MODULES.map((m) => m.group))];
  return (
    <>
      {groups.map((g) => (
        <fieldset key={g} style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "8px 14px", marginBottom: 10 }}>
          <legend className="small" style={{ fontWeight: 700 }}>{g}</legend>
          {MODULES.filter((m) => m.group === g).map((m) => (
            <label key={m.id} className="chk"><input type="checkbox" name="module" value={m.id} defaultChecked={on.has(m.id)} /> <span><b>{m.name.endsWith(".") ? m.name : `${m.name}.`}</b> <span className="small mut">{m.summary}</span></span></label>
          ))}
        </fieldset>
      ))}
    </>
  );
}
