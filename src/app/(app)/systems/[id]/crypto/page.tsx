import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { vulnsByPlugin } from "@/lib/scan";
import { currentFindings, effSeverity } from "@/lib/stig";
import { cryptoPicture, cryptoWeakness, isCryptoPlugin, classify, USES, VALIDATIONS, CERT_STATUSES, STATUSES, QUANTUM, SUNSET_SOON_DAYS, type CryptoRow } from "@/lib/crypto";
import { saveCryptoItem, deleteCryptoItem, cryptoPoams, cryptoToAssessment, importCryptoCsv } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Cryptographic inventory" };

const Q_TONE: Record<string, string> = { "Quantum-vulnerable": "warn", Hybrid: "info", "Post-quantum": "ok", "No public-key": "" };
const V_TONE: Record<string, string> = { "FIPS 140-3": "ok", "FIPS 140-2": "ok", "NSA-approved": "ok", "Not validated": "bad", Unknown: "warn" };
const STATUS_TONE: Record<string, string> = { "In use": "ok", Planned: "warn", Retired: "" };

function CryptoForm({ sysId, back, c, comps }: { sysId: number; back: string; c?: CryptoRow | undefined; comps: { id: number; name: string; kind: string }[] }) {
  const opts = (list: readonly string[], blank?: string) => list.map((x) => <option key={x} value={x}>{x || blank}</option>);
  return (
    <form action={saveCryptoItem} className="card">
      <Back to={back} /><Hidden name="system_id" value={sysId} />{c && <Hidden name="crypto_id" value={c.id} />}
      <h2>{c ? `Edit ${c.name}` : "Add a cryptographic use"}</h2>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Where it is used"><input name="name" defaultValue={c?.name} required maxLength={300} placeholder="Portal TLS (external)" /></Field>
        <Field label="Use"><KeyedSelect name="use" defaultValue={c?.use ?? USES[0]}>{opts(USES)}</KeyedSelect></Field>
        <Field label="Status"><KeyedSelect name="status" defaultValue={c?.status ?? "In use"}>{opts(STATUSES)}</KeyedSelect></Field>
        <Field label="Component" hint="From the Inventory tab"><KeyedSelect name="component_id" defaultValue={c?.component_id ?? ""}><option value="">None</option>{comps.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.kind})</option>)}</KeyedSelect></Field>
        <div style={{ gridColumn: "span 2" }}><Field label="Algorithms, key sizes and protocol versions" hint="Exposure to quantum computers and legacy algorithms are read from these names"><input name="algorithms" defaultValue={c?.algorithms} maxLength={1000} placeholder="TLS 1.3: ECDHE P-384, AES-256-GCM, SHA-384; RSA-3072 certificate" /></Field></div>
      </div>
      <label className="chk"><input type="checkbox" name="protects_cui" defaultChecked={!!c?.protects_cui} /> Protects the confidentiality of CUI (SP 800-171 3.13.11 requires FIPS-validated cryptography)</label>
      <h3>Module and validation</h3>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Cryptographic module and version"><input name="module" defaultValue={c?.module} maxLength={300} placeholder="OpenSSL 3.0 FIPS provider" /></Field>
        <Field label="Vendor"><input name="vendor" defaultValue={c?.vendor} maxLength={200} /></Field>
        <Field label="Validation"><KeyedSelect name="validation" defaultValue={c?.validation || "Unknown"}>{opts(VALIDATIONS)}</KeyedSelect></Field>
        <Field label="CMVP certificate number" hint="FIPS 140-2 or 140-3 modules"><input name="cmvp_cert" defaultValue={c?.cmvp_cert} maxLength={100} /></Field>
        <Field label="Certificate status" hint="As the CMVP lists it"><KeyedSelect name="cert_status" defaultValue={c?.cert_status ?? ""}>{opts(CERT_STATUSES, "Not recorded")}</KeyedSelect></Field>
        <Field label="Validation sunset" hint="The sunset date on the certificate"><input type="date" name="sunset_date" defaultValue={c?.sunset_date ?? ""} /></Field>
      </div>
      <h3>Post-quantum migration</h3>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Exposure to quantum computers"><KeyedSelect name="quantum" defaultValue={c?.quantum ?? ""}><option value="">{c ? `Read from the algorithms (${classify(c.algorithms).quantum})` : "Read from the algorithms"}</option>{opts(QUANTUM)}</KeyedSelect></Field>
        <div style={{ gridColumn: "span 2" }}><Field label="Migration plan" hint="What replaces the quantum-vulnerable algorithms, and what that depends on"><input name="pq_plan" defaultValue={c?.pq_plan} maxLength={2000} placeholder="Hybrid ML-KEM key exchange once the load balancer firmware supports it" /></Field></div>
        <Field label="Planned migration"><input type="date" name="pq_target" defaultValue={c?.pq_target ?? ""} /></Field>
      </div>
      <Field label="Notes"><textarea name="notes" rows={2} defaultValue={c?.notes} maxLength={4000} /></Field>
      <div className="actions"><button className="pri">{c ? "Save" : "Add"}</button>{c && <Link className="btn" href={back}>Cancel</Link>}</div>
    </form>
  );
}

export default async function Crypto({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, edit, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/crypto`;
  const { list, check, summary: s, result, today, nss } = cryptoPicture(sys.id);
  const editing = edit && sp.edit ? list.find((c) => c.id === Number(sp.edit)) : undefined;
  const comps = all<{ id: number; name: string; kind: string }>("SELECT id, name, kind FROM components WHERE system_id = ? AND kind <> 'Interconnection' ORDER BY kind, name", sys.id);
  const show = sp.all === "1" ? list : list.filter((c) => c.status !== "Retired");
  const hidden = list.length - list.filter((c) => c.status !== "Retired").length;
  const actionable = list.filter((c) => cryptoWeakness(c, today)).length;
  const form = (c?: CryptoRow) => <CryptoForm key={c?.id ?? "new"} sysId={sys.id} back={back} c={c} comps={comps} />;
  // What the system's own scans and checklists say about its cryptography, to check the inventory against.
  const scanGroups = vulnsByPlugin(sys.id).filter((g) => isCryptoPlugin(g.plugin_name));
  const stigOpen = currentFindings(sys.id, { control: "sc-13", status: "Open" });
  const CAT: Record<string, string> = { high: "CAT I", medium: "CAT II", low: "CAT III" };
  return (
    <>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Cryptographic uses" v={s.total} h={`${s.inUse} in use · ${s.planned} planned · ${s.cui} protect CUI`} />
        <Kpi l="Not validated" v={<span style={{ color: s.cuiNotValidated ? "var(--bad)" : s.notValidated ? "var(--warn)" : undefined }}>{s.notValidated}</span>} h={`${s.cuiNotValidated} protecting CUI · ${s.lapsing} historical, revoked or sunsetting within ${SUNSET_SOON_DAYS} days`} />
        <Kpi l="Quantum-vulnerable" v={<span style={{ color: s.vulnerable > s.planned_pq ? "var(--warn)" : undefined }}>{s.vulnerable}</span>} h={`${s.planned_pq} with a migration plan`} />
        <Kpi l="SC-13 suggests" v={result ? <Chip v={result.result} /> : "—"} h={result ? `${s.issues} use(s) with an issue` : "Nothing in use yet"} />
      </div>

      {editing ? form(editing) : (
        <div className="grid g2">
          {edit && form()}
          <div>
            <div className="card">
              <h2>Use the inventory</h2>
              <p className="small">List every place the system uses cryptography: TLS on each interface, VPN and SSH, disk, database and backup encryption, code signing, and PKI. For each, record the algorithms, the module that implements them, and the module&apos;s CMVP certificate.</p>
              <p className="small">This page treats FIPS-validated (FIPS 140-2 or 140-3) or NSA-approved cryptography as meeting SC-13, the two kinds the control&apos;s discussion names; check the value your organization assigns. SP 800-171 Rev 2 requirement 3.13.11 requires FIPS-validated cryptography wherever it protects the confidentiality of CUI. Modules on the CMVP Historical list are not for new procurements; keeping one in use is a risk decision to record.</p>
              {nss && <p className="small"><b>National security system.</b> CNSSP 15 calls for the NSA&apos;s CNSA suite: AES-256, SHA-384, P-384, and RSA or DH of 3072 bits or more, with ML-KEM-1024 and ML-DSA-87 under CNSA 2.0. Uses that name weaker algorithms are flagged.</p>}
              <p className="small">RSA, Diffie-Hellman and elliptic-curve algorithms can be broken by a large quantum computer. NIST has standardized ML-KEM, ML-DSA and SLH-DSA (FIPS 203, 204 and 205) to replace them, and federal agencies inventory the systems that still rely on them (NSM-10, OMB M-23-02). Record a migration plan for each such use.</p>
              {result?.finding && <p className="small" style={{ whiteSpace: "pre-wrap" }}>{result.finding.slice(0, 700)}</p>}
              <div className="actions">
                {can(["SCA", "ISSM"]) && result && <form action={cryptoToAssessment}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button>Record as an SC-13 assessment</button></form>}
                {can(["SO", "ISSM", "ISSO", "CCP", "PO", "SCA"]) && actionable > 0 && <form action={cryptoPoams}><Back to={back} /><Hidden name="system_id" value={sys.id} /><button>Create POA&amp;M items ({actionable})</button></form>}
                <a className="btn" href={`/api/systems/${sys.id}/export/crypto.csv`}>Export inventory (CSV)</a>
                <Link className="btn" href={`/systems/${sys.id}/crypto/certificates`}>PKI certificates (SC-17)</Link>
              </div>
            </div>
            {edit && (
              <form action={importCryptoCsv} className="card">
                <Back to={back} /><Hidden name="system_id" value={sys.id} />
                <h2>Import a spreadsheet</h2>
                <p className="small mut" style={{ marginTop: 0 }}>CSV or Excel (.xlsx) with the columns this inventory exports. Only <b>Name</b> is required; <b>Use</b>, <b>Status</b>, <b>Protects CUI</b>, <b>Component</b>, <b>Algorithms</b>, <b>Module</b>, <b>Vendor</b>, <b>Validation</b>, <b>CMVP Certificate</b>, <b>Certificate Status</b>, <b>Validation Sunset</b>, <b>Migration Plan</b>, <b>Planned Migration</b> and <b>Notes</b> are read when present. Components are matched by name to the Inventory tab. Names already listed are skipped, so importing again is safe.</p>
                <input type="file" name="file" aria-label="Cryptographic inventory spreadsheet (.csv or .xlsx)" accept=".csv,.tsv,.txt,.xlsx" required style={{ marginBottom: 8 }} />
                <button>Import</button>
              </form>
            )}
          </div>
        </div>
      )}

      <div className="card tight">
        <div className="actions" style={{ padding: "14px 16px 0" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Inventory <span className="small mut" style={{ fontWeight: 400 }}>{show.length}</span></h2>
          {hidden > 0 && <Link className="btn sm" href={sp.all === "1" ? back : `${back}?all=1`}>{sp.all === "1" ? "Hide retired" : `Show retired (${hidden})`}</Link>}
        </div>
        <div className="tw"><table>
          <thead><tr><th scope="col">Where</th><th scope="col">Algorithms</th><th scope="col">Module</th><th scope="col">Validation</th><th scope="col">Checks</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{show.map((c) => {
            const k = check.get(c.id)!;
            return (
              <tr key={c.id} className={c.status === "Retired" ? "dim" : undefined}>
                <td className="small"><b>{c.name}</b><div className="mut">{c.use}{c.component_name ? ` · ${c.component_name}` : ""}</div>{c.protects_cui ? <Chip v="CUI" tone="info" /> : null}</td>
                <td className="small" style={{ maxWidth: 280 }}>{c.algorithms || <span className="mut">Not recorded</span>}<div><Chip v={k.quantum} tone={Q_TONE[k.quantum]} />{c.quantum && <span className="mut"> (recorded)</span>}</div>{c.pq_plan && <div className="mut">Plan: {c.pq_plan.slice(0, 120)}{c.pq_target ? `, by ${c.pq_target}` : ""}</div>}</td>
                <td className="small">{c.module || <span className="mut">—</span>}{c.vendor && <div className="mut">{c.vendor}</div>}</td>
                <td className="small"><Chip v={c.validation || "Unknown"} tone={V_TONE[c.validation || "Unknown"]} />{c.cmvp_cert && <div className="mono">CMVP {c.cmvp_cert}</div>}{c.cert_status && <div className="mut">{c.cert_status}{c.sunset_date ? `, sunset ${c.sunset_date}` : ""}</div>}{!c.cert_status && c.sunset_date && <div className="mut">sunset {c.sunset_date}</div>}</td>
                <td className="small" style={{ maxWidth: 300 }}>{k.issues.map((x, i) => <div key={i} style={{ color: "var(--bad)" }}>{x}</div>)}{k.warnings.map((x, i) => <div key={i} style={{ color: "var(--warn)" }}>{x}</div>)}{!k.issues.length && !k.warnings.length && c.status !== "Retired" && <Chip v="No issues" tone="ok" />}</td>
                <td><Chip v={c.status} tone={STATUS_TONE[c.status]} /></td>
                <td className="nowrap">{edit && <>
                  <Link className="btn sm" aria-label={`Edit ${c.name}`} href={`${back}?edit=${c.id}`}>Edit</Link>{" "}
                  {can(["SO", "ISSM", "ISSO"]) && <form action={deleteCryptoItem} style={{ display: "inline" }}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="crypto_id" value={c.id} /><button className="sm danger" aria-label={`Delete ${c.name}`}>Delete</button></form>}
                </>}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
        {!show.length && <div className="empty">No cryptographic uses recorded. Add each place the system encrypts, signs or hashes data.</div>}
      </div>

      <div className="card" id="evidence">
        <h2>What scans and STIG checklists show</h2>
        <p className="small mut" style={{ marginTop: 0 }}>Current vulnerability scan findings about SSL/TLS, SSH, ciphers, certificates and cryptographic libraries, and open STIG findings mapped to SC-13. Check the inventory against them: a host that still offers TLS 1.0 or a weak cipher should be in the inventory with a plan to fix it.</p>
        <h3>Vulnerability scans</h3>
        {scanGroups.length ? (
          <div className="tx"><table className="small">
            <thead><tr><th scope="col">Finding</th><th scope="col">Category</th><th scope="col">Hosts</th><th scope="col">Due</th></tr></thead>
            <tbody>{scanGroups.slice(0, 40).map((g) => (
              <tr key={g.plugin_id}><td>{g.plugin_name}<div className="mut mono">Plugin {g.plugin_id}</div></td><td><Chip v={CAT[g.cat] ?? g.cat} tone={g.cat === "high" ? "bad" : g.cat === "medium" ? "warn" : ""} /></td>
                <td>{g.hosts.slice(0, 5).join(", ")}{g.hosts.length > 5 ? ` and ${g.hosts.length - 5} more` : ""}</td><td className="nowrap" style={{ color: g.overdue ? "var(--bad)" : undefined }}>{g.due}{g.overdue ? " (past due)" : ""}</td></tr>
            ))}</tbody>
          </table></div>
        ) : <p className="small mut">No current scan finding is about cryptography.</p>}
        {scanGroups.length > 0 && <p className="small"><Link href={`/systems/${sys.id}/scans`}>All scan findings</Link></p>}
        <h3>STIG checklists</h3>
        {stigOpen.length ? (
          <div className="tx"><table className="small">
            <thead><tr><th scope="col">Rule</th><th scope="col">Host</th><th scope="col">Severity</th></tr></thead>
            <tbody>{stigOpen.slice(0, 40).map((f) => (
              <tr key={f.id}><td><span className="mono">{f.vuln_id}</span> {f.rule_title}<div className="mut">{f.stig_title}</div></td><td>{f.host_name}</td><td><Chip v={CAT[effSeverity(f)] ?? effSeverity(f)} tone={effSeverity(f) === "high" ? "bad" : effSeverity(f) === "medium" ? "warn" : ""} /></td></tr>
            ))}</tbody>
          </table></div>
        ) : <p className="small mut">No open STIG finding is mapped to SC-13.</p>}
        {stigOpen.length > 0 && <p className="small"><Link href={`/systems/${sys.id}/stigs`}>All STIG findings</Link></p>}
      </div>
    </>
  );
}
