import { setTaskStatus } from "@/app/actions";
import { TASKS, TASK_STATUSES, type StepId } from "@/lib/rmf";
import { taskStatuses } from "@/lib/systems";
import { Back, Chip, Hidden, KeyedSelect } from "./ui";

export function TaskList({ systemId, step, back, canEdit }: { systemId: number; step: StepId; back: string; canEdit: boolean }) {
  const st = taskStatuses(systemId);
  const tasks = TASKS.filter((t) => t.step === step && t.level === "system");
  const rows = tasks.map((t) => {
    const cur = st.get(t.id);
    return (
      <tr key={t.id}>
        <td className="nowrap"><b className="mono">{t.id}</b> {t.title}{t.optional && <span className="mut small"> (optional)</span>}</td>
        <td className="small">{t.outcome}{cur?.notes && <div className="mut">Note: {cur.notes}</div>}</td>
        <td className="small mut">{t.roles}</td>
        <td className="nowrap">
          {canEdit ? (
            <><Hidden name="task_ids" value={t.id} />
              <KeyedSelect name={`status:${t.id}`} aria-label={`Status of task ${t.id}`} defaultValue={cur?.status ?? "Not Started"} style={{ width: 150 }}>{TASK_STATUSES.map((s) => <option key={s}>{s}</option>)}</KeyedSelect></>
          ) : <Chip v={cur?.status ?? "Not Started"} />}
          {cur?.updated_at && <div className="small mut">{cur.updated_at.slice(0, 10)}</div>}
        </td>
      </tr>
    );
  });
  const table = (
    <table>
      <thead><tr><th scope="col">Task</th><th scope="col">Outcome</th><th scope="col">Primary responsibility</th><th scope="col">Status</th></tr></thead>
      <tbody>{rows}</tbody>
    </table>
  );
  // One form and one Save for the step's tasks, rather than a select and a Set button on every row.
  return (
    <div className="card tight">
      <h2>SP 800-37 Rev. 2 tasks</h2>
      {canEdit ? (
        <form action={setTaskStatus}>
          <Back to={back} /><Hidden name="system_id" value={systemId} />
          {table}
          <div className="actions" style={{ padding: "12px 16px" }}><button>Save task status</button></div>
        </form>
      ) : table}
    </div>
  );
}
