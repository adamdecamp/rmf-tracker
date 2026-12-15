import { Back, Hidden } from "@/components/ui";

/** Import results or a C3PAO's findings from a spreadsheet (staff on the assessment's page, or its assessor on theirs). */
export function FwImportForm({ aid, back, action, example }: { aid: number; back: string; action: (fd: FormData) => Promise<void>; example: { id: string; nist?: string; objective?: string | undefined } }) {
  return (
    <details className="card">
      <summary>Import results or findings from a spreadsheet</summary>
      <form action={action} style={{ marginTop: 8 }}>
        <Back to={back} /><Hidden name="aid" value={aid} />
        <p className="small mut" style={{ marginTop: 0 }}>A .csv, .tsv or .xlsx with a <b>Requirement</b> column ({example.id}{example.nist && example.nist !== example.id ? ` or ${example.nist}` : ""}) and a <b>Result</b> column (MET, NOT MET or N/A), and optionally <b>Notes</b> and <b>Partially effective</b> (Yes). A C3PAO&apos;s findings workbook reads too: the requirement may be headed Security Requirement or Practice, the result Finding, Determination or Status, and the notes Assessor Comments, Rationale or Finding Description.</p>
        <p className="small mut">With an <b>Objective</b> (or Assessment Objective) column, each row records one objective&apos;s result{example.objective ? <> ({example.objective}, or its letter beside the requirement)</> : null}, and the requirement follows from its objectives. Their notes become the requirement&apos;s note, one line per objective, unless the requirement&apos;s own row has one. This assessment&apos;s Results and Objectives CSVs are in these forms, so they can be filled in offline and imported back. Blank results change nothing.</p>
        <div className="row">
          <label className="f">File<input type="file" name="file" required accept=".csv,.tsv,.txt,.xlsx" /></label>
          <label className="chk" style={{ alignSelf: "flex-end", marginBottom: 12 }}><input type="checkbox" name="check" defaultChecked /> Check only</label>
          <button className="auto" style={{ marginBottom: 10 }}>Import</button>
        </div>
      </form>
    </details>
  );
}
