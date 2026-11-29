import { rob, robGateOn } from "@/lib/access";
import { all } from "@/lib/db";
import { accessAction } from "@/app/actions";
import { Back, Hidden } from "@/components/ui";

/** Rules of behavior (PL-4) that users acknowledge when they request access. */
export function RobSettings({ back }: { back: string }) {
  const r = rob();
  const users = all<{ current: number }>("SELECT (rob_version = ?) AS current FROM users WHERE active = 1", r.version);
  const acked = users.filter((x) => x.current).length;
  return (
    <form action={accessAction} className="card" id="rob">
      <Back to={`${back}#rob`} /><Hidden name="op" value="save-rob" />
      <h2>Rules of behavior (PL-4)</h2>
      <p className="small mut" style={{ marginTop: 0 }}>
        Users acknowledge these when they request access to a system, or from their account. Any edit makes a new version (now <span className="mono">{r.version}</span>{r.changed ? `, changed ${r.changed.slice(0, 10)}` : ", the built-in text"}), and earlier acknowledgements no longer count as current.
        {" "}{acked} of {users.length} active users have acknowledged this version.
      </p>
      <label className="f"><span className="sr-only">Rules of behavior text</span><textarea name="rob_text" defaultValue={r.text} style={{ minHeight: 200 }} /></label>
      <label className="chk"><input type="checkbox" name="rob_gate" defaultChecked={robGateOn()} /> Require everyone to acknowledge the current version before using the app (at sign-in, and again after each change)</label>
      <button className="pri sm">Save rules of behavior</button>
    </form>
  );
}
