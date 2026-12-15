// The pieces of two-factor sign-in shared by the sign-in step and the Account page: the set-up panel (QR code, key and
// first code) and the one-time list of recovery codes. Server components; the forms post to server actions.
import { qrEncode, qrSvgPath } from "@/lib/qr-core";
import { groupSecret, otpauthUri, PERIOD } from "@/lib/totp-core";
import { Back } from "@/components/ui";

type Action = (fd: FormData) => Promise<void>;

/** A box for a six-digit code (or a recovery code, when `recovery`). */
export function CodeField({ recovery = false }: { recovery?: boolean }) {
  return (
    <label className="f">{recovery ? "Code from your app, or a recovery code" : "Code from your app"}
      <input name="code" required autoComplete="one-time-code" inputMode={recovery ? "text" : "numeric"} pattern={recovery ? undefined : "[0-9 ]{6,7}"}
        maxLength={recovery ? 12 : 7} spellCheck={false} autoCapitalize="off" className="mono mfa-code" autoFocus />
    </label>
  );
}

export function TwoFactorSetup({ issuer, account, secret, action, back }: { issuer: string; account: string; secret: string; action: Action; back?: string }) {
  const uri = otpauthUri(issuer, account, secret);
  const qr = qrEncode(uri);
  const svg = qr ? qrSvgPath(qr) : null;
  return (
    <div className="mfa-setup">
      <ol className="mfa-steps">
        <li>Open an authenticator app on your phone or computer: Microsoft Authenticator, Google Authenticator, or any app that makes {PERIOD}-second, six-digit codes.</li>
        <li>Add an account in the app and scan this code.
          {svg && (
            <svg className="mfa-qr" viewBox={`0 0 ${svg.size} ${svg.size}`} width={svg.size * 5} height={svg.size * 5} role="img" aria-label="QR code holding your two-factor key" shapeRendering="crispEdges">
              <rect width={svg.size} height={svg.size} fill="#fff" />
              <path d={svg.d} fill="#000" />
            </svg>
          )}
          <span className="small">No camera? Choose to enter a key by hand and type this one (time-based):</span>
          <code className="mono mfa-key">{groupSecret(secret)}</code>
        </li>
        <li>Type the six-digit code the app now shows.</li>
      </ol>
      <form action={action}>
        {back && <Back to={back} />}
        <CodeField />
        <button className="pri">Turn on two-factor sign-in</button>
      </form>
    </div>
  );
}

export function RecoveryCodes({ codes, action, back, label }: { codes: string[]; action: Action; back?: string; label: string }) {
  return (
    <div>
      <p>Save these recovery codes somewhere safe, away from your phone: a password manager, or printed and locked up. Each one signs you in once if you lose your phone. <b>They are shown only now.</b></p>
      <ul className="mfa-codes mono" aria-label="Recovery codes">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <form action={action}>
        {back && <Back to={back} />}
        <button className="pri">{label}</button>
      </form>
    </div>
  );
}
