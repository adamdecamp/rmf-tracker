import { enabledModules, MODULES } from "@/lib/modules";
import { saveModules } from "@/app/actions";
import { Back } from "@/components/ui";
import { ModuleChecklist } from "@/components/ModuleChecklist";

/** Which optional modules this organization uses. */
export function ModuleSettings({ back }: { back: string }) {
  const on = enabledModules();
  return (
    <div className="card" id="modules">
      <h2>Modules</h2>
      <p className="small">Turn on the parts of RAMP your organization uses; the rest disappear from menus, system tabs, reminders and the API. The core (systems, the RMF steps, controls, POA&amp;M, risks, reviews, approvals, artifacts, reports, continuous monitoring, the portfolio report and metrics) is always on. Turning a module off keeps its data; turning it back on brings everything back. {on.size} of {MODULES.length} on.</p>
      <form action={saveModules}>
        <Back to={`${back}#modules`} />
        <ModuleChecklist on={on} />
        <button className="sm">Save modules</button>
      </form>
    </div>
  );
}
