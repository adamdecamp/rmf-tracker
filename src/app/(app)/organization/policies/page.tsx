import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { familyCoverage, policyDoc, policyReviews, stateOf, KINDS, STATUSES, type PolicyDoc } from "@/lib/policies";
import { policyAction } from "@/app/actions";
import { Back, Chip, Flash, Hidden, Kpi, Select, fmtDate, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Policy and procedure library" };

const COV_TONE: Record<string, string> = { Covered: "ok", "Review overdue": "bad", "Missing both": "bad", "Missing policy": "warn", "Missing procedures": "warn", "Drafts only": "warn" };
const DOC_TONE: Record<string, string> = { Current: "ok", "Review due soon": "warn", "Review overdue": "bad", Draft: "", Retired: "" };

export default async function Policies({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const admin = !!u.is_admin;
  const cov = familyCoverage();
  const all = cov.flatMap((c) => c.docs);
  const states = all.map((d) => ({ d, s: stateOf(d) }));
  const cur = sp.d ? policyDoc(Number(sp.d)) : null;
  const fresh = !cur && sp.new !== undefined;
  const reviews = cur ? policyReviews(cur.id) : [];
  const back = cur ? `/organization/policies?d=${cur.id}#doc` : fresh ? `/organization/policies?new=${encodeURIComponent(sp.new ?? "")}#doc` : "/organization/policies";
  const curState = cur ? stateOf(cur) : null;
  const famTitle = (id: string) => cov.find((c) => c.family === id)?.title ?? id.toUpperCase();
  const DocLink = ({ d }: { d: PolicyDoc }) => { const st = stateOf(d); return <div><Link href={`/organization/policies?d=${d.id}#doc`}>{d.title}</Link>{d.version && <span className="mut"> v{d.version}</span>} <Chip v={st.state} tone={DOC_TONE[st.state]} /></div>; };
  const editing: Partial<PolicyDoc> = cur ?? { family: sp.new || "", kind: "Policy", status: "Draft", review_months: 12 };
  return (
    <>
      <div className="head">
        <div><h1>Policy and procedure library</h1><div className="sub">The organization documents behind each family&apos;s -1 control (AC-1, AT-1, …): approved, owned and reviewed on a cycle</div></div>
        {admin && <Link className="btn pri" href="/organization/policies?new=#doc">Add document</Link>}
      </div>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Families covered" v={`${cov.filter((c) => c.state === "Covered").length}/${cov.length}`} h="Approved policy and procedures, in date" />
        <Kpi l="Reviews overdue" v={states.filter((x) => x.s.state === "Review overdue").length} h="Approved documents past their review date" />
        <Kpi l="Reviews due soon" v={states.filter((x) => x.s.state === "Review due soon").length} h="Within 60 days" />
        <Kpi l="Documents" v={all.filter((d) => d.status !== "Retired").length} h={`${all.filter((d) => d.status === "Draft").length} draft · ${all.filter((d) => d.status === "Retired").length} retired`} />
      </div>

      {(cur || (fresh && admin)) && (
        <div className="grid g-21" id="doc">
          <form action={policyAction} className="card" key={cur ? `doc-${cur.id}-${cur.updated_at}` : `new-${sp.new ?? ""}`}>
            <Back to={back} /><Hidden name="op" value="save" />{cur && <Hidden name="doc_id" value={cur.id} />}
            <h2>{cur ? <>{cur.title} {curState && <Chip v={curState.state} tone={DOC_TONE[curState.state]} />}</> : "New document"}</h2>
            {cur && <p className="small mut" style={{ marginTop: 0 }}>{famTitle(cur.family)} · last changed {fmtDate(cur.updated_at)}{cur.updater && ` by ${cur.updater}`}{curState?.next && <> · next review <b>{curState.next}</b></>} <Link href="/organization/policies">Close</Link></p>}
            <fieldset disabled={!admin} style={{ border: 0, padding: 0, margin: 0 }}>
              <div className="row">
                <label className="f">Control family<KeyedSelect name="family" required defaultValue={editing.family ?? ""}><option value="" disabled>Choose…</option>{cov.map((c) => <option key={c.family} value={c.family}>{c.family.toUpperCase()} — {c.title}</option>)}</KeyedSelect></label>
                <label className="f">Type<Select name="kind" required value={editing.kind} options={KINDS} /></label>
                <label className="f">Status<Select name="status" required value={editing.status} options={STATUSES} /></label>
              </div>
              <label className="f">Title<input name="title" required defaultValue={editing.title ?? ""} placeholder="e.g. Access Control Policy" /></label>
              <div className="row">
                <label className="f">Owner<input name="owner" defaultValue={editing.owner ?? ""} placeholder="Official or office responsible" /></label>
                <label className="f">Version<input name="version" defaultValue={editing.version ?? ""} /></label>
                <label className="f">Approved by<input name="approved_by" defaultValue={editing.approved_by ?? ""} placeholder="Name and title" /></label>
              </div>
              <div className="row">
                <label className="f">Approved<input type="date" name="approved_date" defaultValue={editing.approved_date ?? ""} /></label>
                <label className="f">Last review<input type="date" name="last_review" defaultValue={editing.last_review ?? ""} /></label>
                <label className="f">Review every (months)<input type="number" name="review_months" min={1} max={60} required defaultValue={editing.review_months ?? 12} /></label>
              </div>
              <label className="f">Where the official copy lives<input name="location" defaultValue={editing.location ?? ""} placeholder="Records system, SharePoint path or directive number" /></label>
              <label className="f">Notes<textarea name="notes" defaultValue={editing.notes ?? ""} style={{ minHeight: 50 }} /></label>
              <label className="f">{cur?.filename ? "Replace the file" : "Attach the document"}<input type="file" name="file" /></label>
            </fieldset>
            {cur?.filename && <p className="small"><a href={`/api/policies/${cur.id}`}>{cur.filename}</a> <span className="mut mono" title={cur.sha256 ?? ""}>{cur.sha256?.slice(0, 12)}…</span></p>}
            {admin && <div className="actions"><button className="pri">{cur ? "Save document" : "Add document"}</button>{!cur && <Link className="btn" href="/organization/policies">Cancel</Link>}</div>}
          </form>
          {cur && (
            <div>
              {admin && cur.status === "Approved" && (
                <form action={policyAction} className="card">
                  <Back to={back} /><Hidden name="op" value="review" /><Hidden name="doc_id" value={cur.id} />
                  <h2>Record a review</h2>
                  <p className="small mut" style={{ marginTop: 0 }}>The -1 controls require reviewing and updating the policy and procedures on a set cycle and after significant events.</p>
                  <div className="row">
                    <label className="f">Reviewed on<input type="date" name="reviewed_on" required defaultValue={new Date().toISOString().slice(0, 10)} /></label>
                    <label className="f">Outcome<Select name="outcome" required value="No changes" options={["No changes", "Updated"]} /></label>
                    <label className="f">New version<input name="version" placeholder="If updated" /></label>
                  </div>
                  <label className="f">Note<input name="note" placeholder="What was checked or changed" /></label>
                  <button className="pri sm">Record review</button>
                </form>
              )}
              <div className="card">
                <h2>Review history</h2>
                {reviews.map((r) => <div key={r.id} className="small" style={{ marginBottom: 6 }}><b>{r.reviewed_on}</b> {r.outcome}{r.version && ` (v${r.version})`}{r.reviewer && <span className="mut"> by {r.reviewer}</span>}{r.note && <div className="mut">{r.note}</div>}</div>)}
                {!reviews.length && <p className="small mut">No reviews recorded{cur.approved_date ? `; approved ${cur.approved_date}` : ""}.</p>}
              </div>
              {admin && cur.status === "Draft" && (
                <form action={policyAction} className="card">
                  <Back to={back} /><Hidden name="op" value="delete" /><Hidden name="doc_id" value={cur.id} />
                  <button className="danger sm">Delete draft</button>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      <div className="card tight">
        <table>
          <thead><tr><th scope="col">Family</th><th scope="col">Policy</th><th scope="col">Procedures</th><th scope="col">Coverage</th>{admin && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
          <tbody>{cov.map((c) => (
            <tr key={c.family}>
              <td className="nowrap"><b className="mono">{c.family.toUpperCase()}-1</b> <span className="small">{c.title}</span></td>
              <td className="small">{c.policy.length ? c.policy.map((d) => <DocLink key={d.id} d={d} />) : <span className="mut">—</span>}</td>
              <td className="small">{c.procedure.filter((d) => d.kind === "Procedure").map((d) => <DocLink key={d.id} d={d} />)}{c.procedure.some((d) => d.kind !== "Procedure") && <span className="mut">Combined with the policy</span>}{!c.procedure.length && <span className="mut">—</span>}</td>
              <td><Chip v={c.state} tone={COV_TONE[c.state]} /></td>
              {admin && <td><Link className="btn sm" href={`/organization/policies?new=${c.family}#doc`} aria-label={`Add a document for ${c.title}`}>Add</Link></td>}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}
