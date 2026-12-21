import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Page, Spinner, Empty } from '../components/Ui'
import { finishOAuth } from '../sync/oauth'
import { tx } from '../i18n'

let once

// Return from the Microsoft / Google / Dropbox sign-in page.
// In the sign-in window: finishes, tells the app, then closes.
export default function OAuthCallback() {
  const navigate = useNavigate()
  const [error, setError] = useState('')
  useEffect(() => {
    once ||= finishOAuth()
    const inPopup = window.opener && window.opener !== window
    once.then((p) => {
      if (inPopup) window.opener.postMessage({ type: 'biblio-oauth', ok: true, provider: p.provider }, window.location.origin)
      if (inPopup || p.mode === 'popup') {
        window.close()
        // If the window cannot close itself:
        setTimeout(() => setError(tx("Signed in! You can close this window.")), 600)
      } else navigate(p.returnTo || '/settings', { replace: true })
    }).catch((e) => {
      if (inPopup) window.opener.postMessage({ type: 'biblio-oauth', ok: false, error: e.message }, window.location.origin)
      setError(e.message)
    })
  }, [navigate])
  return (
    <Page title={tx("Sign-in")}>
      {error ? (
        <Empty icon="cloud" title={tx("Sign-in failed")} text={error}>
          <button className="btn primary" onClick={() => (window.opener ? window.close() : navigate('/settings', { replace: true }))}>{tx("Close")}</button>
        </Empty>
      ) : <><Spinner /><div className="center muted">{tx("Signing in…")}</div></>}
    </Page>
  )
}
