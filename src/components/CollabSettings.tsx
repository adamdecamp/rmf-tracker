import { saveCollabTarget, deleteCollabTarget, testCollabTarget } from "@/app/actions";
import { KIND_LABEL, TEAMS_EVENTS, TEAMS_EVENT_LABEL, teamsEvents, type CollabKind, type CollabConfig } from "@/lib/collab-core";
import type { Target } from "@/lib/collab";
import { Back, Chip, Hidden, KeyedSelect } from "@/components/ui";

const back = "/admin/collaboration";

const Text = ({ c, k, label, ph, req }: { c: CollabConfig; k: string; label: string; ph?: string; req?: boolean }) => (
  <label className="f">{label}<input name={`cfg_${k}`} defaultValue={c[k] ?? ""} placeholder={ph} required={req} /></label>
);
const Pick = ({ c, k, label, opts, def }: { c: CollabConfig; k: string; label: string; opts: [string, string][]; def: string }) => (
  <label className="f">{label}<KeyedSelect name={`cfg_${k}`} defaultValue={c[k] || def}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</KeyedSelect></label>
);
const Tick = ({ c, k, label }: { c: CollabConfig; k: string; label: string }) => (
  <label className="chk"><input type="checkbox" name={`cfg_${k}`} value="1" defaultChecked={c[k] === "1"} /> <span>{label}</span></label>
);
const Detail = ({ c, what }: { c: CollabConfig; what: string }) => (
  <Pick c={c} k="detail" label={`What a ${what} carries out of RAMP`} def="summary" opts={[["summary", "Title and tracking fields only (recommended)"], ["full", "Also descriptions and plans"]]} />
);

function Fields({ kind, c }: { kind: CollabKind; c: CollabConfig }) {
  if (kind === "jira") return (
    <>
      <div className="row">
        <Pick c={c} k="deployment" label="Deployment" def="datacenter" opts={[["datacenter", "Jira Data Center or Server (personal access token)"], ["cloud", "Jira Cloud, including Atlassian Government Cloud (email and API token)"]]} />
        <Text c={c} k="baseUrl" label="Base URL" ph="https://jira.example.mil" req />
      </div>
      <div className="row">
        <Text c={c} k="email" label="Account email (Cloud only)" ph="ramp-bot@example.gov" />
        <Text c={c} k="tokenEnv" label="Token environment variable" ph="RMF_INTEG_JIRA_TOKEN" req />
      </div>
      <div className="row">
        <Text c={c} k="project" label="Project key" ph="SEC" req />
        <Text c={c} k="issueType" label="Issue type" ph="Task" />
        <Text c={c} k="labels" label="Labels (optional)" ph="ramp, poam" />
      </div>
      <Tick c={c} k="dueDate" label="Set the issue's due date from the scheduled completion (the project's create screen must have Due date)" />
      <Detail c={c} what="ticket" />
    </>
  );
  if (kind === "servicenow") return (
    <>
      <div className="row">
        <Text c={c} k="instance" label="Instance URL" ph="https://agency.servicenowservices.com" req />
        <Pick c={c} k="authMode" label="Sign-in" def="basic" opts={[["basic", "User name and password (basic)"], ["bearer", "OAuth access token"]]} />
      </div>
      <div className="row">
        <Text c={c} k="username" label="User name (basic)" ph="ramp.integration" />
        <Text c={c} k="passwordEnv" label="Password environment variable (basic)" ph="RMF_INTEG_SN_PASSWORD" />
        <Text c={c} k="tokenEnv" label="Token environment variable (OAuth)" ph="RMF_INTEG_SN_TOKEN" />
      </div>
      <div className="row">
        <Pick c={c} k="poamTable" label="POA&M items become" def="incident" opts={[["incident", "Incidents"], ["change_request", "Change requests"]]} />
        <Text c={c} k="assignmentGroup" label="Assignment group (optional, display name)" ph="Information Security" />
        <Text c={c} k="category" label="Category (optional)" />
      </div>
      <Tick c={c} k="changes" label="Also open ServiceNow change requests for RAMP change requests (CM-3), and read back their approval" />
      <Detail c={c} what="ticket" />
    </>
  );
  if (kind === "teams") {
    const on = teamsEvents(c);
    return (
      <>
        <div className="row">
          <Pick c={c} k="cloud" label="Microsoft 365 cloud" def="commercial" opts={[["commercial", "Commercial (Workflows webhook)"], ["gcc", "GCC (Workflows webhook)"], ["gcchigh", "GCC High (incoming webhook)"], ["dod", "DoD (not supported: bots only)"]]} />
          <Text c={c} k="webhookEnv" label="Webhook URL environment variable" ph="RMF_INTEG_TEAMS_ISSO" req />
        </div>
        <fieldset style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "8px 12px", marginBottom: 10 }}>
          <legend className="small" style={{ fontWeight: 700 }}>Post when</legend>
          {TEAMS_EVENTS.map((e) => <label key={e} className="chk"><input type="checkbox" name="cfg_events" value={e} defaultChecked={on.includes(e)} /> <span>{TEAMS_EVENT_LABEL[e]}</span></label>)}
        </fieldset>
        <Detail c={c} what="message" />
      </>
    );
  }
  return (
    <>
      <div className="row">
        <Pick c={c} k="cloud" label="Microsoft 365 cloud" def="commercial" opts={[["commercial", "Commercial or GCC (graph.microsoft.com)"], ["usgov", "GCC High (graph.microsoft.us)"], ["dod", "DoD (dod-graph.microsoft.us)"]]} />
        <Text c={c} k="scope" label="Token scope (GCC High and DoD)" ph="https://graph.microsoft.us/.default" />
      </div>
      <div className="row">
        <Text c={c} k="tenantId" label="Tenant ID" req />
        <Text c={c} k="clientId" label="Client (application) ID" req />
        <Text c={c} k="secretEnv" label="Client secret environment variable" ph="RMF_INTEG_SP_SECRET" req />
      </div>
      <div className="row">
        <Text c={c} k="siteUrl" label="Site URL" ph="https://agency.sharepoint.us/sites/ISSO" req />
        <Text c={c} k="library" label="Library" ph="Documents" />
        <Text c={c} k="folder" label="Folder in the library (optional)" ph="RAMP/Evidence" />
      </div>
      <Tick c={c} k="allowUpload" label="Let editors store copies of artifacts in this folder (a sub-folder per system; never overwrites)" />
    </>
  );
}

/** One connection's settings form, or a new one of a kind. */
export function CollabTargetForm({ kind, t }: { kind: CollabKind; t?: Target }) {
  const c = t?.config ?? {};
  return (
    <div className="card" id={t ? `t-${t.id}` : `new-${kind}`}>
      <h2>{t ? <>{t.name} <Chip v={t.enabled ? "On" : "Off"} tone={t.enabled ? "ok" : ""} /></> : `Add ${KIND_LABEL[kind]}`}</h2>
      {t?.last_result && <p className="small" style={{ color: t.last_result.startsWith("Failed") ? "var(--bad)" : undefined }}>Last result{t.last_test_at ? ` (${t.last_test_at} UTC)` : ""}: {t.last_result}</p>}
      <form action={saveCollabTarget}>
        <Back to={back} /><Hidden name="kind" value={kind} />{t && <Hidden name="target_id" value={t.id} />}
        <label className="f">Name<input name="name" defaultValue={t?.name ?? ""} required placeholder={kind === "jira" ? "Jira (SEC project)" : kind === "servicenow" ? "ServiceNow (agency)" : kind === "teams" ? "Teams: ISSO channel" : "SharePoint: ISSO evidence"} /></label>
        <Fields kind={kind} c={c} />
        <label className="chk"><input type="checkbox" name="enabled" defaultChecked={!!t?.enabled} /> <span>Turned on (runs only in connected mode, to hosts on the allow list)</span></label>
        <div className="actions"><button className="pri sm">{t ? "Save" : "Add"}</button></div>
      </form>
      {t && (
        <div className="actions" style={{ marginTop: 6 }}>
          <form action={testCollabTarget}><Back to={back} /><Hidden name="target_id" value={t.id} /><button className="sm">{kind === "teams" ? "Send a test message" : "Test connection"}</button></form>
          <form action={deleteCollabTarget}><Back to={back} /><Hidden name="target_id" value={t.id} /><button className="sm danger">Remove</button></form>
        </div>
      )}
    </div>
  );
}
