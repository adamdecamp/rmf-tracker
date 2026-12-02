import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { directiveList, canManageDirectives, reportState, packageCandidates } from "@/lib/directives";
import { DirectiveForm } from "@/components/DirectiveForm";
import { directiveAction } from "@/app/actions";
import { Back, Hidden } from "@/components/ui";
import { Chip, Flash, Kpi } from "@/components/ui";

export const metadata = { title: "Security directives" };
export const dynamic = "force-dynamic";

export default async function Directives({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const show = sp.show === "closed" ? "closed" : sp.show === "all" ? "all" : "open";
  const every = directiveList(u, today);
  const open = every.filter((d) => d.status !== "Closed");
  const list = show === "all" ? every : show === "closed" ? every.filter((d) => d.status === "Closed") : open;
  const manage = canManageDirectives(u);
  const tot = (k: "overdue" | "notAcknowledged" | "notMet" | "dueSoon") => open.reduce((a, d) => a + d.sum[k], 0);
  // Systems the package search finds (affected, or a version to check) that aren't on the directive yet: new SBOMs can add them.
  const unassigned = new Map(open.filter((d) => d.pkg_query).map((d) => {
    const c = packageCandidates(u, d), on = new Set(d.rows.map((r) => r.system_id));
    return [d.id, c ? [...new Set([...c.affected, ...c.unknown])].filter((s) => !on.has(s)).length : 0] as const;
  }));
  const reportsLate = open.filter((d) => reportState(d, today)?.state === "Overdue").length;
  const tab = (v: string, l: string) => <Link className={`btn sm${show === v ? " pri" : ""}`} aria-current={show === v ? "page" : undefined} href={v === "open" ? "/directives" : `/directives?show=${v}`}>{l}</Link>;
  return (
    <>
      <Flash sp={sp} />
      <div className="head">
        <div><h1>Security directives</h1><div className="sub">Orders and directives the systems must carry out, such as JFHQ-DODIN TASKORDs and FRAGORDs, CISA emergency and binding operational directives, and agency memos, with each system&apos;s response. SI-5 asks that each be carried out on time, or that the issuer be told the degree of noncompliance.</div></div>
        <div className="actions">
          {manage && <Link className="btn sm pri" href="/directives?new=1">Record a directive</Link>}
          <a className="btn sm" href="/api/directives/csv">Export (CSV)</a>
          {manage && open.length > 0 && <a className="btn sm" href="/api/directives/pass-on" title="The open directives as a file the RAMP of each organization below imports: checksummed, signed when a signing key is set, with those closed here in the last year">Pass on to organizations below</a>}
          {manage && open.length > 0 && <a className="btn sm" href="/api/directives/pass-on?as=csv" title="The same directives as a spreadsheet, for other tools">Pass on (CSV)</a>}
        </div>
      </div>
      {manage && sp.new && <DirectiveForm key={`new-${sp.pkg ?? ""}`} back="/directives" prefill={{ pkg_query: sp.pkg?.slice(0, 500), pkg_versions: sp.versions?.slice(0, 500) }} />}
      {manage && sp.new && (
        <form action={directiveAction} className="card">
          <Back to="/directives?new=1" /><Hidden name="op" value="import" />
          <h2>Import from a spreadsheet</h2>
          <p className="small mut" style={{ marginTop: 0 }}>CSV or Excel (.xlsx), such as an existing TASKORD tracker. Each row needs a <b>Number</b> and a <b>Title</b>. <b>Kind</b>, <b>Issuer</b>, <b>Issued</b>, <b>Acknowledge by</b>, <b>Comply by</b> (or <b>Suspense</b>), <b>Report by</b>, <b>Required actions</b>, <b>Reference</b> and <b>Related controls</b> are read when present, and the kind can come from the number (&ldquo;FRAGORD 26-0107&rdquo;, &ldquo;ED 24-01&rdquo;). A number already recorded is skipped. A file the organization above&apos;s RAMP passed on (.json, from its own Security directives) imports as it is: its checksum and signature are checked (with a key trusted here when signed files are required), each directive records where it came from, open ones are brought up to date, and those it closed are flagged for you to close.</p>
          <input type="file" name="file" aria-label="Directive spreadsheet (.csv or .xlsx) or passed-on file (.json)" accept=".csv,.tsv,.txt,.xlsx,.json" required style={{ marginBottom: 8 }} />
          <label className="chk small"><input type="checkbox" name="update" value="1" /> Update open directives already recorded with the file&apos;s dates and text, as when the organization above amends an order and passes it on again (a blank cell keeps what is recorded; each change is audited)</label>
          <button>Import</button>
        </form>
      )}
      <div className="grid g4">
        <Kpi l="Open directives" v={open.length} h={<>{every.length - open.length} closed{reportsLate > 0 && <span style={{ color: "var(--bad)" }}> · {reportsLate} compliance report(s) overdue</span>}</>} />
        <Kpi l="Responses overdue" v={<span style={{ color: tot("overdue") ? "var(--bad)" : undefined }}>{tot("overdue")}</span>} h={`${tot("dueSoon")} more due within a week`} />
        <Kpi l="Not acknowledged" v={<span style={{ color: tot("notAcknowledged") ? "var(--bad)" : undefined }}>{tot("notAcknowledged")}</span>} h="Past the acknowledge-by date with nothing recorded" />
        <Kpi l="Reported not met" v={tot("notMet")} h="Non-compliant, with the degree reported to the issuer" />
      </div>
      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Directives</h2>
          <nav aria-label="Which directives" className="actions">{tab("open", "Open")}{tab("closed", "Closed")}{tab("all", "All")}</nav>
        </div>
        {list.length ? (
          <div className="tw"><table>
            <thead><tr><th scope="col">Directive</th><th scope="col">Comply by</th><th scope="col">Systems</th><th scope="col">Done</th><th scope="col">Needs attention</th></tr></thead>
            <tbody>{list.map((d) => {
              const flags = [[d.sum.overdue, "overdue", "bad"], [d.sum.notAcknowledged, "not acknowledged", "bad"], [d.sum.notMet, "reported not met", "bad"], [d.sum.dueSoon, "due within a week", "warn"], [unassigned.get(d.id) ?? 0, "more system(s) match its package search", "warn"]] as const;
              return (
                <tr key={d.id}>
                  <td><Link href={`/directives/${d.id}`}><b>{d.number}</b></Link> <Chip v={d.kind} />{d.status === "Closed" && <> <Chip v="Closed" /></>}{d.status !== "Closed" && d.closed_above_at && <> <Chip v="Closed above" tone="warn" /></>}<div className="small">{d.title}</div><div className="small mut">{[d.issuer, d.issued_on && `issued ${d.issued_on}`, d.received_from && `from ${d.received_from}`].filter(Boolean).join(" · ")}</div></td>
                  <td className="small nowrap">{d.comply_due ?? "—"}{d.ack_due && <div className="mut">acknowledge by {d.ack_due}</div>}{(() => { const r = reportState(d, today); return d.report_due || d.reported_on ? <div className="mut">{d.reported_on ? `reported ${d.reported_on}` : `report by ${d.report_due}`}{r && r.state !== "Due" && <> <Chip v={r.state === "Reported" ? "Reported" : `Report ${r.state.toLowerCase()}`} tone={r.tone || "info"} /></>}</div> : null; })()}</td>
                  <td className="small">{d.sum.systems}{d.hidden ? <div className="mut">and {d.hidden} you can&apos;t see</div> : null}</td>
                  <td className="small" style={{ minWidth: 130 }}>{d.sum.pct === null ? <span className="mut">No systems yet</span> : <>{d.sum.done} of {d.sum.systems} ({d.sum.pct}%)<div className="bar" aria-hidden="true"><span className="ok" style={{ width: `${d.sum.pct}%` }} /></div></>}</td>
                  <td className="small">{flags.filter(([n]) => n > 0).map(([n, what, tone]) => <div key={what} style={{ color: `var(--${tone})` }}>{n} {what}</div>)}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        ) : <div className="empty">{show === "open" ? "No open directives." : show === "closed" ? "No closed directives." : "No directives recorded yet."}</div>}
      </div>
    </>
  );
}
