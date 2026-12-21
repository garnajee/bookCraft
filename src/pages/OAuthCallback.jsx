import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Page, Spinner, Empty } from '../components/Ui'
import { finishOAuth } from '../sync/oauth'

let once

// Retour de la page de connexion Microsoft / Google / Dropbox.
// Dans la fenêtre de connexion : finalise, prévient l'app puis se ferme.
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
        // Si la fenêtre ne peut pas se fermer seule :
        setTimeout(() => setError('Connecté ! Vous pouvez fermer cette fenêtre.'), 600)
      } else navigate(p.returnTo || '/reglages', { replace: true })
    }).catch((e) => {
      if (inPopup) window.opener.postMessage({ type: 'biblio-oauth', ok: false, error: e.message }, window.location.origin)
      setError(e.message)
    })
  }, [navigate])
  return (
    <Page title="Connexion">
      {error ? (
        <Empty icon="cloud" title="La connexion a échoué" text={error}>
          <button className="btn primary" onClick={() => (window.opener ? window.close() : navigate('/reglages', { replace: true }))}>Fermer</button>
        </Empty>
      ) : <><Spinner /><div className="center muted">Connexion en cours…</div></>}
    </Page>
  )
}
