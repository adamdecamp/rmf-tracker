import { setTaskStatus } from "@/app/actions";
import { TASKS, TASK_STATUSES, type StepId } from "@/lib/rmf";
import { taskStatuses } from "@/lib/systems";
import { Back, Chip, Hidden, KeyedSelect } from "./ui";

export function TaskList({ systemId, step, back, canEdit }: { systemId: number; step: StepId; back: string; canEdit: boolean }) {
  const st = taskStatuses(systemId);
  const tasks = TASKS.filter((t) => t.step === step && t.level === "system");
  return (
    <div className="card tight">
      <h2>SP 800-37 Rev. 2 tasks</h2>
      <table>
        <thead><tr><th scope="col">Task</th><th scope="col">Outcome</th><th scope="col">Primary responsibility</th><th scope="col">Status</th></tr></thead>
        <tbody>{tasks.map((t) => {
          const cur = st.get(t.id);
          return (
            <tr key={t.id}>
              <td className="nowrap"><b className="mono">{t.id}</b> {t.title}{t.optional && <span className="mut small"> (optional)</span>}</td>
              <td className="small">{t.outcome}{cur?.notes && <div className="mut">Note: {cur.notes}</div>}</td>
              <td className="small mut">{t.roles}</td>
              <td className="nowrap">
                {canEdit ? (
                  <form action={setTaskStatus} className="actions">
                    <Back to={back} /><Hidden name="system_id" value={systemId} /><Hidden name="task_id" value={t.id} />
                    <KeyedSelect name="status" aria-label={`Status of task ${t.id}`} defaultValue={cur?.status ?? "Not Started"} style={{ width: 130 }}>{TASK_STATUSES.map((s) => <option key={s}>{s}</option>)}</KeyedSelect>
                    <button className="sm">Set</button>
                  </form>
                ) : <Chip v={cur?.status ?? "Not Started"} />}
                {cur?.updated_at && <div className="small mut">{cur.updated_at.slice(0, 10)}</div>}
              </td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}
