import Link from "next/link";
import { directiveAction } from "@/app/actions";
import { KINDS, type Directive } from "@/lib/directives-core";
import { Back, Field, Hidden, KeyedSelect } from "@/components/ui";

/** Record or edit a security directive (SI-5). Key it by the directive's id where it is used. */
export function DirectiveForm({ d, back, prefill }: { d?: Directive; back: string; prefill?: { pkg_query?: string; pkg_versions?: string } }) {
  return (
    <form action={directiveAction} className="card">
      <Back to={back} /><Hidden name="op" value="save" />{d && <Hidden name="directive_id" value={d.id} />}
      <h2>{d ? `Edit ${d.number}` : "Record a directive"}</h2>
      <p className="small mut" style={{ marginTop: 0 }}>
        Record only what this instance may hold. For an order above its handling level, record the number, the dates and an unclassified summary, and keep the order itself where it is approved to be stored.
      </p>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Number"><input name="number" required maxLength={100} defaultValue={d?.number} placeholder="TASKORD 26-0042" /></Field>
        <Field label="Kind"><KeyedSelect name="kind" defaultValue={d?.kind ?? "TASKORD"}>{KINDS.map((k) => <option key={k}>{k}</option>)}</KeyedSelect></Field>
        <Field label="Issued by"><input name="issuer" maxLength={200} defaultValue={d?.issuer} placeholder="JFHQ-DODIN, CISA, the component CIO" /></Field>
      </div>
      <Field label="Title"><input name="title" required maxLength={300} defaultValue={d?.title} /></Field>
      <div className="grid g4" style={{ gap: 10 }}>
        <Field label="Issued"><input type="date" name="issued_on" defaultValue={d?.issued_on ?? ""} /></Field>
        <Field label="Acknowledge by"><input type="date" name="ack_due" defaultValue={d?.ack_due ?? ""} /></Field>
        <Field label="Comply by"><input type="date" name="comply_due" defaultValue={d?.comply_due ?? ""} /></Field>
        <Field label="Report compliance by"><input type="date" name="report_due" defaultValue={d?.report_due ?? ""} /></Field>
      </div>
      <Field label="Required actions" hint="What each system must do, in summary"><textarea name="actions" rows={4} maxLength={8000} defaultValue={d?.actions} /></Field>
      <div className="grid g2" style={{ gap: 10 }}>
        <Field label="Where the order is kept" hint="Its location or reference, not its contents"><input name="reference" maxLength={500} defaultValue={d?.reference} /></Field>
        <Field label="Related controls" hint="Such as SI-2, CM-6. The first one is used for POA&M items, or SI-5 if none is given."><input name="controls" maxLength={300} defaultValue={d?.controls} /></Field>
      </div>
      <h3>Finding the systems affected (optional)</h3>
      <div className="grid g2" style={{ gap: 10 }}>
        <Field label="Package" hint="A name, package URL or CPE, looked for in SBOMs and software inventories"><input name="pkg_query" maxLength={500} defaultValue={d?.pkg_query ?? prefill?.pkg_query} spellCheck={false} autoComplete="off" /></Field>
        <Field label="Affected versions" hint="Such as >=2.0-beta9 <2.15.0, or before 2.17.1"><input name="pkg_versions" maxLength={500} defaultValue={d?.pkg_versions ?? prefill?.pkg_versions} spellCheck={false} autoComplete="off" /></Field>
      </div>
      <div className="actions"><button className="pri">{d ? "Save" : "Record"}</button><Link className="btn" href={back}>Cancel</Link></div>
    </form>
  );
}
