import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { all } from "@/lib/db";
import { certPicture, ISSUER_TYPES, CERT_USES, CERT_STATUSES, EXPIRY_WARN_DAYS, EXPIRY_URGENT_DAYS, type CertRow } from "@/lib/certs";
import { importCertificates, importCertificateSheet, saveCertificate, deleteCertificate, retireCertificate, recheckCertificateChains } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

import { assignable, ownerChoices } from "@/lib/assign";
export const metadata = { title: "PKI certificates" };

const STATE_TONE: Record<string, string> = { OK: "ok", Expiring: "warn", Expired: "bad", Attention: "warn", Retired: "" };
const KEY_ALGS = [["rsa", "RSA"], ["ec", "Elliptic curve"], ["ed25519", "Ed25519"], ["dsa", "DSA"]] as const;

function keyText(c: CertRow) {
  const a = KEY_ALGS.find(([k]) => k === c.key_alg)?.[1] ?? c.key_alg;
  return [a, c.key_size ? `${c.key_size} bits` : "", c.curve].filter(Boolean).join(" ");
}

function CertForm({ sysId, back, c, comps, people }: { sysId: number; back: string; c?: CertRow | undefined; comps: { id: number; name: string }[]; people: { id: number; name: string }[] }) {
  const opts = (list: readonly string[]) => list.map((x) => <option key={x} value={x}>{x}</option>);
  const read = c?.source === "Uploaded";
  return (
    <form action={saveCertificate} className="card" id="cert-form" key={`cert-${c?.id ?? "new"}`}>
      <Back to={back} /><Hidden name="system_id" value={sysId} />{c && <Hidden name="certificate_id" value={c.id} />}{c && <Hidden name="seen_at" value={(c as { updated_at?: string | null }).updated_at ?? ""} />}
      <h2>{c ? `Edit ${c.name}` : "Enter a certificate by hand"}</h2>
      <div className="grid g3" style={{ gap: 10 }}>
        <Field label="Where it is used"><input name="name" required maxLength={300} defaultValue={c?.name} placeholder="Portal (external TLS)" /></Field>
        <Field label="Use"><KeyedSelect name="use" defaultValue={c?.use || "TLS server"}>{opts(CERT_USES)}</KeyedSelect></Field>
        <Field label="Status"><KeyedSelect name="status" defaultValue={c?.status ?? "In use"}>{opts(CERT_STATUSES)}</KeyedSelect></Field>
        <Field label="Issued by" hint={read ? "Read from the issuer name where it says; correct it if needed" : undefined}><KeyedSelect name="issuer_type" defaultValue={c?.issuer_type ?? ""}><option value="">Not recorded</option>{opts(ISSUER_TYPES)}</KeyedSelect></Field>
        <Field label="Component" hint="From the Inventory tab"><KeyedSelect name="component_id" defaultValue={c?.component_id ?? ""}><option value="">None</option>{comps.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</KeyedSelect></Field>
        <Field label="Owner" hint="Who renews it; gets its expiry reminders instead of the ISSM and ISSO"><KeyedSelect name="owner_id" defaultValue={c?.owner_id ?? ""}><option value="">None</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</KeyedSelect></Field>
      </div>
      {read ? (
        <>
          <p className="small mut">These were read from the uploaded file and stay as read. Upload the renewed certificate to add it, then retire this one.</p>
          <div className="tx"><table className="small"><tbody>
            {([["Subject", c?.subject], ["Issuer", c?.issuer], ["Serial number", c?.serial], ["Valid", `${c?.not_before ?? "?"} to ${c?.not_after ?? "?"}`], ["Key", [c?.key_alg, c?.key_size ? `${c.key_size} bits` : "", c?.curve].filter(Boolean).join(" ")], ["Alternative names", c?.sans], ["OCSP", c?.ocsp_status ? `${c.ocsp_status}${c.ocsp_checked ? ` on ${c.ocsp_checked.slice(0, 10)}` : ""}: ${c.ocsp_detail}` : ""], ["Chain", c?.chain_status ? `${c.chain_status}${c.chain_checked ? ` on ${c.chain_checked.slice(0, 10)}` : ""}: ${c.chain_detail}` : ""], ["SHA-256 fingerprint", c?.sha256]] as [string, string | undefined][])
              .filter(([, v]) => v).map(([k, v]) => <tr key={k}><th scope="row" style={{ width: 180 }}>{k}</th><td className="mono" style={{ wordBreak: "break-all" }}>{v}</td></tr>)}
          </tbody></table></div>
        </>
      ) : (
        <>
          <h3>The certificate</h3>
          <div className="grid g2" style={{ gap: 10 }}>
            <Field label="Subject"><input name="subject" maxLength={1000} defaultValue={c?.subject} placeholder="CN=portal.example.mil, OU=..., O=U.S. Government, C=US" /></Field>
            <Field label="Issuer"><input name="issuer" maxLength={1000} defaultValue={c?.issuer} /></Field>
          </div>
          <div className="grid g3" style={{ gap: 10 }}>
            <Field label="Valid from"><input type="date" name="not_before" defaultValue={c?.not_before ?? ""} /></Field>
            <Field label="Expires"><input type="date" name="not_after" required defaultValue={c?.not_after ?? ""} /></Field>
            <Field label="Serial number"><input name="serial" maxLength={200} defaultValue={c?.serial} /></Field>
            <Field label="Key type"><KeyedSelect name="key_alg" defaultValue={c?.key_alg ?? ""}><option value="">Not recorded</option>{KEY_ALGS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</KeyedSelect></Field>
            <Field label="Key size (bits)" hint="RSA and DSA"><input type="number" name="key_size" min={0} max={16384} defaultValue={c?.key_size ?? ""} /></Field>
            <Field label="Curve" hint="Elliptic curve keys, such as P-256"><input name="curve" maxLength={50} defaultValue={c?.curve} /></Field>
          </div>
          <Field label="Subject alternative names"><input name="sans" maxLength={2000} defaultValue={c?.sans} placeholder="DNS:portal.example.mil" /></Field>
        </>
      )}
      <Field label="Notes" hint="Such as an approved exception for a commercial issuer, or the renewal ticket"><textarea name="notes" rows={2} maxLength={4000} defaultValue={c?.notes} /></Field>
      <div className="actions"><button className="pri">{c ? "Save" : "Add"}</button>{c && <Link className="btn" href={back}>Cancel</Link>}</div>
    </form>
  );
}

export default async function Certificates({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, edit } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/crypto/certificates`;
  const { dod, rows: every, summary } = certPicture(sys.id);
  const showRetired = sp.retired === "1", retired = every.filter((r) => r.c.status === "Retired").length;
  const rows = showRetired ? every : every.filter((r) => r.c.status !== "Retired");
  const editing = sp.edit ? every.find((r) => r.c.id === Number(sp.edit))?.c : undefined;
  const comps = all<{ id: number; name: string }>("SELECT id, name FROM components WHERE system_id = ? ORDER BY name COLLATE NOCASE", sys.id);
  const people = assignable(sys.id).map((p) => ({ id: p.id, name: p.display_name }));
  return (
    <>
      <div className="head"><div><h2 className="doc-title">PKI certificates</h2><div className="sub">The certificates the system presents or relies on, and when they expire (SC-12, SC-17). <Link href={`/systems/${sys.id}/crypto`}>Cryptographic inventory</Link> · <a href={`/api/systems/${sys.id}/export/certificates.csv`}>Download CSV</a> · <Link href="/certificates">All systems</Link></div></div></div>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="In use" v={summary.inUse} />
        <Kpi l="Expired" v={summary.expired} />
        <Kpi l={`Expiring within ${EXPIRY_WARN_DAYS} days`} v={summary.expiring} />
        <Kpi l="Need attention" v={summary.attention} h="Expired, expiring, weak keys or issuer questions" />
      </div>

      {edit && !editing && (
        <form action={recheckCertificateChains} className="card tight" style={{ padding: 12 }}>
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <p className="small" style={{ margin: 0 }}>Chains and CRL revocation are checked again automatically when CRLs or the trust store change. In connected mode, the recheck and each upload also ask the certificate&apos;s OCSP responder. <button className="sm">Recheck chains now</button></p>
        </form>
      )}
      {edit && !editing && (
        <form action={importCertificates} className="card">
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <h2>Upload certificates</h2>
          <p className="small mut" style={{ marginTop: 0 }}>A PEM file (one certificate or a chain) or a DER certificate. The app reads the subject, issuer, dates, key and fingerprint, and keeps the certificate and the CA certificates uploaded with it so its chain and revocation can be checked again when CRLs or the trust store change. In a chain, the CA certificates above the end certificate aren&apos;t listed separately; a file with a private key is refused.</p>
          <div className="row">
            <label className="f">Certificate files<input type="file" name="file" multiple required accept=".pem,.crt,.cer,.der,application/x-x509-ca-cert,application/pkix-cert" /></label>
            <label className="f">Use<KeyedSelect name="use" defaultValue="TLS server">{CERT_USES.map((x) => <option key={x} value={x}>{x}</option>)}</KeyedSelect></label>
            <label className="f">Component<KeyedSelect name="component_id" defaultValue=""><option value="">None</option>{comps.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</KeyedSelect></label>
            <label className="f">Owner<KeyedSelect name="owner_id" defaultValue=""><option value="">None</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</KeyedSelect></label>
            <button className="auto sm" style={{ marginBottom: 10 }}>Upload</button>
          </div>
        </form>
      )}
      {edit && !editing && (
        <form action={importCertificateSheet} className="card tight" style={{ padding: 12 }}>
          <Back to={back} /><Hidden name="system_id" value={sys.id} />
          <div className="row">
            <label className="f">Or import a list (CSV or Excel), such as a CMDB export or this page&apos;s CSV: Where Used and Expires are required<input type="file" name="file" required accept=".csv,.tsv,.txt,.xlsx" /></label>
            <button className="auto sm" style={{ marginBottom: 10 }}>Import list</button>
          </div>
        </form>
      )}
      {edit && <CertForm sysId={sys.id} back={editing ? `${back}?edit=${editing.id}#cert-form` : back} c={editing} comps={comps} people={editing ? ownerChoices(sys.id, editing.owner_id) : people} />}
      {edit && editing && (
        <form action={deleteCertificate} className="card tight">
          <Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="certificate_id" value={editing.id} />
          <button className="sm danger">Delete this certificate</button> <span className="small mut">Retiring it keeps the record; delete only an entry made in error.</span>
        </form>
      )}

      <div className="card">
        <h2>Certificates</h2>
        <p className="small mut" style={{ marginTop: 0 }}>
          Expired certificates and those expiring within {EXPIRY_URGENT_DAYS} days go into the reminder digest: for the certificate's owner when one is named, otherwise for the ISSM, ISSO and system owner.
          {dod ? " This is a DoD system (from its registration profile), so certificates from a commercial or internal CA are flagged unless an approved exception is noted (DoDI 8520.02)." : ""}
        </p>
        {retired > 0 && <p className="small" style={{ marginTop: 0 }}>{showRetired ? <Link href={back}>Hide the {retired} retired</Link> : <Link href={`${back}?retired=1`}>Show the {retired} retired</Link>}</p>}
        {rows.length === 0 ? <p className="small mut">{retired ? "No certificates in use or planned." : "No certificates recorded."}</p> : (
          <div className="tx"><table>
            <thead><tr><th scope="col">Where used</th><th scope="col">Subject and issuer</th><th scope="col">Expires</th><th scope="col">Key</th><th scope="col">Status</th>{edit && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
            <tbody>{rows.map(({ c, k }) => (
              <tr key={c.id}>
                <td>{c.name}<div className="small mut">{[c.use, c.component_name, c.owner_name && `owner ${c.owner_name}`].filter(Boolean).join(" · ")}</div></td>
                <td className="small"><div className="mono" style={{ wordBreak: "break-all" }}>{c.subject || "Subject not recorded"}</div><div className="mut">Issued by {c.issuer_type || "?"}{c.issuer ? `: ${c.issuer}` : ""}</div></td>
                <td>{c.not_after ?? <span className="mut">Not recorded</span>}{k.daysLeft !== null && c.status !== "Retired" && <div className="small mut">{k.daysLeft < 0 ? `${-k.daysLeft} days ago` : `in ${k.daysLeft} days`}</div>}</td>
                <td className="small">{keyText(c) || <span className="mut">Not recorded</span>}</td>
                <td><Chip v={k.state} tone={STATE_TONE[k.state]} />{(k.problems.length > 0 || k.warnings.length > 0) && <ul className="small" style={{ paddingLeft: 16, margin: "4px 0 0" }}>{[...k.problems, ...k.warnings].map((x, i) => <li key={i}>{x}</li>)}</ul>}</td>
                {edit && <td><div className="actions"><Link className="btn sm" href={`${back}?edit=${c.id}#cert-form`}>Edit</Link>{c.status !== "Retired" && <form action={retireCertificate}><Back to={back} /><Hidden name="system_id" value={sys.id} /><Hidden name="certificate_id" value={c.id} /><button className="sm" aria-label={`Retire ${c.name}`}>Retire</button></form>}</div></td>}
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
