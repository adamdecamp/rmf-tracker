import { enabledTargets, linksFor, KIND_LABEL, type Link as CollabLink, type Target } from "@/lib/collab";
import { networkMode } from "@/lib/network";
import { sendToCollab, refreshCollab, unlinkCollab } from "@/app/actions";
import { Back, Chip, Hidden, fmtDate } from "@/components/ui";

const TONE: Record<string, string> = { open: "info", in_progress: "warn", done: "ok", cancelled: "" };
const APPROVAL_TONE: Record<string, string> = { approved: "ok", rejected: "bad", requested: "warn" };

/**
 * Tickets in Jira or ServiceNow for a POA&M item or a change request: their last-read status, and buttons to open one
 * in each connection that takes this kind of record, and to read their status again. Closing a ticket never closes the
 * RAMP record: closure stays with RAMP's own approval flow.
 */
export async function CollabLinks({ systemId, recordType, recordId, back, canPush }: { systemId: number; recordType: "poam" | "change"; recordId: number; back: string; canPush: boolean }) {
  const links = (await linksFor(recordType, recordId)).filter((l) => l.system_id === systemId);
  const takes = (t: Target) => (recordType === "change" ? t.kind === "servicenow" && t.config.changes === "1" : true);
  const offered = networkMode() === "connected" ? [...await enabledTargets("jira"), ...await enabledTargets("servicenow")].filter(takes).filter((t) => !links.some((l) => l.target_id === t.id)) : [];
  if (!links.length && !offered.length) return null;
  const what = recordType === "change" ? "change request" : "POA&M item";
  return (
    <div className="card">
      <h2>Tickets</h2>
      {links.map((l: CollabLink) => (
        <div key={l.id} className="small" style={{ marginBottom: 6 }}>
          {l.ext_url ? <a href={l.ext_url} target="_blank" rel="noreferrer noopener">{l.ext_key}</a> : <b>{l.ext_key}</b>} <span className="mut">in {l.target}</span>{" "}
          <Chip v={l.ext_status ?? "Unknown"} tone={TONE[l.ext_state ?? ""] ?? ""} />
          {l.ext_approval && <> <Chip v={`Approval: ${l.ext_approval}`} tone={APPROVAL_TONE[l.ext_approval] ?? ""} /></>}
          <div className="mut">Opened {fmtDate(l.created_at)}{l.created_by_name && ` by ${l.created_by_name}`} · {l.synced_at ? `status read ${fmtDate(l.synced_at)}` : "status not read yet"}</div>
          {l.ext_state === "done" && recordType === "poam" && <div style={{ color: "var(--warn)" }}>The ticket is done. Close the POA&amp;M item here, with its evidence, if the weakness is fixed.</div>}
          {recordType === "change" && l.ext_approval === "rejected" && <div style={{ color: "var(--bad)" }}>The change was rejected in ServiceNow.</div>}
          {canPush && <form action={unlinkCollab} style={{ display: "inline" }}><Back to={back} /><Hidden name="system_id" value={systemId} /><Hidden name="link_id" value={l.id} /><button className="sm" aria-label={`Remove the link to ${l.ext_key}`}>Unlink</button></form>}
        </div>
      ))}
      {canPush && links.length > 0 && (
        <form action={refreshCollab}><Back to={back} /><Hidden name="system_id" value={systemId} /><Hidden name="record_type" value={recordType} /><Hidden name="record_id" value={recordId} /><button className="sm">Refresh status</button></form>
      )}
      {canPush && offered.map((t) => (
        <form key={t.id} action={sendToCollab} style={{ marginTop: 6 }}>
          <Back to={back} /><Hidden name="system_id" value={systemId} /><Hidden name="record_type" value={recordType} /><Hidden name="record_id" value={recordId} /><Hidden name="target_id" value={t.id} />
          <button className="sm">Open a {t.kind === "jira" ? "Jira issue" : recordType === "change" || t.config.poamTable === "change_request" ? "ServiceNow change request" : "ServiceNow incident"} in {t.name}</button>
          <span className="small mut"> {t.config.detail === "full" ? `Sends the ${what}'s title, description and plan.` : `Sends the ${what}'s title and tracking fields only.`}</span>
        </form>
      ))}
      {!canPush && !links.length && <p className="small mut">{KIND_LABEL.jira} or ServiceNow tickets can be opened by the system&apos;s editors.</p>}
    </div>
  );
}
