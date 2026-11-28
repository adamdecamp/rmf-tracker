import { loginBanner } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { DOD_BANNER, GENERIC_BANNER, BANNER_MAX } from "@/lib/login-notice-core";
import { saveLoginBanner } from "@/app/actions";
import { Back } from "@/components/ui";

export function BannerSettings({ back }: { back: string }) {
  const b = loginBanner();
  const custom = getSetting("login_banner_text") ?? "";
  return (
    <div className="card" id="banner">
      <h2>Sign-in banner (AC-8)</h2>
      <p className="small">Shown on the sign-in page. Every sign-in button reads &ldquo;I agree&rdquo;, so users must accept the notice to sign in. Each sign-in records which banner text was accepted (as a fingerprint in the audit log), and changes to the banner are audited.</p>
      <form action={saveLoginBanner}>
        <Back to={back} />
        <label className="chk"><input type="radio" name="login_banner_mode" value="dod" defaultChecked={b.mode === "dod"} /> <span><b>DoD Notice and Consent Banner</b> (the standard mandatory text for DoD information systems)</span></label>
        <label className="chk"><input type="radio" name="login_banner_mode" value="generic" defaultChecked={b.mode === "generic" || !["dod", "custom"].includes(b.mode)} /> <span><b>Generic notice</b> (for non-DoD organizations without a mandated banner)</span></label>
        <label className="chk"><input type="radio" name="login_banner_mode" value="custom" defaultChecked={b.mode === "custom"} /> <span><b>Custom text</b> approved by your organization (for example an agency or component banner)</span></label>
        <label className="f">Custom banner text<textarea name="login_banner_text" rows={6} maxLength={BANNER_MAX} defaultValue={custom} placeholder="Used when Custom text is selected. Line breaks are kept." /></label>
        <button className="sm">Save banner</button>
      </form>
      <details style={{ marginTop: 10 }}>
        <summary className="small">Preview the current banner (fingerprint <span className="mono">{b.id}</span>)</summary>
        <div className="legal" style={{ whiteSpace: "pre-wrap", marginTop: 8 }}>{b.text}</div>
      </details>
      <details>
        <summary className="small mut">Preset texts</summary>
        <p className="small"><b>DoD</b></p><div className="legal" style={{ whiteSpace: "pre-wrap" }}>{DOD_BANNER}</div>
        <p className="small"><b>Generic</b></p><div className="legal">{GENERIC_BANNER}</div>
      </details>
    </div>
  );
}
