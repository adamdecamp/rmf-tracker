import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { targets, COLLAB_KINDS, KIND_LABEL, targetUrls } from "@/lib/collab";
import { networkMode } from "@/lib/network";
import { getSetting } from "@/lib/db";
import { hostsOf } from "@/lib/hosts-core";
import { CollabTargetForm } from "@/components/CollabSettings";
import { Chip, Flash } from "@/components/ui";

export const metadata = { title: "Collaboration tools" };
export const dynamic = "force-dynamic";

const WHAT: Record<string, string> = {
  jira: "Open a Jira issue for a POA&M item and read its status back.",
  servicenow: "Open an incident or change request for a POA&M item, open change requests for RAMP changes, and read back state and approval.",
  teams: "Post notices to a channel when a review, closure or change needs someone.",
  sharepoint: "Import evidence files from a site's library, and store copies of artifacts there.",
};

export default async function Collaboration({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const list = await targets();
  const allowed = (getSetting("allowed_hosts") ?? "").split(/[\s,]+/).filter(Boolean);
  const missing = (t: (typeof list)[number]) => hostsOf(targetUrls(t.kind, t.config, t.kind === "teams" ? process.env[t.config.webhookEnv ?? ""] : undefined)).filter((h) => !allowed.includes(h));
  return (
    <>
      <div className="head"><div><h1>Collaboration tools</h1><div className="sub">Jira, ServiceNow, Microsoft Teams and SharePoint or OneDrive, including their government clouds. Each connection starts turned off, runs only in connected mode to hosts on the allow list, keeps its secrets in server environment variables, and writes every push to the audit log. See docs/COLLABORATION.md.</div></div></div>
      <Flash sp={sp} />
      {networkMode() !== "connected" && <p className="note small">Air-gapped mode is on, so these connections don&apos;t run. Change it under <Link href="/admin/settings">Settings &amp; data</Link>.</p>}
      <p className="small mut">Built from each vendor&apos;s published API documentation and tested against recorded replies, not against a live Jira, ServiceNow, Teams or SharePoint. Test each connection before turning it on for everyone.</p>
      {COLLAB_KINDS.map((k) => (
        <section key={k} style={{ marginBottom: 18 }}>
          <h2>{KIND_LABEL[k]}</h2>
          <p className="small">{WHAT[k]}</p>
          {list.filter((t) => t.kind === k).map((t) => (
            <div key={t.id}>
              {missing(t).length > 0 && <p className="small" style={{ color: "var(--warn)" }}><Chip v="Host not allowed" tone="warn" /> Add {missing(t).join(", ")} to the allowed outbound hosts in <Link href="/admin/settings">Settings &amp; data</Link>.</p>}
              <CollabTargetForm kind={k} t={t} />
            </div>
          ))}
          <details><summary className="small">Add a {KIND_LABEL[k]} connection</summary><CollabTargetForm kind={k} /></details>
        </section>
      ))}
    </>
  );
}
