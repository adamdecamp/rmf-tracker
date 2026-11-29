import { acknowledgeRobAction } from "@/app/actions";
import { Back, Hidden } from "@/components/ui";

/** Shown in place of every page until the user acknowledges the rules of behavior in force (PL-4). */
export function RobGate({ text, version, changed }: { text: string; version: string; changed: boolean }) {
  return (
    <form action={acknowledgeRobAction} className="card" style={{ maxWidth: 820 }}>
                <Back to="/" /><Hidden name="rob_version" value={version} />
      <h1 style={{ marginTop: 0 }}>Rules of behavior</h1>
      <p className="small">{changed ? "The rules of behavior have changed since you last acknowledged them." : "Before you use the RMF Tracker, read and acknowledge its rules of behavior."} Your acknowledgement is recorded in the audit log.</p>
      <pre className="small" tabIndex={0} aria-label="Rules of behavior text" style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", background: "var(--line2)", padding: 12, borderRadius: 6, maxHeight: 420, overflow: "auto" }}>{text}</pre>
      <label className="chk"><input type="checkbox" name="confirm" required /> I have read and will follow these rules of behavior (version {version}).</label>
      <button className="pri">Acknowledge and continue</button>
    </form>
  );
}
