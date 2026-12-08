import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { previewDigests, smtpConfig } from "@/lib/reminders";
import { digestTip, digestOrder } from "@/lib/reminder-core";
import { runRemindersNow } from "@/app/actions";
import { Back, Flash, Kpi } from "@/components/ui";

export const metadata = { title: "Reminder preview" };
export const dynamic = "force-dynamic";

/** Recipients listed unless all are asked for. */
const SHOW = 100;

export default async function ReminderPreview({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const back = "/admin/reminders";
  const smtp = smtpConfig(), ready = !!smtp.host && !!smtp.from;
  const digests = previewDigests();
  const items = digests.reduce((n, d) => n + d.items.length, 0), overdue = digests.reduce((n, d) => n + d.items.filter((i) => i.urgency === "Overdue").length, 0);
  // Most overdue first; a large organization's thousands of recipients are listed only on request.
  const late = (d: (typeof digests)[number]) => d.items.filter((i) => i.urgency === "Overdue").length;
  const sorted = [...digests].sort(digestOrder);
  const all = sp.all === "1", shown = all ? sorted : sorted.slice(0, SHOW);
  return (
    <>
      <div className="head"><div><h1>Reminder preview</h1><div className="sub">Who would get an email digest if reminders ran now, and what it would hold: the items on the systems where each user holds a role. Users without an email address, or who turned reminders off, are left out. <Link href="/admin/settings">Reminder settings</Link></div></div></div>
      <Flash sp={sp} />
      <div className="grid g3">
        <Kpi l="Users who would get a digest" v={digests.length} />
        <Kpi l="Items" v={items} />
        <Kpi l="Overdue items" v={overdue} />
      </div>
      <div className="card">
        <form action={runRemindersNow} className="actions" style={{ marginBottom: 10 }}>
          <Back to={back} />
          <button className="pri" disabled={!ready || !digests.length}>Send reminders now ({digests.length} user{digests.length === 1 ? "" : "s"})</button>
          {!ready && <span className="small mut">Set the SMTP server and From address in <Link href="/admin/settings">settings</Link> to send.</span>}
        </form>
        {digests.length ? (
          <div className="tx"><table className="small">
            <thead><tr><th scope="col">User</th><th scope="col">Email</th><th scope="col" className="num">Items</th><th scope="col" className="num">Overdue</th></tr></thead>
            <tbody>{shown.map((d) => {
              const n = late(d);
              return (
                <tr key={d.user_id}>
                  <td>{d.name}</td><td className="mut">{d.email}</td>
                  {/* At most ten items in the tooltip: a user with hundreds would otherwise put all of them in the page. */}
                  <td className="num" title={digestTip(d.items)}>{d.items.length}</td>
                  <td className="num">{n ? <b style={{ color: "var(--bad)" }}>{n}</b> : 0}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        ) : null}
        {digests.length > SHOW && (all ? <p className="small"><Link href="/admin/reminders">Show the {SHOW} with the most overdue items</Link></p> : <p className="small mut">The {SHOW} users with the most overdue items, of {digests.length}. <Link href="/admin/reminders?all=1">Show all {digests.length}</Link></p>)}
        {digests.length === 0 && <p className="small mut">No one: nothing is due, or no user with a role has an email address.</p>}
      </div>
    </>
  );
}
