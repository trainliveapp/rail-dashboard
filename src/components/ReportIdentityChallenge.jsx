import ChatTurnstile from './ChatTurnstile'
import { CHAT_TURNSTILE_SITE_KEY } from '../lib/chatIdentity'

export default function ReportIdentityChallenge({ requiresCaptcha, identityError, onCaptchaToken }) {
  if (!requiresCaptcha && !identityError) return null

  return (
    <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-slate-700">
      {requiresCaptcha && (
        <>
          <p className="mb-2 text-center">Verify to establish a secure reporter session.</p>
          <ChatTurnstile siteKey={CHAT_TURNSTILE_SITE_KEY} onToken={onCaptchaToken} errorClassName="text-amber-700" />
        </>
      )}
      {identityError && <p role="alert" className="text-center text-amber-800">{identityError}</p>}
    </div>
  )
}
