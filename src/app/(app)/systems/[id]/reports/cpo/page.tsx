import Link from "next/link";
import { loadSystem } from "@/lib/page";
import { cpoFor } from "@/lib/fedramp-cpo";
import { cpoAction } from "@/app/actions";
import { EDITOR_ROLES } from "@/lib/rmf";
import { BUSINESS_CATEGORIES, DEPLOYMENT_MODELS } from "@/lib/fedramp-cpo-core";
import { PrintButton } from "@/components/PrintButton";
import { Back, Flash, Hidden, KeyedSelect } from "@/components/ui";

export const metadata = { title: "Certification Package Overview" };
export const dynamic = "force-dynamic";

/**
 * The FedRAMP Certification Package Overview (FRC-CSO-PKG): what the provider publishes and the other FedRAMP documents point
 * to. Identification, the certification profile, service types, the next Ongoing Certification Report date and third-party
 * resources come from RAMP; the rest is entered below.
 */
export default async function Cpo({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { sys, can } = await loadSystem(params);
  const sp = await searchParams;
  const back = `/systems/${sys.id}/reports/cpo`;
  const { s, e, json: x, gaps } = cpoFor(sys.id);
  const edit = can(EDITOR_ROLES);
  const row = (label: string, v: React.ReactNode) => (v ? <tr><th scope="row" style={{ width: 240 }}>{label}</th><td style={{ whiteSpace: "pre-wrap" }}>{v}</td></tr> : null);
  const repo = (r: { url: string; repositoryDescription: string; authenticationRequired: boolean; accessRequestInstructions?: string } | undefined) => r && `${r.url}\n${r.repositoryDescription}${r.authenticationRequired ? `\nAuthentication required. ${r.accessRequestInstructions ?? ""}` : ""}`;
  return (
    <div style={{ maxWidth: 980 }}>
      <Flash sp={sp} />
      <div className="actions noprint" style={{ marginBottom: 12 }}>
        <PrintButton />
        <a className="btn sm" href={`/api/systems/${sys.id}/fedramp/cpo`}>Download JSON</a>
        <Link className="btn sm" href={`/systems/${sys.id}/prepare`}>Registration profile</Link>
      </div>
      {gaps.length > 0 && <div className="note noprint">Not complete yet: {gaps.join("; ")}.</div>}
      <h2 className="doc-title">Certification Package Overview</h2>
      <p><b>{x.serviceIdentification.serviceName}</b> · FRC-CSO-PKG · publish it, and record its address as the Certification Package Overview URI in the registration profile so the other FedRAMP documents point to it.</p>
      <table className="small"><tbody>
        {row("FedRAMP package ID", x.serviceIdentification.fedRampPackageId)}
        {row("Provider", `${x.serviceIdentification.providerName}${x.serviceIdentification.ueiNumber ? ` (UEI ${x.serviceIdentification.ueiNumber})` : ""}`)}
        {row("Service", `${x.serviceIdentification.serviceName} (${x.serviceIdentification.serviceAcronym})\n${x.serviceIdentification.serviceDescription}`)}
        {row("Certification", [x.serviceIdentification.certificationType, x.serviceIdentification.certificationPath && `${x.serviceIdentification.certificationPath} path`, x.serviceIdentification.certificationClass && `Class ${x.serviceIdentification.certificationClass}`].filter(Boolean).join(", "))}
        {row("Website and logo", [x.serviceIdentification.website, x.serviceIdentification.logo].filter(Boolean).join("\n"))}
        {row("Service type and deployment", [x.serviceProperties.serviceType.join(", "), x.serviceProperties.deploymentModel].filter(Boolean).join(" · "))}
        {row("Business categories", x.serviceProperties.businessCategory?.join(", "))}
        {row("Trust center", repo(x.serviceProperties.trustCenter))}
        {row("Secure configuration guidance", repo(x.serviceProperties.secureConfigurationGuidance))}
        {row("Other repositories", x.serviceProperties.additionalRepositories?.map((r) => `${r.repositoryType.join(", ")}: ${r.url}`).join("\n"))}
        {row("Next Ongoing Certification Report", x.serviceProperties.nextOngoingCertificationReportDate)}
        {row("Contacts", x.contactInformation.map((c) => [c.contactType, c.contactName, c.contactEmail, c.contactPhone].filter(Boolean).join(" · ")).join("\n"))}
        {row("Independent assessor", x.assessor && `${x.assessor.name} (${x.assessor.assessorID})`)}
        {row("Advisors", x.advisors?.map((a) => a.name).join(", "))}
        {row("Certified services", x.certifiedServices?.map((c) => `${c.serviceName}: ${c.serviceDescription}${c.dateAvailable ? ` (${c.dateAvailable})` : ""}`).join("\n"))}
        {row("Third-party resources", x.thirdPartyInformationResources && [...(x.thirdPartyInformationResources.certified ?? []).map((c) => `${c.fedRampCertifiedThirdPartyInformationResource} (FedRAMP certified): ${c.useCase}`),
          ...(x.thirdPartyInformationResources.nonCertified ?? []).map((c) => `${c.name} (not FedRAMP certified): ${c.useCase}`)].join("\n"))}
      </tbody></table>
      <p className="small mut">The JSON follows FedRAMP&apos;s draft schema (FedRAMP/schemas, 2026-06-24, 0.5.0). Third-party resources are the system&apos;s cloud providers (Implement → Cloud provider inheritance); those with a FedRAMP ID are listed as certified.</p>
      {edit && <div className="card noprint">
        <h2>Edit</h2>
        <form action={cpoAction}><Back to={back} /><Hidden name="system_id" value={sys.id} />
          <div className="row">
            <label className="f" style={{ flex: 2 }}>Provider name<input name="provider_name" defaultValue={e.providerName} /></label>
            <label className="f">UEI (SAM.gov)<input name="uei" defaultValue={e.uei} /></label>
            <label className="f">Deployment model<KeyedSelect name="deployment_model" defaultValue={e.deploymentModel}><option value="">—</option>{DEPLOYMENT_MODELS.map((m) => <option key={m}>{m}</option>)}</KeyedSelect></label>
          </div>
          <div className="row">
            <label className="f">Website<input name="website" defaultValue={e.website} placeholder="https://" /></label>
            <label className="f">Logo URL (PNG, SVG…)<input name="logo" defaultValue={e.logo} placeholder="https://…/logo.png" /></label>
          </div>
          <fieldset><legend className="small">Business categories</legend><div className="row" style={{ flexWrap: "wrap" }}>{BUSINESS_CATEGORIES.map((c) => <label key={c} className="chk small" style={{ width: 260 }}><input type="checkbox" name="categories" value={c} defaultChecked={e.categories.includes(c)} /> {c}</label>)}</div></fieldset>
          {([["tc", "Trust center", e.trustCenter], ["scg", "Secure configuration guidance", e.secureConfig]] as const).map(([k, label, r]) => (
            <div key={k} className="row">
              <label className="f">{label} URL<input name={`${k}_url`} defaultValue={r?.url ?? ""} /></label>
              <label className="f" style={{ flex: 2 }}>Contents<input name={`${k}_desc`} defaultValue={r?.description ?? ""} /></label>
              <label className="chk small"><input type="checkbox" name={`${k}_auth`} defaultChecked={!!r?.auth} /> Sign-in needed</label>
              <label className="f" style={{ flex: 2 }}>How to request access<input name={`${k}_access`} defaultValue={r?.access ?? ""} /></label>
            </div>))}
          <label className="f">Other repositories (one per line: types, comma separated | URL | contents)<textarea name="repositories" rows={2} defaultValue={e.repositories.map((r) => `${r.types.join(", ")} | ${r.url} | ${r.description}`).join("\n")} /></label>
          <label className="f">Contacts (one per line: type | name | email | phone; include Security and Sales)<textarea name="contacts" rows={3} defaultValue={e.contacts.map((c) => [c.type, c.name, c.email, c.phone].join(" | ")).join("\n")} placeholder={"Security | Security team | security@example.com | 202-555-0123\nSales | Sales | sales@example.com |"} /></label>
          <div className="row">
            <label className="f" style={{ flex: 2 }}>Independent assessor<input name="assessor_name" defaultValue={e.assessorName} /></label>
            <label className="f">Assessor&apos;s FedRAMP ID (6 digits)<input name="assessor_id" defaultValue={e.assessorId} /></label>
          </div>
          <label className="f">Advisors (one per line)<textarea name="advisors" rows={2} defaultValue={e.advisors.join("\n")} /></label>
          <label className="f">Certified services (one per line: name | description | date available)<textarea name="services" rows={2} defaultValue={e.services.map((x) => [x.name, x.description, x.available ?? ""].join(" | ")).join("\n")} /></label>
          {s.providers.map((p, i) => <label key={p.name} className="f">How {p.name} is used<input name={`use_${i}`} defaultValue={e.thirdPartyUse[p.name] ?? ""} placeholder={p.authorization || "Use case"} /></label>)}
          <button className="sm pri">Save</button>
        </form>
      </div>}
    </div>
  );
}
