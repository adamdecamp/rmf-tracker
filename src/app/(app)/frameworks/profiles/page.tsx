import { isOneOf } from "@/lib/guards-core";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { profiles, profileCoverage, awaitingReview, bundledProfiles, KNOWN_FAMILIES, ISSUING_ORGS, familiesByIssuer, PROFILE_KINDS, CONTENT_ORIGINS } from "@/lib/profiles";
import { profileAction } from "@/app/actions";
import { Back, Chip, Field, Flash, Hidden, Kpi, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Framework profiles" };


export default async function Profiles({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const bundle = bundledProfiles();
  const sp = await searchParams;
  const all = profiles();
  const fams = new Map<string, typeof all>();
  for (const p of all) fams.set(p.family, [...(fams.get(p.family) ?? []), p]);
  const waiting = awaitingReview().length;
  const back = "/frameworks/profiles";
  const issuer = isOneOf(ISSUING_ORGS, sp.issuer ?? "") ? sp.issuer : "";
  const known = familiesByIssuer(issuer);
  const list = issuer ? all.filter((p) => p.issuer === issuer) : all;
  return (
    <>
      <div className="head"><div><h1>Framework profiles</h1><div className="sub">Commercial and other frameworks beyond the bundled NIST SP 800-53, 800-171 and CMMC content: one entry per edition, mapped to the <Link href="/control-library">shared control library</Link>. <Link href="/frameworks/profiles/applicability">Applicability</Link>: which apply to each system. <Link href="/frameworks/profiles/crosswalks">Crosswalks</Link>: your mappings between two profiles. <Link href="/frameworks/profiles/posture">Posture</Link>: what applies and how each system stands. <Link href="/frameworks/profiles/review-rules">Review rules</Link>: whether completing an assessment needs a second person, per system.</div></div></div>
      <Flash sp={sp} />
      <div className="grid g4">
        <Kpi l="Profile editions" v={all.length} h={`${fams.size} famil${fams.size === 1 ? "y" : "ies"}`} />
        <Kpi l="Requirements" v={all.reduce((n, p) => n + p.reqs, 0)} />
        <Kpi l="Mappings awaiting review" v={waiting} h="Not counted as coverage until accepted" />
        <Kpi l="Known profiles not yet loaded" v={KNOWN_FAMILIES.filter((k) => !fams.has(k.family)).length} h="Awaiting licensed or official content" />
      </div>

      <form method="get" className="row noprint">
        <label className="f">Issued by<KeyedSelect name="issuer" defaultValue={issuer}><option value="">All issuers</option>{ISSUING_ORGS.map((o) => <option key={o}>{o}</option>)}</KeyedSelect></label>
        <button className="auto" style={{ marginBottom: 10 }}>Show</button>
      </form>

      <div className="card tight">
        <h2 style={{ padding: "12px 16px 0" }}>Loaded editions</h2>
        {list.length === 0 ? <p className="small mut" style={{ padding: "0 16px 12px" }}>{issuer && all.length ? `No loaded edition is issued by ${issuer}.` : "No profile is loaded yet."} Import an edition below from your licensed copy or the publisher's official file.</p> : (
          <div className="tw"><table>
            <thead><tr><th scope="col">Profile</th><th scope="col">Edition</th><th scope="col">Kind</th><th scope="col">Content</th><th scope="col" className="num">Requirements</th><th scope="col">Mapping coverage</th><th scope="col">Status</th></tr></thead>
            <tbody>{list.map((p) => { const c = profileCoverage(p.id); return (
              <tr key={p.id} className={p.status === "Active" ? undefined : "dim"}>
                <td><Link href={`/frameworks/profiles/${p.id}`}>{p.title}</Link><div className="small mut">{p.publisher}{p.publisher ? " · " : ""}{p.issuer && <>{p.issuer} · </>}<span className="mono">{p.family}</span></div></td>
                <td>{p.edition}{(p.effective_from || p.effective_to) && <div className="small mut">{p.effective_from ?? "…"} to {p.effective_to ?? "…"}</div>}</td>
                <td className="small">{p.kind}</td>
                <td className="small">{p.content}</td>
                <td className="num">{c.total}</td>
                <td className="small">{c.total ? `${c.full} full, ${c.partial} partial of ${c.total}` : "—"}{c.awaiting > 0 && <div className="mut">{c.awaiting} awaiting review</div>}</td>
                <td><Chip v={p.status} tone={p.status === "Active" ? "ok" : ""} />{p.last_reviewed && <div className="small mut">Reviewed {p.last_reviewed}</div>}</td>
              </tr>); })}</tbody>
          </table></div>
        )}
      </div>

      <div className="card tight">
        <h2 style={{ padding: "12px 16px 0" }}>Profiles this app is set up for</h2>
        <p className="small mut" style={{ padding: "0 16px" }}>Most of these aren't bundled: their text belongs to their publishers, so each needs your licensed copy or the publisher's official file imported. Some are bundled because their licenses allow it (NIST's and DHS's publications, U.S. Government works, and OWASP ASVS 5.0.0, CC BY-SA 4.0); an administrator loads them here, as an ordinary import. A profile shows as loaded only once an edition is imported.</p>
        <div className="tw"><table>
          <thead><tr><th scope="col">Profile</th><th scope="col">Kind</th><th scope="col">Priority</th><th scope="col">Content and license</th><th scope="col">Loaded</th></tr></thead>
          <tbody>{known.map((k) => { const eds = fams.get(k.family) ?? []; return (
            <tr key={k.family}>
              <td>{k.title}{k.revision && <> <span className="small">({k.revision})</span></>}<div className="small mut">{k.publisher} · {k.issuer} · <span className="mono">{k.family}</span></div></td>
              <td className="small">{k.kind}</td>
              <td className="small">{k.priority}</td>
              <td className="small">{k.license}{k.notes && <div className="mut">{k.notes}</div>}{k.verify && <div><Chip v="Verify" tone="warn" /> {k.verify}</div>}</td>
              <td className="small">{eds.length ? eds.map((e) => <div key={e.id}><Link href={`/frameworks/profiles/${e.id}`}>{e.edition}</Link></div>) : <Chip v="Awaiting content" tone="warn" />}
                {(() => { const b = bundle.find((x) => x.family === k.family && !eds.some((e) => e.edition === x.edition)); return b && (b.intact ? (u.is_admin ? <form action={profileAction} style={{ marginTop: 4 }}><Back to="/frameworks/profiles" /><Hidden name="op" value="load-bundled" /><Hidden name="family" value={b.family} /><Hidden name="edition" value={b.edition} /><button className="sm" aria-label={`Load bundled ${b.edition} of ${b.title}`}>Load bundled {b.edition}</button>{b.caveat && <div className="mut" style={{ marginTop: 4 }}>{b.caveat}</div>}</form> : <div className="mut">Edition {b.edition} is bundled; an administrator can load it.</div>) : <div style={{ color: "var(--bad)" }}>The bundled file for {b.edition} doesn&apos;t match its recorded hash.</div>); })()}</td>
            </tr>); })}</tbody>
        </table></div>
      </div>

      {!!u.is_admin && (
        <form action={profileAction} className="card">
          <Back to={back} /><Hidden name="op" value="import" />
          <h2>Import a profile edition</h2>
          <p className="small mut" style={{ marginTop: 0 }}>A CSV or Excel sheet with one row per requirement (columns ID, Parent, Title, Text and Type: Domain, Requirement, Control, Safeguard or Objective), or an OSCAL catalog in JSON. Each edition is kept separately; importing a new edition never changes an earlier one or its mappings.</p>
          <div className="grid g3" style={{ gap: 10 }}>
            <Field label="Family key" hint="Stable across editions, such as iso-27001"><input name="family" required maxLength={60} list="known-families" /></Field>
            <Field label="Title"><input name="title" required maxLength={200} /></Field>
            <Field label="Edition or version" hint="Such as 2022, 4.0.1, or product + benchmark version + profile"><input name="edition" required maxLength={120} /></Field>
            <Field label="Publisher"><input name="publisher" maxLength={200} /></Field>
            <Field label="Issued by" hint="Blank takes the known profile's issuer"><KeyedSelect name="issuer" defaultValue=""><option value="">Not chosen</option>{ISSUING_ORGS.map((o) => <option key={o}>{o}</option>)}</KeyedSelect></Field>
            <Field label="Kind"><KeyedSelect name="kind" defaultValue="Control framework">{PROFILE_KINDS.map((k) => <option key={k}>{k}</option>)}</KeyedSelect></Field>
            <Field label="Content"><KeyedSelect name="content" defaultValue="Customer-provided">{CONTENT_ORIGINS.map((k) => <option key={k}>{k}</option>)}</KeyedSelect></Field>
            <Field label="Effective from"><input type="date" name="effective_from" /></Field>
            <Field label="Effective to"><input type="date" name="effective_to" /></Field>
            <Field label="File"><input type="file" name="file" required accept=".csv,.tsv,.txt,.xlsx,.json" /></Field>
          </div>
          <p className="small mut" style={{ margin: "10px 0 0" }}>For a configuration benchmark (such as a CIS Benchmark), all three of these are required, because a benchmark is specific to them:</p>
          <div className="grid g3" style={{ gap: 10 }}>
            <Field label="Benchmark: product and its version" hint="Such as Microsoft Windows Server 2022"><input name="bench_product" maxLength={200} /></Field>
            <Field label="Benchmark version" hint="Such as v3.0.0"><input name="bench_version" maxLength={60} /></Field>
            <Field label="Benchmark profile" hint="Such as Level 1 - Member Server"><input name="bench_profile" maxLength={120} /></Field>
          </div>
          <datalist id="known-families">{KNOWN_FAMILIES.map((k) => <option key={k.family} value={k.family}>{k.title}</option>)}</datalist>
          <Field label="Source" hint="Where this copy came from, such as the publisher's file name and date"><input name="source" maxLength={500} /></Field>
          <Field label="License note" hint="The terms you hold this content under"><input name="license_note" maxLength={1000} /></Field>
          <button className="pri">Import</button>
        </form>
      )}
    </>
  );
}
